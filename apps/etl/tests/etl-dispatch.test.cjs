const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

test('despacho le arquivos no host ETL e cria um unico lote', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oda-etl-dispatch-'));
    process.env.SCRAPER_DATA_DIR = root;
    const dgpDir = path.join(root, 'raw-data', 'dgp');
    const lattesDir = path.join(root, 'raw-data', 'lattes');
    fs.mkdirSync(dgpDir, { recursive: true });
    fs.mkdirSync(lattesDir, { recursive: true });
    fs.writeFileSync(path.join(dgpDir, '1234567890123456.json'), '{}');
    fs.writeFileSync(path.join(lattesDir, '6543210987654321.json'), '{}');

    const { prepareEtlBatch } = require('../dist/queue/etlBatch');
    const queue = { getJob: async () => null };
    const progress = [];
    const repository = {
        async publishedVersions() { return new Map(); },
        async *openBatches() {},
        getBatch: async () => null,
        createBatch: async (groups, researchers, id) => {
            assert.equal(groups.length, 1);
            assert.equal(researchers.length, 1);
            return { id, groupJobs: groups, researcherJobs: researchers };
        },
    };
    const result = await prepareEtlBatch({
        version: 1, requestId: '11111111-1111-4111-8111-111111111111',
        requestedAt: new Date().toISOString(), tipo: 'TODOS', ids: [], scope: 'default',
    }, queue, queue, repository, async (etapa, percentual) => progress.push({ etapa, percentual }));

    assert.deepEqual(result, {
        requestId: '11111111-1111-4111-8111-111111111111',
        pipelineLogId: '11111111-1111-4111-8111-111111111111', grupos: 1, pesquisadores: 1,
    });
    assert.deepEqual(progress.map(item => item.etapa), ['LENDO_ARQUIVOS', 'CRIANDO_LOTE', 'PUBLICANDO']);
    fs.rmSync(root, { recursive: true, force: true });
});

test('despacho permite o event loop avançar enquanto calcula os hashes', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oda-etl-dispatch-async-'));
    const previousDir = process.env.SCRAPER_DATA_DIR;
    const originalRead = fs.readFileSync;
    const dir = path.join(root, 'raw-data', 'lattes');
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 50; i++) {
        fs.writeFileSync(path.join(dir, `${String(i).padStart(16, '0')}.json`), '{}');
    }
    process.env.SCRAPER_DATA_DIR = root;
    for (const modulePath of ['../dist/queue/etlBatch', '../dist/commom/etlFile', '../dist/commom/config']) {
        delete require.cache[require.resolve(modulePath)];
    }
    const { prepareEtlBatch } = require('../dist/queue/etlBatch');
    const expectedHash = createHash('sha256').update('{}').digest('hex');
    let timerExecutou = false;
    try {
        fs.readFileSync = function (file, ...args) {
            if (typeof file === 'string' && file.startsWith(dir)) {
                throw new Error('O despacho nao deve ler JSON de forma sincrona');
            }
            return originalRead.call(this, file, ...args);
        };
        setImmediate(() => { timerExecutou = true; });
        const repository = {
            async publishedVersions() { return new Map(); },
            async *openBatches() {},
            async getBatch() { return null; },
            async createBatch(groups, researchers, id) {
                assert.equal(timerExecutou, true);
                assert.equal(groups.length, 0);
                assert.equal(researchers.length, 50);
                assert.ok(researchers.every(item => item.hashArquivo === expectedHash && item.tamanhoBytes === 2));
                return { id, groupJobs: groups, researcherJobs: researchers };
            },
        };
        const queue = { async getJob() { return null; } };
        const result = await prepareEtlBatch({
            version: 1, requestId: '11111111-1111-4111-8111-111111111112',
            requestedAt: new Date().toISOString(), tipo: 'PESQUISADORES', ids: [], scope: 'default',
        }, queue, queue, repository, async () => {});
        assert.equal(result.pesquisadores, 50);
    } finally {
        fs.readFileSync = originalRead;
        if (previousDir === undefined) delete process.env.SCRAPER_DATA_DIR;
        else process.env.SCRAPER_DATA_DIR = previousDir;
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('despacho cancelado durante a seleção não cria um lote', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oda-etl-dispatch-cancel-'));
    const previousDir = process.env.SCRAPER_DATA_DIR;
    const dir = path.join(root, 'raw-data', 'lattes');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '0000000000000001.json'), '{}');
    process.env.SCRAPER_DATA_DIR = root;
    for (const modulePath of ['../dist/queue/etlBatch', '../dist/commom/etlFile', '../dist/commom/config']) {
        delete require.cache[require.resolve(modulePath)];
    }
    const { prepareEtlBatch } = require('../dist/queue/etlBatch');
    let cancelado = false;
    const repository = {
        async publishedVersions() { return new Map(); },
        async *openBatches() {},
        async getBatch() { return null; },
        async createBatch() { assert.fail('Não deve criar lote depois do cancelamento'); },
    };
    const queue = { async getJob() { cancelado = true; return null; } };
    try {
        await assert.rejects(prepareEtlBatch({
            version: 1, requestId: '11111111-1111-4111-8111-111111111113',
            requestedAt: new Date().toISOString(), tipo: 'PESQUISADORES', ids: [], scope: 'default',
        }, queue, queue, repository, async () => {}, () => {
            if (cancelado) throw new Error('Lock perdido');
        }), /Lock perdido/);
    } finally {
        if (previousDir === undefined) delete process.env.SCRAPER_DATA_DIR;
        else process.env.SCRAPER_DATA_DIR = previousDir;
        fs.rmSync(root, { recursive: true, force: true });
    }
});
