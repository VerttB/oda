const { execFileSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { test } = require('node:test');

test('identificação e carga de produções em PostgreSQL isolado', { timeout: 360000 }, async () => {
    const container = `oda-etl-perf-${randomUUID()}`;
    const redis = `${container}-redis`;
    const password = randomBytes(24).toString('hex');
    const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    let started = false;
    let redisStarted = false;
    let root;
    try {
        docker('run', '-d', '--rm', '--name', container, '-p', '127.0.0.1::5432',
            '-e', 'POSTGRES_DB=oda_etl_perf_test', '-e', `POSTGRES_PASSWORD=${password}`, 'pgvector/pgvector:pg18-trixie');
        started = true;
        const pgDeadline = Date.now() + 120000;
        for (;;) {
            try { docker('exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'oda_etl_perf_test'); break; } catch {}
            if (Date.now() > pgDeadline) throw new Error(`PostgreSQL de teste não iniciou.\n${docker('logs', '--tail', '30', container)}`);
            await new Promise(resolve => setTimeout(resolve, 500));
        }
        const port = Number(docker('port', container, '5432/tcp').split(':').pop());
        const workspace = path.resolve(__dirname, '../../..');
        const env = { ...process.env, DATABASE_URL: `postgresql://postgres:${password}@127.0.0.1:${port}/oda_etl_perf_test` };
        execFileSync(process.execPath, [path.join(workspace, 'shared/database/node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
            cwd: path.join(workspace, 'shared/database'), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 90000,
        });
        let fixture = process.env.ODA_ETL_PERF_FULL === '1' ? 'researcher-enrichment.cjs' : 'production-batch.cjs';
        if (process.env.ODA_ETL_VERIFY_REAL_JOBS === '1') {
            fixture = 'real-researcher-jobs.cjs';
            docker('run', '-d', '--rm', '--name', redis, '-p', '127.0.0.1::6379', 'redis:7-alpine');
            redisStarted = true;
            const redisDeadline = Date.now() + 60000;
            for (;;) {
                try { if (docker('exec', redis, 'redis-cli', 'ping') === 'PONG') break; } catch {}
                if (Date.now() > redisDeadline) throw new Error(`Redis de teste não iniciou.\n${docker('logs', '--tail', '20', redis)}`);
                await new Promise(resolve => setTimeout(resolve, 500));
            }
            env.REDIS_URL = `redis://127.0.0.1:${Number(docker('port', redis, '6379/tcp').split(':').pop())}/0`;
            root = fs.mkdtempSync(path.join(os.tmpdir(), 'oda-etl-real-jobs-'));
            env.SCRAPER_DATA_DIR = root;
        }
        const output = execFileSync(process.execPath, [path.join(__dirname, 'fixtures', fixture)], {
            cwd: path.resolve(__dirname, '..'), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
            timeout: process.env.ODA_ETL_PERF_SYSTEM === '1' ? 240000 : 90000,
        });
        console.log(output.trim());
    } finally {
        if (redisStarted) docker('stop', '-t', '1', redis);
        if (started) docker('stop', '-t', '1', container);
        if (root && path.dirname(path.resolve(root)) === path.resolve(os.tmpdir()) && path.basename(root).startsWith('oda-etl-real-jobs-')) {
            fs.rmSync(root, { recursive: true, force: true });
        }
    }
});
