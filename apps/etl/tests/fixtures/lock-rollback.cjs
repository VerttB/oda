const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/oda_lock_test');
const { PrismaClient, prismaConfig, claimPipelineFence, assertPipelineFence } = require('@oda/database');
const prisma = new PrismaClient(prismaConfig);
const { processGroupEtlFile } = require('../../dist/dgpEtl');
const { processResearcherEtlFile } = require('../../dist/lattesEtl');
const { EtlQueueRepository } = require('../../dist/queue/etlRepository');
const { inspectEtlFile } = require('../../dist/commom/etlFile');
const { LattesQueueRepository } = require('../../../scraper/dist/queue/lattes/lattesRepository');
const { DgpQueueRepository } = require('../../../scraper/dist/queue/dgp/dgpRepository');
const { saveJsonAtomically } = require('../../../scraper/dist/common/config');
const { listDescriptors } = require('../../dist/queue/etlBatch');
const { retainCollectionFiles } = require('../../dist/queue/collectionRetention');

function cancelBeforeCommit() {
    let checks = 0;
    return () => { if (++checks === 2) throw new Error('Lock perdido no teste'); };
}

async function main() {
    const root = process.env.SCRAPER_DATA_DIR;
    const id = '0000000000000001';
    const groupFile = path.join(root, 'raw-data', 'dgp', `${id}.json`);
    const personFile = path.join(root, 'raw-data', 'lattes', `${id}.json`);
    fs.mkdirSync(path.dirname(groupFile), { recursive: true });
    fs.mkdirSync(path.dirname(personFile), { recursive: true });
    fs.writeFileSync(groupFile, JSON.stringify({ idDgp: id, nome: 'Grupo Sintético', situacao: 'Certificado' }));
    fs.writeFileSync(personFile, JSON.stringify({ lattesId: id, nome: 'Pesquisador Sintético' }));

    await assert.rejects(processGroupEtlFile(groupFile, id, async () => {}, 'default', cancelBeforeCommit()), /Lock perdido no teste/);
    assert.equal(await prisma.grupoPesquisa.count({ where: { dgpId: id } }), 0);
    assert.equal(await prisma.instituicao.count(), 0);
    assert.ok(fs.existsSync(groupFile), 'Arquivo de grupo deve permanecer em raw.');

    await assert.rejects(processResearcherEtlFile(personFile, id, async () => {}, cancelBeforeCommit()), /Lock perdido no teste/);
    assert.equal(await prisma.pesquisador.count({ where: { lattesId: id } }), 0);
    assert.ok(fs.existsSync(personFile), 'Arquivo de pesquisador deve permanecer em raw.');

    const etl = new EtlQueueRepository(prisma);
    const group = { id, ...inspectEtlFile(groupFile), scope: 'default' };
    const person = { id, ...inspectEtlFile(personFile), scope: 'default' };
    const oldBatch = await etl.createBatch([group], [person]);
    const newBatch = await etl.createBatch([group], [person]);
    const oldGroup = await etl.begin(oldBatch.groupJobs[0]);
    const oldPerson = await etl.begin(oldBatch.researcherJobs[0]);
    let releaseOld, groupReady, personReady;
    const oldGate = new Promise(resolve => { releaseOld = resolve; });
    const waitingGroup = new Promise(resolve => { groupReady = resolve; });
    const waitingPerson = new Promise(resolve => { personReady = resolve; });
    const oldGroupLoad = processGroupEtlFile(groupFile, id, async p => {
        if (p.etapa === 'SALVANDO_GRUPO') { groupReady(); await oldGate; }
    }, 'default', () => {}, oldGroup.fence);
    const oldPersonLoad = processResearcherEtlFile(personFile, id, async p => {
        if (p.etapa === 'SALVANDO_PESQUISADOR') { personReady(); await oldGate; }
    }, () => {}, undefined, oldPerson.fence);
    await Promise.all([waitingGroup, waitingPerson]);
    const newGroup = await etl.begin(newBatch.groupJobs[0]);
    const newPerson = await etl.begin(newBatch.researcherJobs[0]);
    assert.equal(newGroup.fence.generation, oldGroup.fence.generation + 1n);
    assert.equal(newPerson.fence.generation, oldPerson.fence.generation + 1n);
    releaseOld();
    await Promise.all([
        assert.rejects(oldGroupLoad, /Tentativa substituída/),
        assert.rejects(oldPersonLoad, /Tentativa substituída/),
    ]);
    assert.equal(await prisma.grupoPesquisa.count(), 0);
    assert.equal(await prisma.pesquisador.count(), 0);
    assert.ok(fs.existsSync(groupFile) && fs.existsSync(personFile));

    // A próxima geração deve aguardar o commit de uma gravação já iniciada.
    let release, locked;
    const ready = new Promise(resolve => { locked = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    const writer = prisma.$transaction(async tx => { await assertPipelineFence(tx, newGroup.fence); locked(); await gate; }, { timeout: 10000 });
    await ready;
    const delayedBatch = await etl.createBatch([group], []);
    let cancelled = false;
    let claimed = false;
    const claimant = etl.begin(delayedBatch.groupJobs[0], () => {
        if (cancelled) throw new Error('cancelada enquanto aguardava a posse');
    }).then(value => { claimed = true; return value; });
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.equal(claimed, false, 'A próxima geração não pode ultrapassar uma transação em andamento.');
    cancelled = true;
    release();
    await writer;
    await assert.rejects(claimant, /cancelada enquanto aguardava a posse/);
    await prisma.$transaction(tx => assertPipelineFence(tx, newGroup.fence));
    const latest = await prisma.$transaction(tx => claimPipelineFence(tx, newGroup.fence.key, oldBatch.id, randomUUID()));
    assert.equal(latest.generation, newGroup.fence.generation + 1n);
    await assert.rejects(prisma.$transaction(tx => assertPipelineFence(tx, newGroup.fence)), /Tentativa substituída/);

    await prisma.filaExtracaoPesquisador.create({ data: { lattesId: id, nome: 'Pesquisador Sintético' } });
    const lattes = new LattesQueueRepository(prisma);
    const first = await lattes.createBatch([{ lattesId: id, nome: 'Pesquisador Sintético' }]);
    const second = await lattes.createBatch([{ lattesId: id, nome: 'Pesquisador Sintético' }]);
    const firstOwner = await lattes.begin(first.jobs[0]);
    const secondOwner = await lattes.begin(second.jobs[0]);
    let published = false;
    await assert.rejects(lattes.publishJson(first.jobs[0], firstOwner.fence, () => { published = true; }), /Tentativa substituída/);
    assert.equal(published, false);
    await lattes.publishJson(second.jobs[0], secondOwner.fence, () => { published = true; });
    assert.equal(published, true);
    const result = { lattesId: id, arquivoJson: `${id}-v${secondOwner.fence.generation}.json`, tamanhoTotalBytes: 10, producoesExtraidas: 0, imagemBaixada: false };
    await assert.rejects(lattes.settle(first.jobs[0], { ...result, arquivoJson: `${id}-v${firstOwner.fence.generation}.json` }, undefined, 0, undefined, firstOwner.fence), /Tentativa substituída/);
    await lattes.settle(first.jobs[0], null, 'Job substituído na conciliação.');
    assert.equal((await prisma.filaExtracaoPesquisador.findUniqueOrThrow({ where: { lattesId: id } })).status, 'PROCESSANDO');
    await lattes.settle(second.jobs[0], result, undefined, 0, undefined, secondOwner.fence);
    assert.equal((await prisma.filaExtracaoPesquisador.findUniqueOrThrow({ where: { lattesId: id } })).versaoColeta, secondOwner.fence.generation);

    // Apenas a versão confirmada é visível ao despacho, inclusive após falha de uma coleta posterior.
    const personDir = path.dirname(personFile);
    const versionedPerson = path.join(personDir, result.arquivoJson);
    saveJsonAtomically({ lattesId: id, nome: 'Pesquisador Sintético' }, personDir, result.arquivoJson.slice(0, -5), true);
    assert.throws(() => saveJsonAtomically({ nome: 'Alterado' }, personDir, result.arquivoJson.slice(0, -5), true), /EEXIST/);
    const orphan = path.join(personDir, `${id}-v${secondOwner.fence.generation + 1n}.json`);
    fs.writeFileSync(orphan, '{}');
    const selectedPeople = await listDescriptors('pesquisadores', [], 'default', etl);
    assert.deepEqual(selectedPeople.map(item => item.arquivoJson), [result.arquivoJson]);
    const selectedBatch = await etl.createBatch([], selectedPeople);
    const selectedOwner = await etl.begin(selectedBatch.researcherJobs[0]);
    const saved = await processResearcherEtlFile(versionedPerson, id, async () => {}, () => {}, undefined, selectedOwner.fence);
    await etl.settle(selectedBatch.researcherJobs[0], saved, undefined, 0, selectedOwner.fence);
    await assert.rejects(etl.begin(oldBatch.researcherJobs[0]), /Versão de coleta substituída/);
    assert.equal((await listDescriptors('pesquisadores', [], 'default', etl)).length, 0);
    const queue = { async getJob() { return null; } };
    const preview = await retainCollectionFiles('default', etl, queue, queue);
    assert.equal(preview.arquivos, 1);
    assert.ok(fs.existsSync(personFile));
    const busyQueue = { async getJob() { return { async getState() { return 'active'; } }; } };
    assert.equal((await retainCollectionFiles('default', etl, busyQueue, busyQueue, true)).removidos, 0);
    assert.ok(fs.existsSync(personFile));
    const cleanup = await retainCollectionFiles('default', etl, queue, queue, true);
    assert.equal(cleanup.removidos, 1);
    assert.ok(!fs.existsSync(personFile) && fs.existsSync(orphan));
    assert.ok(fs.existsSync(path.join(root, 'processed-data', 'lattes', result.arquivoJson)));

    await prisma.filaExtracaoGrupo.create({ data: { dgpId: id, nome: 'Grupo Sintético', area: 'Área', instituicao: 'UFBA' } });
    const dgp = new DgpQueueRepository(prisma);
    const olderDgp = await dgp.createBatch([id]);
    const newerDgp = await dgp.createBatch([id]);
    const older = await dgp.begin(olderDgp.jobs[0]);
    const newer = await dgp.begin(newerDgp.jobs[0]);
    await assert.rejects(dgp.publishCollection(olderDgp.jobs[0], older.fence, async () => assert.fail('Coleta obsoleta')), /Tentativa substituída/);
    const dgpName = `${id}-v${newer.fence.generation}.json`;
    await dgp.publishCollection(newerDgp.jobs[0], newer.fence, async () => saveJsonAtomically({ idDgp: id, nome: 'Grupo Sintético', situacao: 'Certificado' }, path.dirname(groupFile), dgpName.slice(0, -5), true));
    assert.deepEqual((await listDescriptors('grupos', [], 'default', etl)).map(item => item.arquivoJson), [`${id}.json`]);
    await dgp.settle(newerDgp.jobs[0], { dgpId: id, arquivoJson: dgpName, tamanhoTotalBytes: 10, membrosExtraidos: 0, linhasExtraidas: 0, instituicoesExtraidas: 0, pesquisadoresEnfileirados: 0 }, undefined, 0, newer.fence);
    assert.deepEqual((await listDescriptors('grupos', [], 'default', etl)).map(item => item.arquivoJson), [dgpName]);
    assert.equal((await prisma.filaExtracaoGrupo.findUniqueOrThrow({ where: { dgpId: id } })).versaoColeta, newer.fence.generation);
    const simcc = new DgpQueueRepository(prisma, 'simcc');
    const simccBatch = await simcc.createBatch([id]);
    const simccOwner = await simcc.begin(simccBatch.jobs[0]);
    const simccName = `${id}-v${simccOwner.fence.generation}.json`;
    const simccDir = path.join(root, 'simcc', 'raw-data', 'dgp');
    fs.mkdirSync(simccDir, { recursive: true });
    await simcc.publishCollection(simccBatch.jobs[0], simccOwner.fence, async () => saveJsonAtomically({ idDgp: id, nome: 'Grupo Sintético', situacao: 'Certificado' }, simccDir, simccName.slice(0, -5), true));
    await simcc.settle(simccBatch.jobs[0], { dgpId: id, arquivoJson: simccName, tamanhoTotalBytes: 10, membrosExtraidos: 0, linhasExtraidas: 0, instituicoesExtraidas: 0, pesquisadoresEnfileirados: 0 }, undefined, 0, simccOwner.fence);
    const simccEtl = new EtlQueueRepository(prisma, 'simcc');
    assert.deepEqual((await listDescriptors('grupos', [], 'simcc', simccEtl)).map(item => item.arquivoJson), [simccName]);
    assert.deepEqual((await listDescriptors('grupos', [], 'default', etl)).map(item => item.arquivoJson), [dgpName]);
    await prisma.$transaction(tx => claimPipelineFence(tx, `etl:grupo:${id}`, simccBatch.id, randomUUID(), simccOwner.fence.generation));
    assert.deepEqual(await listDescriptors('grupos', [], 'default', etl), []);
    await prisma.$disconnect();
    console.log('PASS: rollback, disputas de posse entre lotes, cargas ETL e publicação Lattes.');
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
