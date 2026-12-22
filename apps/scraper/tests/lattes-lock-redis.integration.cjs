// Exercita o worker real com processador sintético e Redis descartável.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

test('Lattes não deve executar efeitos ou publicar progresso da tentativa que perdeu o lock', { timeout: 120000 }, async () => {
    const container = `oda-lattes-lock-test-${randomUUID()}`;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oda-lattes-lock-'));
    const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    let started = false, queue, events, runPromise;
    const workers = [];
    try {
        docker('run', '-d', '--rm', '--name', container, '-p', '127.0.0.1::6379', 'redis:7-alpine');
        started = true;
        for (let i = 0; ; i++) {
            try { if (docker('exec', container, 'redis-cli', 'ping') === 'PONG') break; } catch {}
            if (i >= 50) throw new Error('Redis descartável não iniciou.');
            await sleep(100);
        }
        const port = Number(docker('port', container, '6379/tcp').split(':').pop());
        process.env.REDIS_URL = `redis://127.0.0.1:${port}/0`;
        process.env.ODA_LOCK_FIXTURE_ROOT = root;
        const queueModule = require.resolve('@oda/queue');
        const queueLib = require(queueModule);
        const { Queue, QueueEvents } = require('bullmq');
        class TestWorker extends queueLib.Worker {
            constructor(name, _processor, options) {
                super(name, pathToFileURL(path.join(__dirname, 'fixtures/lattes-lock-processor.cjs')),
                    { ...options, lockDuration: 1200, lockRenewTime: 300, stalledInterval: 500 });
                workers.push(this);
            }
        }
        require.cache[queueModule].exports = { ...queueLib, Worker: TestWorker };
        const { runLattesWorker } = require('../dist/queue/lattes/lattesWorker');
        require.cache[queueModule].exports = queueLib;
        const connection = { host: '127.0.0.1', port };
        queue = new Queue(queueLib.QUEUE_NAMES.LATTES_SCRAPER, { connection });
        events = new QueueEvents(queue.name, { connection });
        queue.on('error', () => {});
        events.on('error', () => {});
        await events.waitUntilReady();
        const repository = { async *openBatches() {} };
        runPromise = runLattesWorker(queue, repository);
        runPromise.catch(() => {});
        for (let i = 0; !workers.length; i++) {
            if (i >= 500) throw new Error('Worker Lattes não iniciou.');
            await sleep(10);
        }
        const worker = workers[0];
        const job = await queue.add(queueLib.JOB_NAMES.SCRAPE_LATTES_RESEARCHER, { lattesId: '0000000000000001' });
        const result = job.waitUntilFinished(events, 45000);
        result.catch(() => {});
        const waitMarker = async name => {
            const deadline = Date.now() + 20000;
            while (!fs.existsSync(path.join(root, name))) {
                if (Date.now() > deadline) throw new Error(`Processador não alcançou ${name}.`);
                await sleep(25);
            }
        };
        await waitMarker('first');
        const renewalFailed = once(worker, 'lockRenewalFailed', { signal: AbortSignal.timeout(10000) });
        assert.equal(await (await queue.client).del(queue.toKey(`${job.id}:lock`)), 1);
        const [lost] = await renewalFailed;
        assert.ok(lost.includes(job.id));
        await waitMarker('new-active');
        fs.writeFileSync(path.join(root, 'release-old-active'), 'continue');
        await waitMarker('old-active-attempt');
        fs.writeFileSync(path.join(root, 'release-new'), 'continue');
        await result;
        const oldFinished = new Promise(resolve => {
            const listener = error => {
                if (error.message.includes('Missing lock for job') && error.message.includes('moveToFinished')) {
                    worker.off('error', listener);
                    resolve();
                }
            };
            worker.on('error', listener);
        });
        fs.writeFileSync(path.join(root, 'release'), 'continue');
        await waitMarker('old-completed-attempt');
        let oldTimeout;
        try {
            await Promise.race([oldFinished, new Promise((_, reject) => {
                oldTimeout = setTimeout(() => reject(new Error('Tentativa antiga não finalizou.')), 10000);
            })]);
        } finally { clearTimeout(oldTimeout); }
        const lines = fs.readFileSync(path.join(root, 'effects'), 'utf8').trim().split('\n');
        assert.deepEqual(lines, ['nova-tentativa'], 'Tentativa antiga ainda executou efeitos após perder o lock.');
        const completed = await queue.getJob(job.id);
        assert.equal(await completed.getState(), 'completed');
        assert.equal(completed.progress.percentual, 100);
        const stream = JSON.parse(docker('exec', container, 'redis-cli', '--json', 'XRANGE', queue.toKey('events'), '-', '+'));
        const published = stream.map(([, fields]) => Object.fromEntries(Array.from({ length: fields.length / 2 }, (_, index) => fields.slice(index * 2, index * 2 + 2))))
            .filter(event => event.event === 'progress' && event.jobId === job.id).map(event => JSON.parse(event.data).percentual);
        assert.deepEqual(published, [10, 40, 100], 'Somente o dono do token pode gravar ou emitir progresso.');
    } finally {
        for (const gate of ['release', 'release-old-active', 'release-new']) fs.writeFileSync(path.join(root, gate), 'continue');
        if (workers.length) process.emit('SIGTERM');
        if (runPromise) await runPromise.catch(() => {});
        await Promise.allSettled([events, queue].filter(Boolean).map(item => item.close()));
        if (started) docker('stop', '-t', '1', container);
        fs.rmSync(root, { recursive: true, force: true });
    }
});
