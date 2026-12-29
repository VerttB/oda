const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/oda_etl_perf_test');

const { PrismaClient, prismaConfig, TipoProducao } = require('@oda/database');
const { saveResearcherProductionsBatch, chunkArray } = require('../../dist/lattes/productions');
const prisma = new PrismaClient({ ...prismaConfig, log: [{ emit: 'event', level: 'query' }] });
let metrics;
prisma.$on('query', event => {
    if (!metrics) return;
    metrics.sql++;
    if (/^\s*(SELECT|WITH)\b/i.test(event.query) && /(?:public\.)?"?producao"?(?:\s|\.)/i.test(event.query)) {
        metrics.lookups++;
        metrics.lookupMs += event.duration;
    }
    const operation = event.query.trim().match(/^\w+/)?.[0].toUpperCase() ?? 'OTHER';
    const table = event.query.match(/\b(?:FROM|INTO|UPDATE)\s+(?:"public"\.|public\.)"?(\w+)"?/i)?.[1];
    const key = event.query.includes('pg_advisory_xact_lock') ? 'ADVISORY LOCK' : [operation, table].filter(Boolean).join(' ');
    const entry = metrics.operations[key] ??= { count: 0, ms: 0 };
    entry.count++;
    entry.ms += event.duration;
});

function loadBaseline(ref) {
    const ts = require('typescript');
    const source = execFileSync('git', ['show', `${ref}:apps/etl/src/lattes/productions.ts`], { encoding: 'utf8' });
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 } }).outputText;
    // Avalia a versão de referência com as mesmas dependências do build atual.
    const sourceModule = { exports: {} };
    const localRequire = createRequire(require.resolve('../../dist/lattes/productions'));
    new Function('require', 'module', 'exports', compiled)(localRequire, sourceModule, sourceModule.exports);
    return sourceModule.exports.saveResearcherProductionsBatch;
}

const production = (titulo, doi, ano = 2024, tipo = TipoProducao.ARTIGO) => ({
    titulo, doi, ano, tipo, url: null, veiculo: null, issn: null, qualis: null, resumo: null,
});
const author = name => prisma.pesquisador.create({ data: { nome: name } });
async function load(id, works, persist = saveResearcherProductionsBatch) {
    for (const chunk of chunkArray(works, 20)) {
        await prisma.$transaction(tx => persist(tx, id, chunk), { timeout: 30000 });
    }
}

async function measure(id, works, persist) {
    metrics = { sql: 0, lookups: 0, lookupMs: 0, operations: {} };
    const start = performance.now();
    try {
        await load(id, works, persist);
        return { ...metrics, ms: Math.round(performance.now() - start) };
    } finally { metrics = undefined; }
}

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

