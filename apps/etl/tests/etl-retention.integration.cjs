const assert = require('node:assert/strict');
const { test } = require('node:test');
const { execFileSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('agendamentos únicos executam a retenção local nos dois escopos', { timeout: 180000 }, async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oda-retention-test-'));
    const pg = `oda-retention-pg-${randomUUID()}`;
    const redis = `oda-retention-redis-${randomUUID()}`;
    const password = randomBytes(24).toString('hex');
    const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const started = [], queues = [], workers = [], runs = [], listeners = [];
    let prisma;
    try {
        docker('run', '-d', '--rm', '--name', pg, '-p', '127.0.0.1::5432', '-e', 'POSTGRES_DB=oda_retention_test',
            '-e', `POSTGRES_PASSWORD=${password}`, 'pgvector/pgvector:pg18-trixie');
        started.push(pg);
        docker('run', '-d', '--rm', '--name', redis, '-p', '127.0.0.1::6379', 'redis:7-alpine');
        started.push(redis);
        for (let i = 0; ; i++) {
            try {
                docker('exec', pg, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'oda_retention_test');
                if (docker('exec', redis, 'redis-cli', 'ping') === 'PONG') break;
            } catch {}
            if (i >= 120) throw new Error('Banco ou Redis de teste não iniciou.');
            await new Promise(resolve => setTimeout(resolve, 250));
        }
        const port = (container, service) => Number(docker('port', container, `${service}/tcp`).split(':').pop());
        process.env.DATABASE_URL = `postgresql://postgres:${password}@127.0.0.1:${port(pg, 5432)}/oda_retention_test`;
        process.env.REDIS_URL = `redis://127.0.0.1:${port(redis, 6379)}/0`;
        process.env.SCRAPER_DATA_DIR = root;
        const databaseDir = path.resolve(__dirname, '../../../shared/database');
        execFileSync(process.execPath, [path.join(databaseDir, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
            cwd: databaseDir, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 90000,
        });

        const queueModule = require.resolve('@oda/queue');
        const lib = require(queueModule);
        class TestWorker extends lib.Worker { constructor(...args) { super(...args); workers.push(this); } }
        require.cache[queueModule].exports = { ...lib, Worker: TestWorker };
        const { runEtlWorkers } = require('../dist/queue/etlWorker');
        require.cache[queueModule].exports = lib;
        const { EtlQueueRepository } = require('../dist/queue/etlRepository');
        prisma = require('../dist/queue/database').prisma;
        const { QueueEvents } = require('bullmq');
        const { registerEtlRetentionSchedules } = require('../../system-worker/dist/queue/etlRetentionSchedule');
        const id = '0000000000000001', busyId = '0000000000000002', pendingId = '0000000000000003';
        await prisma.filaExtracaoGrupo.createMany({ data: [id, busyId, pendingId].map(dgpId => ({
            dgpId, nome: 'Grupo sintético', area: 'Área', instituicao: 'UFBA', versaoColeta: 2n, versaoColetaSimcc: 3n,
        })) });
        await prisma.filaExtracaoPesquisador.create({ data: { lattesId: id, nome: 'Pessoa sintética', versaoColeta: 2n } });

        const write = (relativeDir, fileName) => {
            const dir = path.join(root, relativeDir);
            fs.mkdirSync(dir, { recursive: true });
            const file = path.join(dir, fileName);
            fs.writeFileSync(file, '{}');
            return file;
        };
        const oldGeneral = [write('raw-data/dgp', `${id}-v1.json`), write('processed-data/dgp', `${id}.json`), write('raw-data/lattes', `${id}.json`)];
        const oldSimcc = [write('simcc/raw-data/dgp', `${id}-v1.json`), write('simcc/processed-data/dgp', `${id}-v2.json`)];
        const protectedFiles = [write('processed-data/dgp', `${id}-v2.json`), write('processed-data/lattes', `${id}-v2.json`),
            write('simcc/processed-data/dgp', `${id}-v3.json`), write('raw-data/dgp', `${id}-v3.json`),
            write('raw-data/dgp', `${busyId}-v1.json`), write('processed-data/dgp', `${busyId}-v2.json`),
            write('processed-data/dgp', `${pendingId}-v1.json`), write('raw-data/dgp', `${pendingId}-v2.json`),
            write('simcc/raw-data/lattes', `${id}-v1.json`)];

        const researchers = lib.createEtlResearcherQueue();
        queues.push(researchers);
        await researchers.pause();
        const scopes = [];
        for (const scope of ['default', 'simcc']) {
            const groups = lib.createEtlGroupQueue(scope);
            const dispatch = lib.createEtlDispatchQueue(scope);
            queues.push(groups, dispatch);
            await groups.pause();
            if (scope === 'default') await groups.add(lib.JOB_NAMES.ETL_GROUP, {}, { jobId: lib.etlGroupJobId(busyId) });
            const events = new QueueEvents(dispatch.name, { connection: lib.createQueueConnection('worker') });
            listeners.push(events);
            await events.waitUntilReady();
            scopes.push({ scope, groups, dispatch, events });
            const run = runEtlWorkers(groups, researchers, dispatch, new EtlQueueRepository(prisma, scope));
            run.catch(() => {});
            runs.push(run);
        }
        await registerEtlRetentionSchedules(true);
        await registerEtlRetentionSchedules(true);
        const executions = [];
        for (const { scope, dispatch, events } of scopes) {
            const schedules = await dispatch.getJobSchedulers();
            assert.equal(schedules.length, 1, 'Reinício do system-worker não deve duplicar agendamentos.');
            const [schedule] = schedules;
            assert.equal(schedule.pattern, scope === 'default' ? '30 7 * * *' : '45 7 * * *');
            assert.equal(schedule.tz, 'America/Bahia');
            assert.equal(schedule.name, lib.JOB_NAMES.ETL_COLLECTION_RETENTION);
            assert.equal(schedule.key, `etl-collection-retention-${scope}-daily`);
            // Encurta o cron apenas no Redis descartável para disparar o agendamento real.
            const next = await dispatch.upsertJobScheduler(schedule.key, { pattern: '*/2 * * * * *', limit: 1 }, {
                name: schedule.name, data: schedule.template.data, opts: schedule.template.opts,
            });
            executions.push(next.waitUntilFinished(events, 30000));
        }
        const results = await Promise.all(executions);
        assert.equal(results[0].retencao.removidos, 3);
        assert.equal(results[1].retencao.removidos, 2);
        assert.ok([...oldGeneral, ...oldSimcc].every(file => !fs.existsSync(file)));
        assert.ok(protectedFiles.every(file => fs.existsSync(file)), 'Arquivos atuais, pendentes, ativos ou de outro escopo devem ser preservados.');
        await registerEtlRetentionSchedules(false);
        for (const { dispatch } of scopes) assert.equal((await dispatch.getJobSchedulers()).length, 0);
    } finally {
        await Promise.allSettled(workers.map(worker => worker.close(true)));
        await Promise.allSettled(runs);
        await Promise.allSettled([...listeners, ...queues].map(queue => queue.close()));
        await prisma?.$disconnect();
        for (const container of started.reverse()) docker('stop', '-t', '1', container);
        fs.rmSync(root, { recursive: true, force: true });
    }
});
