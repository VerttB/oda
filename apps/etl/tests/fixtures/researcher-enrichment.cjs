const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/oda_etl_perf_test');
const dbPath = require.resolve('@oda/database');
const database = require(dbPath);
const prisma = new database.PrismaClient({ ...database.prismaConfig, log: [{ emit: 'event', level: 'query' }] });
// Usa o cliente real instrumentado no fluxo do ETL, sem substituir suas consultas.
require.cache[dbPath].exports = { ...database, PrismaClient: class { constructor() { return prisma; } } };
const { saveLattesToDb } = require('../../dist/lattesEtl');
require.cache[dbPath].exports = database;

let sql = 0;
let sqlMs = 0;
let queryOperations = {};
let calls = { doi: 0, openAlex: 0 };
let failDoi = false;
let failOpenAlex = false;
let changeDoi = false;
prisma.$on('query', event => {
    sql++;
    sqlMs += event.duration;
    const operation = event.query.trim().match(/^\w+/)?.[0].toUpperCase() ?? 'OTHER';
    const table = event.query.match(/\b(?:FROM|INTO|UPDATE)\s+(?:"public"\.|public\.)"?(\w+)"?/i)?.[1];
    const name = event.query.includes('pg_advisory_xact_lock') ? 'ADVISORY LOCK' : [operation, table].filter(Boolean).join(' ');
    const entry = queryOperations[name] ??= { count: 0, ms: 0 };
    entry.count++;
    entry.ms += event.duration;
});
process.env.OPEN_ALEX_KEY = 'fixture-only';
global.fetch = async (input, options) => {
    options?.signal?.throwIfAborted();
    const request = new URL(input);
    await new Promise(resolve => setTimeout(resolve, 15));
    options?.signal?.throwIfAborted();
    if (request.hostname === 'citation.doi.org') {
        calls.doi++;
        if (failDoi) return new Response('', { status: 503 });
        const doi = request.searchParams.get('doi');
        return Response.json({ DOI: changeDoi ? '10.99999/divergent' : doi, abstract: 'Resumo sintético', publisher: 'Editora sintética' });
    }
    if (request.hostname === 'api.openalex.org' && request.pathname.startsWith('/works/doi:')) {
        calls.openAlex++;
        if (failOpenAlex) return new Response('', { status: 503 });
        const doi = decodeURIComponent(request.pathname.split('/works/doi:')[1]);
        return Response.json({ id: 'https://openalex.org/W1', doi, publication_year: 2024,
            keywords: Array.from({ length: 5 }, (_, k) => ({ id: `https://openalex.org/keywords/fixture-${k}`, display_name: `Termo sintético ${k}`, score: 0.8 })), topics: [] });
    }
    throw new Error('Requisição externa inesperada no teste isolado.');
};

function curriculum(id, artigos, livrosCapitulos = []) {
    return { lattesId: id, nome: `Pesquisador sintético ${id}`, artigos, livrosCapitulos };
}
const article = (n, label = 'perf') => ({ titulo: `Obra ${label} ${n}`, doi: `10.99999/${label}-${n}`, ano: 2024 });

async function measure(data) {
    return measureLoads([data]);
}

