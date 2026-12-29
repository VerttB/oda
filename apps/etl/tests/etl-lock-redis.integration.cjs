// Teste isolado: cria somente um Redis descartável e dados sintéticos locais.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');

test('despacho renova o lock e retoma após perder a posse', { timeout: 120000 }, async () => {
    const suffix = randomUUID();
    const container = `oda-lock-test-${suffix}`;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oda-lock-test-'));
    const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    let started = false, paused = false;
    let groupQueue, researcherQueue, dispatchQueue, events, runPromise;
    let releaseGate = () => {};
    const workers = [];
    try {
        docker('run', '-d', '--rm', '--name', container, '-p', '127.0.0.1::6379', 'redis:7-alpine');
        started = true;
        for (let i = 0; ; i++) {
            try { if (docker('exec', container, 'redis-cli', 'ping') === 'PONG') break; } catch {}
            if (i >= 50) throw new Error('Redis descartável não iniciou.');
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        const port = Number(docker('port', container, '6379/tcp').split(':').pop());
        assert.ok(port > 0);
        process.env.REDIS_URL = `redis://127.0.0.1:${port}/0`;
        process.env.SCRAPER_DATA_DIR = root;
        process.env.ODA_LOCK_FIXTURE_ROOT = root;
        const raw = path.join(root, 'raw-data', 'dgp');
        fs.mkdirSync(raw, { recursive: true });
        fs.writeFileSync(path.join(raw, '0000000000000001.json'), '{}');

        const queueModule = require.resolve('@oda/queue');
        const queueLib = require(queueModule);
        const { Queue, QueueEvents } = require('bullmq');
        class TestWorker extends queueLib.Worker {
            constructor(name, processor, options) {
                // Tempos reduzidos apenas no teste, sem mudar a configuração real.
                const kind = name === queueLib.QUEUE_NAMES.ETL_GROUPS ? 'group'
                    : name === queueLib.QUEUE_NAMES.ETL_RESEARCHERS ? 'researcher' : null;
                const target = kind ? pathToFileURL(path.join(__dirname, 'fixtures/load-lock-processor.cjs')) : processor;
                super(name, target, { ...options, lockDuration: 1200, lockRenewTime: 300, stalledInterval: 500,
                    ...(kind ? { workerForkOptions: { env: { ...process.env, ODA_LOCK_FIXTURE_KIND: kind } } } : {}) });
                workers.push(this);
            }
        }
        require.cache[queueModule].exports = { ...queueLib, Worker: TestWorker };
        const dbModule = require.resolve('../dist/queue/database');
        require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { prisma: {
            async $transaction(callback) { return callback({ async $executeRaw() {}, async $queryRaw() { return [{ ready: true }]; } }); },
        } } };
        const { runEtlWorkers } = require('../dist/queue/etlWorker');
        require.cache[queueModule].exports = queueLib;
        const connection = { host: '127.0.0.1', port };
        const prefix = `oda-lock-test-${suffix}`;
        groupQueue = new Queue(queueLib.QUEUE_NAMES.ETL_GROUPS, { connection });
        researcherQueue = new Queue(queueLib.QUEUE_NAMES.ETL_RESEARCHERS, { connection });
        dispatchQueue = new Queue(`${prefix}-dispatch`, { connection });
        events = new QueueEvents(dispatchQueue.name, { connection });
        for (const object of [groupQueue, researcherQueue, dispatchQueue, events]) object.on('error', () => {});
        await events.waitUntilReady();

        let created = 0;
        let mode = 'normal';
        let enteredGate, gate;
        const makeGate = () => {
            const entered = new Promise(resolve => { enteredGate = resolve; });
            gate = new Promise(resolve => { releaseGate = resolve; });
            return entered;
        };
        let entered = makeGate();
        const repository = {
            async publishedVersions() { return new Map(); },
            scope: 'default',
            async *openBatches() {},
            async getBatch() {
                if (mode === 'normal') await new Promise(resolve => setTimeout(resolve, 2500));
                if (mode === 'perder-lock') { enteredGate(); await gate; }
                return null;
            },
            async createBatch(groups, researchers, id) {
                created++;
                assert.equal(groups.length, 1);
                assert.equal(researchers.length, 0);
                return { id, groupJobs: groups, researcherJobs: researchers };
            },
        };
        runPromise = runEtlWorkers(groupQueue, researcherQueue, dispatchQueue, repository);
        // Registra eventual rejeição antes dos awaits para evitar rejeição não tratada.
        runPromise.catch(() => {});
        for (let i = 0; workers.length < 3; i++) {
            if (i >= 500) throw new Error('Workers ETL não iniciaram.');
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        const dispatch = workers.find(worker => worker.name === dispatchQueue.name);
        assert.ok(dispatch);
        let renewals = 0;
        dispatch.on('locksRenewed', () => renewals++);
        const payload = requestId => ({
            version: 1, requestId, requestedAt: new Date().toISOString(), tipo: 'GRUPOS', ids: [], scope: 'default',
        });
        const first = await dispatchQueue.add(queueLib.JOB_NAMES.ETL_DISPATCH, payload(randomUUID()));
        await first.waitUntilFinished(events, 15000);
        assert.ok(renewals > 0, 'Job longo não renovou o lock.');
        assert.equal(created, 1);

        mode = 'perder-lock';
        const second = await dispatchQueue.add(queueLib.JOB_NAMES.ETL_DISPATCH, payload(randomUUID()));
        const finished = second.waitUntilFinished(events, 20000);
        finished.catch(() => {});
        await entered;
        const failedRenewal = once(dispatch, 'lockRenewalFailed', { signal: AbortSignal.timeout(10000) });
        const redis = await dispatchQueue.client;
        assert.equal(await redis.del(dispatchQueue.toKey(`${second.id}:lock`)), 1);
        const [jobIds] = await failedRenewal;
        assert.ok(jobIds.includes(second.id));
        // A tentativa antiga não deve criar lote quando retornar da operação pendente.
        mode = 'retomar';
        await finished;
        assert.equal(created, 2, 'A tentativa antiga e a retomada criaram lotes duplicados.');
        assert.equal(await second.getState(), 'completed');
        releaseGate();
        await new Promise(resolve => setTimeout(resolve, 100));
        assert.equal(created, 2, 'A tentativa antiga publicou depois da retomada.');

        entered = makeGate();
        mode = 'perder-lock';
        const third = await dispatchQueue.add(queueLib.JOB_NAMES.ETL_DISPATCH, payload(randomUUID()));
        const thirdFinished = third.waitUntilFinished(events, 20000);
        thirdFinished.catch(() => {});
        await entered;
        const afterPause = once(dispatch, 'lockRenewalFailed', { signal: AbortSignal.timeout(10000) });
        docker('pause', container);
        paused = true;
        await new Promise(resolve => setTimeout(resolve, 2500));
        docker('unpause', container);
        paused = false;
        const [lostJobs] = await afterPause;
        assert.ok(lostJobs.includes(third.id));
        mode = 'retomar';
        await thirdFinished;
        assert.equal(created, 3, 'A interrupção do Redis causou lote duplicado.');
        assert.equal(await third.getState(), 'completed');
        releaseGate();
        await new Promise(resolve => setTimeout(resolve, 100));
        assert.equal(created, 3, 'A tentativa antiga publicou após a recuperação do Redis.');

        for (const kind of ['group', 'researcher']) {
            const targetQueue = kind === 'group' ? groupQueue : researcherQueue;
            const targetWorker = workers.find(worker => worker.name === targetQueue.name);
            const loadEvents = new QueueEvents(targetQueue.name, { connection });
            loadEvents.on('error', () => {});
            try {
                await loadEvents.waitUntilReady();
                const id = '0000000000000001';
                const job = await targetQueue.add(kind === 'group' ? queueLib.JOB_NAMES.ETL_GROUP : queueLib.JOB_NAMES.ETL_RESEARCHER, {
                    version: 1, requestedAt: new Date().toISOString(), pipelineLogId: randomUUID(), pipelineItemId: randomUUID(),
                    arquivoJson: `${id}.json`, tamanhoBytes: 2, hashArquivo: 'a'.repeat(64),
                    ...(kind === 'group' ? { dgpId: id, scope: 'default' } : { lattesId: id }),
                });
                const result = job.waitUntilFinished(loadEvents, 30000);
                result.catch(() => {});
                const marker = path.join(root, `${kind}-first`);
                for (let i = 0; !fs.existsSync(marker); i++) {
                    if (i >= 400) throw new Error(`Carga sintética ${kind} não iniciou.`);
                    await new Promise(resolve => setTimeout(resolve, 25));
                }
                const lostLock = once(targetWorker, 'lockRenewalFailed', { signal: AbortSignal.timeout(10000) });
                assert.equal(await (await targetQueue.client).del(targetQueue.toKey(`${job.id}:lock`)), 1);
                const [ids] = await lostLock;
                assert.ok(ids.includes(job.id));
                if (kind === 'group') {
                    // A primeira execução permanece bloqueada enquanto BullMQ
                    // recupera o job; a retomada precisa terminar sem ela.
                    await new Promise(resolve => setTimeout(resolve, 1800));
                    assert.equal(fs.existsSync(path.join(root, `${kind}-effects`)), false);
                }
                await result;
                assert.deepEqual(fs.readFileSync(path.join(root, `${kind}-effects`), 'utf8').trim().split('\n'), ['carga', 'settle']);
                // Só agora liberamos a execução antiga e confirmamos que o
                // cancelamento/fence impede publicação depois da retomada.
                fs.writeFileSync(path.join(root, `${kind}-release`), 'continue');
                for (let i = 0; !fs.existsSync(path.join(root, `${kind}-stale-cancelled`)); i++) {
                    if (i >= 200) throw new Error(`Tentativa antiga ${kind} não observou o cancelamento.`);
                    await new Promise(resolve => setTimeout(resolve, 25));
                }
                assert.deepEqual(fs.readFileSync(path.join(root, `${kind}-effects`), 'utf8').trim().split('\n'), ['carga', 'settle']);
            } finally { await loadEvents.close(); }
        }
        // O evento de conclusão pode chegar antes de todos os handlers locais
        // terminarem as tentativas que perderam seus locks.
        await new Promise(resolve => setTimeout(resolve, 2500));
        console.log('PASS: despacho e cargas de grupo/pesquisador retomaram sem publicar efeitos da tentativa cancelada.');
    } catch (error) {
        console.error('Falha no teste de recuperação:', error);
        throw error;
    } finally {
        releaseGate();
        // Libera também subprocessos de carga caso qualquer assert/espera falhe.
        for (const kind of ['group', 'researcher']) {
            fs.writeFileSync(path.join(root, `${kind}-release`), 'cleanup');
        }
        if (paused) docker('unpause', container);
        // O teste usa somente jobs sintéticos já observados; não aguarda processos
        // presos na finalização de uma tentativa cujo lock foi removido.
        console.log('Finalizando workers de teste.');
        await Promise.allSettled(workers.map(worker => worker.close(true)));
        console.log('Workers de teste encerrados.');
        if (runPromise) await runPromise.catch(() => {});
        console.log('Laço do worker de teste encerrado.');
        await Promise.allSettled([events, groupQueue, researcherQueue, dispatchQueue].filter(Boolean).map(item => item.close()));
        console.log('Conexões de teste encerradas.');
        if (started) docker('stop', '-t', '1', container);
        fs.rmSync(root, { recursive: true, force: true });
    }
});
