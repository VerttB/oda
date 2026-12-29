const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '../tsconfig.json') });
const { DgpQueueRepository } = require('../src/queue/dgp/dgpRepository');

test('reconciliacao DGP separa lotes gerais, SIMCC e legados', async () => {
    const rows = [undefined, 'default', 'simcc'].map((scope, index) => ({
        id: String(index), metadata: { queue: 'oda-dgp-scraper', scope, jobs: [], published: true },
    }));
    rows.push({ id: '3', metadata: { queue: 'oda-dgp-scraper-simcc', scope: 'simcc', jobs: [], published: true } });
    const prisma = { pipelineLog: { findMany: async ({ cursor }) => cursor ? [] : rows } };
    for (const [scope, expected] of [['default', ['0', '1']], ['simcc', ['2', '3']]]) {
        const ids = [];
        for await (const batch of new DgpQueueRepository(prisma, scope).openBatches()) ids.push(batch.id);
        assert.deepEqual(ids, expected);
    }
});

function database() {
    let state = { pipelines: {}, items: {}, groups: {}, executions: {}, fences: {} };
    let failCommit = false;
    const table = (name, key = 'id') => ({
        async create({ data }) {
            const row = { dataInicio: new Date(), ...structuredClone(data) };
            state[name][row[key]] = row;
            return structuredClone(row);
        },
        async findUnique({ where }) { return structuredClone(state[name][where[key]] || null); },
        async findUniqueOrThrow(query) {
            const row = await this.findUnique(query);
            if (!row) throw new Error('Registro ausente');
            return row;
        },
        async findMany({ where }) { return Object.values(state[name]).filter(row => row.pipelineLogId === where.pipelineLogId).map(row => structuredClone(row)); },
        async update({ where, data }) {
            const row = state[name][where[key]];
            for (const [field, value] of Object.entries(data)) {
                row[field] = value?.increment ? (row[field] || 0) + value.increment : structuredClone(value);
            }
            return structuredClone(row);
        },
    });
    const client = {
        pipelineLog: table('pipelines'), pipelineLogItem: table('items'), filaExtracaoGrupo: table('groups', 'dgpId'),
        async $queryRaw(strings, ...values) {
            const sql = strings.join('');
            if (sql.includes('INSERT INTO pipeline_fence')) {
                const [key, pipelineId, itemId] = values;
                const row = { geracao: (state.fences[key]?.geracao ?? 0n) + 1n, pipeline_log_id: pipelineId, pipeline_item_id: itemId };
                state.fences[key] = row;
                return [structuredClone(row)];
            }
            if (sql.includes('FROM pipeline_fence')) return state.fences[values[0]] ? [structuredClone(state.fences[values[0]])] : [];
            assert.match(sql, /FROM pipeline_log/);
            return [];
        },
        async $executeRaw(strings, itemId, pipelineId) {
            assert.match(strings.join(''), /INSERT INTO pipeline_item_execucao/);
            assert.ok(state.pipelines[pipelineId]);
            const execution = state.executions[itemId] ?? { pipelineLogId: pipelineId, tentativas: 0 };
            assert.equal(execution.pipelineLogId, pipelineId);
            execution.tentativas++;
            state.executions[itemId] = execution;
            return 1;
        },
        async $transaction(callback) {
            const previous = structuredClone(state);
            try {
                const result = await callback(client);
                if (failCommit) throw new Error('Commit indisponivel');
                return result;
            } catch (error) { state = previous; throw error; }
        },
    };
    return { client, state: () => state, fail: () => { failCommit = true; } };
}

async function fixture(count = 1) {
    const db = database();
    const repository = new DgpQueueRepository(db.client);
    const ids = Array.from({ length: count }, (_, i) => String(i + 1).padStart(16, '0'));
    for (const dgpId of ids) await db.client.filaExtracaoGrupo.create({ data: { dgpId, status: 'PENDENTE', tentativas: 0 } });
    const batch = await repository.createBatch(ids);
    const data = batch.jobs[0];
    const result = { dgpId: data.dgpId, arquivoJson: `${data.dgpId}.json`, tamanhoTotalBytes: 120,
        membrosExtraidos: 2, linhasExtraidas: 1, instituicoesExtraidas: 1, pesquisadoresEnfileirados: 2 };
    return { db, repository, batch, data, result };
}