async function benchmark() {
    // Distribuição sintética estável, sem dados pessoais e sem chamadas HTTP.
    await prisma.$executeRaw`INSERT INTO producao (id, titulo, ano, tipo, doi, criado_em, atualizado_em)
        SELECT gen_random_uuid()::text, 'Distrator ' || n, 2000 + n % 26, 'artigo',
        CASE WHEN n % 2 = 0 THEN '10.99999/distrator-' || n END, now(), now()
        FROM generate_series(1, 100000) AS n`;
    await prisma.$executeRaw`ANALYZE producao`;
    const versions = [{ name: 'current', persist: saveResearcherProductionsBatch, measurements: { new: [], coauthor: [], repeat: [] } }];
    if (process.env.ODA_ETL_PERF_BASELINE_REF) versions.push({ name: 'baseline', persist: loadBaseline(process.env.ODA_ETL_PERF_BASELINE_REF), measurements: { new: [], coauthor: [], repeat: [] } });
    for (let round = 0; round < 6; round++) {
        // Alterna a ordem na mesma instância para reduzir vieses de cache e carga do host.
        const order = round % 2 ? [...versions].reverse() : versions;
        for (const { name, persist, measurements } of order) {
            const label = `${name}-${round}`;
            const works = Array.from({ length: 100 }, (_, i) => production(
                `Obra ${label}-${i}`, i < 70 ? `10.99999/test-${label}-${i}` : null, i % 10 === 0 ? null : 2024));
            const first = await author(`Autor ${label} A`);
            const second = await author(`Autor ${label} B`);
            const result = {
                new: await measure(first.id, works, persist),
                coauthor: await measure(second.id, works, persist),
                repeat: await measure(first.id, works, persist),
            };
            if (round > 0) for (const key of Object.keys(measurements)) measurements[key].push(result[key]);
            assert.equal(await prisma.producaoPesquisador.count({ where: { pesquisadorId: first.id } }), 100);
            assert.equal(await prisma.producaoPesquisador.count({ where: { pesquisadorId: second.id } }), 100);
            assert.equal(await prisma.producao.count({ where: { titulo: { startsWith: `Obra ${label}-` } } }), 100);
        }
    }
    for (const { name, measurements } of versions) for (const [scenario, rows] of Object.entries(measurements)) {
        const operationKeys = [...new Set(rows.flatMap(row => Object.keys(row.operations)))];
        const operations = Object.fromEntries(operationKeys.map(key => [key, {
            count: median(rows.map(row => row.operations[key]?.count ?? 0)),
            ms: Math.round(median(rows.map(row => row.operations[key]?.ms ?? 0))),
        }]));
        console.log(JSON.stringify({ version: name, scenario, median: Object.fromEntries(['ms', 'sql', 'lookups', 'lookupMs'].map(key => [key, median(rows.map(row => row[key]))])), operations }));
    }
    console.log('PASS: 100 produções e 200 autorias por rodada, sem duplicação.');
}

async function main() {
    if (process.env.ODA_ETL_VERIFY_BATCH_ONLY !== '1') await benchmark();
    const a = await author('Autor concorrente A');
    const b = await author('Autor concorrente B');
    const concurrentWorks = Array.from({ length: 20 }, (_, i) => production(
        `Concorrente ${i}`, i % 2 ? `10.99999/concurrent-${i}` : null, i % 3 ? 2024 : null));
    await Promise.all([load(a.id, concurrentWorks), load(b.id, [...concurrentWorks].reverse())]);
    assert.equal(await prisma.producao.count({ where: { titulo: { startsWith: 'Concorrente ' } } }), 20);
    for (const researcher of [a, b]) {
        assert.equal(await prisma.producaoPesquisador.count({ where: { pesquisadorId: researcher.id } }), 20);
    }

    // Repetições no mesmo lote devem refletir as alterações anteriores do próprio lote.
    const c = await author('Autor casos especiais');
    await load(c.id, [production('Título repetido', null), production('TÍTULO REPETIDO', '10.99999/repetido'),
        production('Título repetido', '10.99999/repetido'), production('Título repetido', null)]);
    assert.equal(await prisma.producao.count({ where: { titulo: { equals: 'Título repetido', mode: 'insensitive' } } }), 1);
    assert.equal(await prisma.producao.count({ where: { doi: '10.99999/repetido' } }), 1);
    await load(c.id, [production('Ano atualizado', '10.99999/ano', 2022)]);
    await load(c.id, [{ ...production('Título alternativo do DOI', '10.99999/ano', 2023), anoFonte: 'OPENALEX' },
        production('Ano atualizado', null, 2023)]);
    assert.equal(await prisma.producao.count({ where: { titulo: 'Ano atualizado' } }), 1);
    assert.equal((await prisma.producao.findUniqueOrThrow({ where: { doi: '10.99999/ano' } })).ano, 2023);

    await load(c.id, [production('Obras distintas', '10.99999/distinta-a'), production('Obras distintas', '10.99999/distinta-b'),
        production('Obras distintas', null, 2024, TipoProducao.LIVROCAPITULO)]);
    assert.equal(await prisma.producao.count({ where: { titulo: 'Obras distintas' } }), 3);
    await assert.rejects(load(c.id, [production('Obras distintas', null)]), /Correspondência ambígua/);
    const beforeFailure = await prisma.producaoPesquisador.count({ where: { pesquisadorId: c.id } });
    await assert.rejects(load(c.id, [production('Obra para rollback', '10.99999/rollback'), production('Obras distintas', null)]), /Correspondência ambígua/);
    assert.equal(await prisma.producao.count({ where: { doi: '10.99999/rollback' } }), 0);
    assert.equal(await prisma.producaoPesquisador.count({ where: { pesquisadorId: c.id } }), beforeFailure);

    await load(c.id, [production('Ano não informado', null, null), production('ANO NÃO INFORMADO', null, null),
        production('Ano não informado', null, 2024)]);
    assert.equal(await prisma.producao.count({ where: { titulo: { equals: 'Ano não informado', mode: 'insensitive' } } }), 2);
    console.log('PASS: coautores concorrentes, títulos repetidos, DOIs distintos, alteração de ano e ambiguidades.');

    if (process.env.ODA_ETL_PERF_PROFILE === '1') await profileWrites();
}