async function measureLoads(curricula, save = saveLattesToDb, concurrency = 1) {
    sql = 0;
    sqlMs = 0;
    queryOperations = {};
    calls = { doi: 0, openAlex: 0 };
    const start = performance.now();
    for (let offset = 0; offset < curricula.length; offset += concurrency) {
        await Promise.all(curricula.slice(offset, offset + concurrency).map(data => save(data)));
    }
    return { ms: Math.round(performance.now() - start), sql, sqlMs: Math.round(sqlMs), ...calls, queryOperations: structuredClone(queryOperations) };
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
async function main() {
    if (process.env.ODA_ETL_VERIFY_ONLY === '1') {
        await verifyEnrichment();
        if (process.env.ODA_ETL_VERIFY_LEGACY === '1') await verifyLegacyBackfill();
        return;
    }
    await prisma.$executeRaw`INSERT INTO producao (id, titulo, ano, tipo, doi, criado_em, atualizado_em)
        SELECT gen_random_uuid()::text, 'Distrator ' || n, 2000 + n % 26, 'artigo',
        CASE WHEN n % 2 = 0 THEN '10.99999/distrator-' || n END, now(), now()
        FROM generate_series(1, 100000) AS n`;
    await prisma.$executeRaw`ANALYZE producao`;
    if (process.env.ODA_ETL_PERF_SYSTEM === '1') {
        await benchmarkSystem();
        return;
    }
    const records = { new: [], coauthor: [], repeat: [] };
    for (let round = 0; round < 4; round++) {
        const works = Array.from({ length: 20 }, (_, i) => article(i, `perf-${round}`));
        const first = curriculum(String(round * 2 + 1).padStart(16, '0'), works);
        const second = curriculum(String(round * 2 + 2).padStart(16, '0'), works);
        const sample = { new: await measure(first), coauthor: await measure(second), repeat: await measure(first) };
        if (round > 0) for (const key of Object.keys(records)) records[key].push(sample[key]);
        for (const data of [first, second]) {
            const researcher = await prisma.pesquisador.findUniqueOrThrow({ where: { lattesId: data.lattesId } });
            assert.equal(await prisma.producaoPesquisador.count({ where: { pesquisadorId: researcher.id } }), 20);
        }
    }
    for (const [scenario, samples] of Object.entries(records)) {
        console.log(JSON.stringify({ scenario, samples, median: Object.fromEntries(['ms', 'sql', 'doi', 'openAlex'].map(key => [key, median(samples.map(row => row[key]))])) }));
    }
    if (process.env.ODA_ETL_VERIFY_ENRICHMENT === '1') await verifyEnrichment();
    if (process.env.ODA_ETL_VERIFY_LEGACY === '1') await verifyLegacyBackfill();
}

function loadHistoricalEtl(ref) {
    assert.match(ref, /^[0-9a-f]{40}$/i);
    const ts = require('typescript');
    const files = new Set(['lattesEtl', 'lattes/productions', 'lattes/enrichment', 'lattes/openAlexLookup', 'lattes/saveClassification', 'lattes/openAlexClassification']);
    const modules = new Map();
    const instrumentedDb = { ...database, PrismaClient: class { constructor() { return prisma; } } };
    function load(name) {
        if (modules.has(name)) return modules.get(name).exports;
        const source = execFileSync('git', ['show', `${ref}:apps/etl/src/${name}.ts`], { encoding: 'utf8' });
        const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 } }).outputText;
        const filename = path.resolve(__dirname, '../../dist', `${name}.js`);
        const localRequire = createRequire(filename);
        const mod = { exports: {} };
        modules.set(name, mod);
        const resolve = request => {
            if (request === '@oda/database') return instrumentedDb;
            const dependency = path.posix.normalize(path.posix.join(path.posix.dirname(name), request)).replace(/\.js$/, '');
            return request.startsWith('.') && files.has(dependency) ? load(dependency) : localRequire(request);
        };
        new Function('require', 'module', 'exports', '__filename', '__dirname', compiled)(resolve, mod, mod.exports, filename, path.dirname(filename));
        return mod.exports;
    }
    return load('lattesEtl').saveLattesToDb;
}

let nextResearcher = 1000;
const researcher = works => curriculum(String(nextResearcher++).padStart(16, '0'), works);
const withoutDoi = (n, label) => ({ titulo: `Obra sem DOI ${label} ${n}`, ano: 2024 });

async function prepareMixed(label) {
    const known = [...Array.from({ length: 40 }, (_, i) => article(i, `${label}-known`)),
        ...Array.from({ length: 30 }, (_, i) => withoutDoi(i, `${label}-known`))];
    await saveLattesToDb(researcher(known));
    const pending = [...Array.from({ length: 20 }, (_, i) => article(i, `${label}-new`)),
        ...Array.from({ length: 10 }, (_, i) => withoutDoi(i, `${label}-new`))];
    return [...known, ...pending];
}

async function assertAuthors(curricula, works) {
    for (const data of curricula) {
        const author = await prisma.pesquisador.findUniqueOrThrow({ where: { lattesId: data.lattesId } });
        assert.equal(await prisma.producaoPesquisador.count({ where: { pesquisadorId: author.id } }), works.length);
    }
    const saved = await prisma.producao.findMany({ where: { titulo: { in: works.map(work => work.titulo) } }, select: { id: true, doi: true } });
    assert.equal(saved.length, works.length);
    const dois = saved.filter(row => row.doi).map(row => row.id);
    assert.equal(await prisma.execucaoEnriquecimentoProducao.count({ where: { producaoId: { in: dois } } }), dois.length);
}

function reportMeasurements(version, scenario, samples) {
    const keys = [...new Set(samples.flatMap(sample => Object.keys(sample.queryOperations)))];
    const operations = keys.map(key => ({ operation: key,
        count: median(samples.map(row => row.queryOperations[key]?.count ?? 0)),
        ms: Math.round(median(samples.map(row => row.queryOperations[key]?.ms ?? 0))),
    })).sort((a, b) => b.ms - a.ms);
    console.log(JSON.stringify({ version, scenario, samples: samples.map(({ queryOperations, ...row }) => row),
        median: Object.fromEntries(['ms', 'sql', 'sqlMs', 'doi', 'openAlex'].map(key => [key, median(samples.map(row => row[key]))])), operations }));
}