function versionedResult(result, data, fence) {
    return { ...result, dgpId: data.dgpId, arquivoJson: `${data.dgpId}-v${fence.generation}.json` };
}

for (const { name, ids, expected } of [
    { name: 'vazio', ids: [], expected: null },
    { name: 'unitario', ids: ['1234567890123456'], expected: '1234567890123456' },
    { name: 'com varios grupos', ids: ['1234567890123456', '6543210987654321'], expected: null },
    { name: 'com IDs repetidos', ids: ['1234567890123456', '1234567890123456'], expected: '1234567890123456' },
]) {
    test(`criacao de lote ${name} define dgpId pela quantidade de grupos unicos`, async () => {
        const db = database();
        const repository = new DgpQueueRepository(db.client);
        const batch = await repository.createBatch(ids);
        const log = db.state().pipelines[batch.id];
        assert.equal(log.dgpId, expected);
        assert.deepEqual(log.metadata.jobs.map(job => job.dgpId), [...new Set(ids)]);
    });
}

test('publicacao com apenas um grupo aceito atualiza dgpId e preserva o lote ja selado', async () => {
    const s = await fixture(2);
    const accepted = s.batch.jobs[1];
    await s.repository.seal(s.batch, [accepted]);
    assert.equal(s.db.state().pipelines[s.batch.id].dgpId, accepted.dgpId);
    assert.equal(s.db.state().pipelines[s.batch.id].metadata.itensDuplicados, 1);

    await s.repository.seal(s.batch, s.batch.jobs);
    assert.equal(s.db.state().pipelines[s.batch.id].dgpId, accepted.dgpId);
    assert.deepEqual(s.db.state().pipelines[s.batch.id].metadata.jobs, [accepted]);

    const { fence } = await s.repository.begin(accepted);
    await s.repository.settle(accepted, versionedResult(s.result, accepted, fence), undefined, 0, fence);
    assert.equal(s.db.state().pipelines[s.batch.id].dgpId, accepted.dgpId);
    assert.equal(s.db.state().pipelines[s.batch.id].status, 'CONCLUIDO');
    assert.equal(s.db.state().items[accepted.pipelineItemId].entidadeId, accepted.dgpId);
});

test('lote SIMCC registra o escopo no manifesto e nos jobs', async () => {
    const db = database();
    const repository = new DgpQueueRepository(db.client);
    const batch = await repository.createBatch(['1234567890123456'], 'simcc');
    const log = db.state().pipelines[batch.id];
    assert.equal(log.metadata.scope, 'simcc');
    assert.equal(batch.jobs[0].scope, 'simcc');
});

test('publicacao sem grupos aceitos limpa dgpId do lote unitario', async () => {
    const s = await fixture();
    assert.equal(s.db.state().pipelines[s.batch.id].dgpId, s.data.dgpId);
    await s.repository.seal(s.batch, []);
    const log = s.db.state().pipelines[s.batch.id];
    assert.equal(log.dgpId, null);
    assert.equal(log.status, 'CONCLUIDO');
    assert.equal(log.metadata.itensDuplicados, 1);
    assert.equal(log.metadata.itensFila, 0);
    assert.equal(Object.keys(s.db.state().items).length, 0);
});

test('sucesso antes do fim da publicacao so encerra o lote depois de sela-lo', async () => {
    const s = await fixture();
    const { fence } = await s.repository.begin(s.data);
    await s.repository.settle(s.data, versionedResult(s.result, s.data, fence), undefined, 0, fence);
    assert.equal(s.db.state().pipelines[s.batch.id].status, 'EMANDAMENTO');
    assert.equal(s.db.state().pipelines[s.batch.id].dgpId, s.data.dgpId);
    await s.repository.seal(s.batch, s.batch.jobs);
    const log = s.db.state().pipelines[s.batch.id];
    assert.equal(log.status, 'CONCLUIDO');
    assert.equal(log.dgpId, s.data.dgpId);
    assert.equal(log.quantidadeSucessos, 1);
    assert.equal(log.metadata.tamanhoTotalBytes, 120);
});

