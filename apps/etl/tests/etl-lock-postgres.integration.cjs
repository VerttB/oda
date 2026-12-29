// PostgreSQL descartável: não usa o DATABASE_URL nem os dados do ambiente.
const { execFileSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

test('cancelamento reverte carga real de grupo e pesquisador', { timeout: 120000 }, async () => {
    const container = `oda-lock-pg-${randomUUID()}`;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oda-lock-pg-'));
    const password = randomBytes(24).toString('hex');
    const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    let started = false;
    try {
        docker('run', '-d', '--rm', '--name', container, '-p', '127.0.0.1::5432',
            '-e', 'POSTGRES_DB=oda_lock_test', '-e', `POSTGRES_PASSWORD=${password}`, 'pgvector/pgvector:pg18-trixie');
        started = true;
        for (let i = 0; ; i++) {
            try { docker('exec', container, 'pg_isready', '-U', 'postgres', '-d', 'oda_lock_test'); break; } catch {}
            if (i >= 80) throw new Error('PostgreSQL descartável não iniciou.');
            await new Promise(resolve => setTimeout(resolve, 250));
        }
        const port = Number(docker('port', container, '5432/tcp').split(':').pop());
        const databaseUrl = `postgresql://postgres:${password}@127.0.0.1:${port}/oda_lock_test`;
        const workspace = path.resolve(__dirname, '../../..');
        const env = { ...process.env, DATABASE_URL: databaseUrl, SCRAPER_DATA_DIR: root };
        execFileSync(process.execPath, [path.join(workspace, 'shared/database/node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
            cwd: path.join(workspace, 'shared/database'), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 90000,
        });
        // Prisma e os módulos de carga excedem o limite de heap que o Node
        // detecta neste host; limite explícito mantém o teste isolado e estável.
        const output = execFileSync(process.execPath, ['--max-old-space-size=512', path.join(__dirname, 'fixtures/lock-rollback.cjs')], {
            cwd: path.resolve(__dirname, '..'), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000,
        });
        if (!output.includes('PASS:')) throw new Error('Teste de rollback não produziu confirmação.');
        console.log(output.trim());
    } finally {
        if (started) docker('stop', '-t', '1', container);
        fs.rmSync(root, { recursive: true, force: true });
    }
});