async function benchmarkSystem() {
    const historical = loadHistoricalEtl(process.env.ODA_ETL_PERF_BASELINE_REF);
    const versions = [{ name: 'historical', save: historical }, { name: 'current', save: saveLattesToDb }];
    const records = Object.fromEntries(versions.map(({ name }) => [name, { mixed: [], repeat: [] }]));
    for (let round = 0; round < 3; round++) {
        const order = round % 2 ? [...versions].reverse() : versions;
        for (const { name, save } of order) {
            const works = await prepareMixed(`${name}-${round}`);
            const author = researcher(works);
            records[name].mixed.push(await measureLoads([author], save));
            records[name].repeat.push(await measureLoads([author], save));
            await assertAuthors([author], works);
        }
    }
    for (const { name } of versions) for (const [scenario, samples] of Object.entries(records[name])) reportMeasurements(name, scenario, samples);

    // Duas cargas sobrepostas, com o mesmo conjunto de 70 obras existentes e
    // 30 inéditas, incluindo 20 DOI. Mede a concorrência real no PostgreSQL.
    for (const concurrency of [1, 2]) {
        const samples = [];
        for (let round = 0; round < 2; round++) {
            const works = await prepareMixed(`concurrent-${concurrency}-${round}`);
            const authors = [researcher(works), researcher([...works].reverse())];
            samples.push(await measureLoads(authors, saveLattesToDb, concurrency));
            await assertAuthors(authors, works);
        }
        reportMeasurements('current', `two-authors-concurrency-${concurrency}`, samples);
    }
    console.log('PASS: currículos de 100 obras, classificação e autorias preservadas nas cargas sequenciais e simultâneas.');
}

async function verifyEnrichment() {
    const works = [article(1, 'failure')];
    const first = curriculum('0000000000000101', works);
    failOpenAlex = true;
    await measure(first);
    let stored = await prisma.producao.findUniqueOrThrow({ where: { doi: works[0].doi } });
    assert.equal(stored.enriquecida, false);
    failOpenAlex = false;
    await measure(first);
    stored = await prisma.producao.findUniqueOrThrow({ where: { doi: works[0].doi } });
    assert.equal(stored.enriquecida, true);
    const timestamp = stored.atualizadoEm;
    const originalAuthor = await prisma.pesquisador.findUniqueOrThrow({ where: { lattesId: first.lattesId } });
    const link = { producaoId: stored.id, pesquisadorId: originalAuthor.id };
    await prisma.producaoPesquisador.update({ where: { producaoId_pesquisadorId: link }, data: { ordemAutoria: 7 } });
    await measure(first);
    assert.equal((await prisma.producaoPesquisador.findUniqueOrThrow({ where: { producaoId_pesquisadorId: link } })).ordemAutoria, 7);
    const repeated = await measure(curriculum('0000000000000102', works));
    assert.equal(repeated.doi + repeated.openAlex, 0);
    assert.equal((await prisma.producao.findUniqueOrThrow({ where: { doi: works[0].doi } })).atualizadoEm.getTime(), timestamp.getTime());
    await prisma.producao.update({ where: { id: stored.id }, data: { doi: '10.99999/corrected' } });
    assert.equal((await prisma.producao.findUniqueOrThrow({ where: { id: stored.id } })).enriquecida, false);
    const corrected = await measure(curriculum('0000000000000102', [{ ...works[0], doi: '10.99999/corrected' }]));
    assert.equal(corrected.doi, 1);
    assert.equal(corrected.openAlex, 1, 'Evidência do DOI anterior não pode ser reaproveitada após correção.');
    assert.equal((await prisma.producao.findUniqueOrThrow({ where: { id: stored.id } })).enriquecida, true);

    const partial = [article(1, 'partial')];
    failDoi = true;
    await measure(curriculum('0000000000000103', partial));
    assert.equal((await prisma.producao.findUniqueOrThrow({ where: { doi: partial[0].doi } })).enriquecida, false);
    failDoi = false;
    const recovery = await measure(curriculum('0000000000000103', partial));
    assert.equal(recovery.doi, 1);
    assert.equal(recovery.openAlex, 0, 'O OpenAlex válido é reaproveitado da evidência já persistida.');
    assert.equal((await prisma.producao.findUniqueOrThrow({ where: { doi: partial[0].doi } })).enriquecida, true);

    const invalid = [article(1, 'invalid')];
    changeDoi = true;
    await measure(curriculum('0000000000000104', invalid));
    changeDoi = false;
    assert.equal((await prisma.producao.findUniqueOrThrow({ where: { doi: invalid[0].doi } })).enriquecida, false);

    const book = article(1, 'book');
    const noDoi = { titulo: 'Produção sem DOI', ano: 2024 };
    const mixed = await measure(curriculum('0000000000000105', [noDoi], [book]));
    assert.equal(mixed.doi, 0);
    assert.equal(mixed.openAlex, 1);
    assert.equal((await prisma.producao.findUniqueOrThrow({ where: { doi: book.doi } })).enriquecida, true);
    assert.equal((await prisma.producao.findFirstOrThrow({ where: { titulo: noDoi.titulo } })).enriquecida, false);

    const shared = [article(1, 'concurrent'), article(2, 'concurrent')];
    await Promise.all([saveLattesToDb(curriculum('0000000000000106', shared)), saveLattesToDb(curriculum('0000000000000107', [...shared].reverse()))]);
    const common = await prisma.producao.findMany({ where: { doi: { in: shared.map(work => work.doi) } }, select: { id: true, enriquecida: true } });
    assert.equal(common.length, 2);
    assert.ok(common.every(row => row.enriquecida));
    assert.equal(await prisma.producaoPesquisador.count({ where: { producaoId: { in: common.map(row => row.id) } } }), 4);
    assert.equal(await prisma.execucaoEnriquecimentoProducao.count({ where: { producaoId: { in: common.map(row => row.id) } } }), 2);
    console.log('PASS: falha parcial, retentativa, reaproveitamento, referência DOI divergente, livros, obras sem DOI e coautores concorrentes.');
}

