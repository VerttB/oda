// Processador sintético para observar tentativas simultâneas em Redis descartável.
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.ODA_LOCK_FIXTURE_ROOT;
const first = path.join(root, 'first');
const effects = path.join(root, 'effects');
const waitFor = async filename => {
    while (!fs.existsSync(path.join(root, filename))) await new Promise(resolve => setTimeout(resolve, 25));
};

module.exports = async (job, _token, signal) => {
    if (!fs.existsSync(first)) {
        await job.updateProgress({ etapa: 'PRIMEIRA', percentual: 10 });
        fs.writeFileSync(first, 'started', { flag: 'wx' });
        // Ignora deliberadamente o cancelamento apenas para simular mensagens
        // atrasadas do subprocesso, enquanto a nova tentativa já possui o lock.
        await waitFor('release-old-active');
        await job.updateProgress({ etapa: 'ANTIGA', percentual: 60 });
        fs.writeFileSync(path.join(root, 'old-active-attempt'), 'done');
        await waitFor('release');
        await job.updateProgress({ etapa: 'ANTIGA', percentual: 70 });
        fs.writeFileSync(path.join(root, 'old-completed-attempt'), 'done');
        if (signal?.aborted) throw new Error('Lock perdido');
        fs.appendFileSync(effects, 'tentativa-antiga\n');
    } else {
        await job.updateProgress({ etapa: 'NOVA', percentual: 40 });
        fs.writeFileSync(path.join(root, 'new-active'), 'started');
        await waitFor('release-new');
        await job.updateProgress({ etapa: 'CONCLUIDO', percentual: 100 });
        fs.appendFileSync(effects, 'nova-tentativa\n');
    }
    return { lattesId: '0000000000000001' };
};
