const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { JOB_NAMES, QUEUE_NAMES } = require('@oda/queue');

let state;
function replace(name, exports) {
    const id = require.resolve(name);
    require.cache[id] = { id, filename: id, loaded: true, exports };
}
replace('../dist/queue/database', { prisma: {} });
replace('../dist/queue/etlRepository', { EtlQueueRepository: class {
    async begin() { return { cached: null, fence: { pipelineId: 'teste', itemId: 'teste', attempt: 1 } }; }
    async settle() { state.settled++; }
} });
replace('../dist/commom/etlFile', {
    EtlInputError: class extends Error {},
    resolveEtlFile: () => '/arquivo-sintetico.json',
    assertFileHash: () => {},
});
async function simulateLoad(report, assertActive) {
    state.started();
    await state.gate;
    assertActive();
    await report({ etapa: 'MOVENDO_ARQUIVO', percentual: 95 });
    state.effects++;
    return { arquivoMovido: true };
}
replace('../dist/dgpEtl', { processGroupEtlFile: (_file, _id, report, _scope, check) => simulateLoad(report, check) });
replace('../dist/lattesEtl', { processResearcherEtlFile: (_file, _id, report, check) => simulateLoad(report, check) });
const groupProcessor = require('../dist/queue/groups/groupProcessor').default;
const researcherProcessor = require('../dist/queue/researchers/researcherProcessor').default;

for (const kind of ['grupo', 'pesquisador']) {
    test(`carga de ${kind} interrompe antes de publicar após perda do lock`, async () => {
        let release, started;
        state = {
            settled: 0, effects: 0,
            gate: new Promise(resolve => { release = resolve; }),
            started: () => started(),
        };
        const begun = new Promise(resolve => { started = resolve; });
        const id = '0000000000000001';
        const data = {
            version: 1, requestedAt: new Date().toISOString(), pipelineLogId: randomUUID(),
            pipelineItemId: randomUUID(), arquivoJson: `${id}.json`, tamanhoBytes: 2, hashArquivo: 'a'.repeat(64),
            ...(kind === 'grupo' ? { dgpId: id, scope: 'default' } : { lattesId: id }),
        };
        const job = {
            data, attemptsMade: 0,
            name: kind === 'grupo' ? JOB_NAMES.ETL_GROUP : JOB_NAMES.ETL_RESEARCHER,
            queueName: QUEUE_NAMES.ETL_GROUPS,
            async updateProgress() {}, async log() {},
        };
        const controller = new AbortController();
        const processor = kind === 'grupo' ? groupProcessor : researcherProcessor;
        const running = processor(job, 'token', controller.signal);
        await begun;
        controller.abort('lock perdido');
        release();
        await assert.rejects(running, /Lock do job perdido/);
        assert.equal(state.effects, 0);
        assert.equal(state.settled, 0);
    });
}