async function verifyLegacyBackfill() {
    const known = await prisma.producao.create({ data: { titulo: 'Legado com resumo', ano: 2024, tipo: 'ARTIGO', resumo: 'Resumo legado' } });
    const blank = await prisma.producao.create({ data: { titulo: 'Legado vazio', resumo: ' \n\t ' } });
    const noSummary = await prisma.producao.create({ data: { titulo: 'Legado sem resumo' } });
    const alreadyMarked = await prisma.producao.create({ data: { titulo: 'Legado já enriquecido', enriquecida: true } });
    await prisma.$executeRaw`INSERT INTO producao (id, titulo, tipo, resumo, criado_em, atualizado_em)
        SELECT gen_random_uuid()::text, 'Legado sintético ' || n, 'artigo', 'Resumo sintético ' || n, now(), now()
        FROM generate_series(1, 30365) AS n`;
    const [before] = await prisma.$queryRaw`SELECT count(*) AS total FROM public.producao WHERE NOT enriquecida AND resumo ~ '[^[:space:]]'`;
    const sqlMigration = fs.readFileSync(path.resolve(__dirname, '../../../../shared/database/prisma/migrations/20261222140000_marcar_producoes_com_resumo/migration.sql'), 'utf8');
    const start = performance.now();
    const updated = await prisma.$executeRawUnsafe(sqlMigration);
    console.log(JSON.stringify({ migration: 'legacy-summary', rows: updated, ms: Math.round(performance.now() - start) }));
    assert.equal(BigInt(updated), before.total);
    assert.equal(await prisma.$executeRawUnsafe(sqlMigration), 0, 'Backfill é idempotente se reexecutado sobre o mesmo acervo.');
    const [after] = await prisma.$queryRaw`SELECT count(*) AS total FROM public.producao WHERE NOT enriquecida AND resumo ~ '[^[:space:]]'`;
    assert.equal(after.total, 0n);
    const marked = await prisma.producao.findUniqueOrThrow({ where: { id: known.id } });
    assert.equal(marked.enriquecida, true);
    assert.equal(marked.resumo, known.resumo);
    assert.equal(marked.atualizadoEm.getTime(), known.atualizadoEm.getTime());
    for (const id of [blank.id, noSummary.id]) assert.equal((await prisma.producao.findUniqueOrThrow({ where: { id } })).enriquecida, false);
    assert.equal((await prisma.producao.findUniqueOrThrow({ where: { id: alreadyMarked.id } })).enriquecida, true);

    // A marcação histórica não pode impedir a obtenção posterior de um DOI.
    const newDoi = '10.99999/legacy-completed';
    await measure(curriculum('0000000000000108', [{ titulo: known.titulo, ano: 2024, doi: newDoi }]));
    const completed = await prisma.producao.findUniqueOrThrow({ where: { id: known.id } });
    assert.equal(completed.doi, newDoi);
    assert.equal(completed.enriquecida, true);
    console.log('PASS: marcação do acervo, resumos vazios ignorados e DOI posterior preservado.');
}

main().finally(() => prisma.$disconnect()).catch(error => { console.error(error); process.exitCode = 1; });
