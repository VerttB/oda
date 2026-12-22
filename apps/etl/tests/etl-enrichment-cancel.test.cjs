const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getOpenAlexData, linkProductionDoi, linkProductionOpenAlex } = require('../dist/lattes/enrichment');

test('cancelamento interrompe consultas externas da tentativa sem tratar como ausência de dados', async () => {
    const originalFetch = global.fetch;
    const previousKey = process.env.OPEN_ALEX_KEY;
    process.env.OPEN_ALEX_KEY = 'teste-sem-rede';
    try {
        for (const call of [
            signal => getOpenAlexData('0000-0000-0000-0000', signal),
            signal => linkProductionDoi('10.0000/teste', signal),
            signal => linkProductionOpenAlex('10.0000/teste', signal),
        ]) {
            let started;
            const ready = new Promise(resolve => { started = resolve; });
            global.fetch = async (_url, { signal }) => new Promise((_, reject) => {
                signal.addEventListener('abort', () => reject(new Error('fetch interrompido')), { once: true });
                started();
            });
            const controller = new AbortController();
            const request = call(controller.signal);
            await ready;
            controller.abort();
            await assert.rejects(request, /Lock do job perdido/);
        }
    } finally {
        global.fetch = originalFetch;
        if (previousKey === undefined) delete process.env.OPEN_ALEX_KEY;
        else process.env.OPEN_ALEX_KEY = previousKey;
    }
});