async function profileWrites() {
    const works = Array.from({ length: 100 }, (_, i) => production(`Perfil ${i}`, `10.99999/perfil-${i}`));
    const first = await author('Perfil de escrita A');
    await load(first.id, works);
    const ids = await prisma.producao.findMany({ where: { doi: { in: works.map(work => work.doi) } }, select: { id: true } });
    for (const mode of ['individual', 'batch']) {
        const coauthor = await author(`Perfil de escrita ${mode}`);
        metrics = { sql: 0, lookups: 0, lookupMs: 0, operations: {} };
        const start = performance.now();
        for (const chunk of chunkArray(ids, 20)) {
            await prisma.$transaction(async tx => {
                const links = chunk.map(({ id }) => ({ producaoId: id, pesquisadorId: coauthor.id }));
                if (mode === 'batch') await tx.producaoPesquisador.createMany({ data: links, skipDuplicates: true });
                else for (const link of links) await tx.producaoPesquisador.upsert({
                    where: { producaoId_pesquisadorId: link }, create: link, update: {},
                });
            });
        }
        console.log(JSON.stringify({ profile: `author-${mode}`, ms: Math.round(performance.now() - start), ...metrics }));
        metrics = undefined;
        assert.equal(await prisma.producaoPesquisador.count({ where: { pesquisadorId: coauthor.id } }), 100);
    }

    const classified = Array.from({ length: 20 }, (_, i) => ({
        ...production(`Classificação ${i}`, `10.99999/classificacao-${i}`),
        openAlex: {
            abstract: 'Resumo sintético', publicationYear: 2024, issn: '', consultadaEm: '2026-01-01T00:00:00.000Z',
            classification: {
                obraId: `https://openalex.org/W${i + 1}`,
                keywords: Array.from({ length: 5 }, (_, k) => ({ id: `https://openalex.org/keywords/fixture-${k}`, nome: `Termo sintético ${k}`, score: 0.8 })),
                topics: [],
            },
        },
    }));
    const classifiedAuthor = await author('Classificação A');
    const classifiedCoauthor = await author('Classificação B');
    console.log(JSON.stringify({ profile: 'classification-new', ...await measure(classifiedAuthor.id, classified) }));
    console.log(JSON.stringify({ profile: 'classification-coauthor', ...await measure(classifiedCoauthor.id, classified) }));
    assert.equal(await prisma.producaoPesquisador.count({ where: { pesquisadorId: classifiedCoauthor.id } }), 20);
    const idsClassified = await prisma.producao.findMany({ where: { doi: { in: classified.map(work => work.doi) } }, select: { id: true } });
    assert.equal(await prisma.execucaoEnriquecimentoProducao.count({ where: { producaoId: { in: idsClassified.map(row => row.id) } } }), 20);
    assert.equal(await prisma.producaoPalavraChave.count({ where: { producaoId: { in: idsClassified.map(row => row.id) } } }), 100);
}

main().finally(() => prisma.$disconnect()).catch(error => { console.error(error); process.exitCode = 1; });