test('redelivery apos sucesso nao repete a coleta nem incrementa os totais', async () => {
    const s = await fixture();
    await s.repository.seal(s.batch, s.batch.jobs);
    const { fence } = await s.repository.begin(s.data);
    const result = versionedResult(s.result, s.data, fence);
    await s.repository.settle(s.data, result, undefined, 0, fence);
    assert.deepEqual(await s.repository.begin(s.data), { cached: result, fence: null });
    await s.repository.settle(s.data, result, undefined, 0, fence);
    assert.equal(Object.keys(s.db.state().items).length, 1);
    assert.equal(s.db.state().groups[s.data.dgpId].tentativas, 1);
    assert.equal(s.db.state().executions[s.data.pipelineItemId].tentativas, 1);
    assert.equal(s.db.state().pipelines[s.batch.id].metadata.tamanhoTotalBytes, 120);
});

test('falha de commit reverte fila, item e contadores juntos', async () => {
    const s = await fixture();
    await s.repository.seal(s.batch, s.batch.jobs);
    const { fence } = await s.repository.begin(s.data);
    s.db.fail();
    await assert.rejects(s.repository.settle(s.data, versionedResult(s.result, s.data, fence), undefined, 0, fence), /Commit indisponivel/);
    assert.equal(s.db.state().groups[s.data.dgpId].status, 'PROCESSANDO');
    assert.equal(Object.keys(s.db.state().items).length, 0);
    assert.equal(s.db.state().pipelines[s.batch.id].quantidadeSucessos, 0);
});

test('duas tentativas preservam inicio; erro final encerra apenas seu grupo', async () => {
    const s = await fixture(2);
    await s.repository.seal(s.batch, s.batch.jobs);
    assert.equal(s.db.state().pipelines[s.batch.id].dgpId, null);
    const { fence: oldFence } = await s.repository.begin(s.data);
    const start = s.db.state().groups[s.data.dgpId].processamentoIniciadoEm;
    const { fence } = await s.repository.begin(s.data);
    assert.deepEqual(s.db.state().groups[s.data.dgpId].processamentoIniciadoEm, start);
    assert.equal(s.db.state().groups[s.data.dgpId].tentativas, 2);
    assert.equal(s.db.state().executions[s.data.pipelineItemId].tentativas, 2);
    await assert.rejects(s.repository.publishCollection(s.data, oldFence, async () => assert.fail('Posse obsoleta')), /Tentativa substituída/);
    await s.repository.settle(s.data, null, 'Processo caiu', 4, fence);
    const state = s.db.state();
    assert.equal(state.groups[s.data.dgpId].status, 'ERRO');
    assert.equal(state.groups[s.data.dgpId].ultimoErroId, s.data.pipelineItemId);
    assert.equal(state.groups[s.batch.jobs[1].dgpId].status, 'PENDENTE');
    assert.equal(state.pipelines[s.batch.id].status, 'EMANDAMENTO');
    assert.equal(state.pipelines[s.batch.id].dgpId, null);
    assert.equal(state.items[s.data.pipelineItemId].entidadeId, s.data.dgpId);
    const second = s.batch.jobs[1];
    const { fence: secondFence } = await s.repository.begin(second);
    await s.repository.settle(second, versionedResult(s.result, second, secondFence), undefined, 0, secondFence);
    assert.equal(s.db.state().pipelines[s.batch.id].status, 'ERRO');
    assert.equal(s.db.state().pipelines[s.batch.id].registrosProcessados, 2);
    assert.equal(s.db.state().pipelines[s.batch.id].dgpId, null);
    assert.equal(s.db.state().items[second.pipelineItemId].entidadeId, second.dgpId);
});
