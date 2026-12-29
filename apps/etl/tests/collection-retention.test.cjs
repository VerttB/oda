const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('retenção consulta somente entidades com versões anteriores e interrompe antes de excluir após perder lock', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oda-retention-unit-'));
    process.env.SCRAPER_DATA_DIR = root;
    const { retainCollectionFiles } = require('../dist/queue/collectionRetention');
    const id = '0000000000000001';
    const other = '0000000000000002';
    const raw = path.join(root, 'raw-data', 'lattes');
    const processed = path.join(root, 'processed-data', 'lattes');
    fs.mkdirSync(raw, { recursive: true });
    fs.mkdirSync(processed, { recursive: true });
    const old = path.join(raw, `${id}.json`);
    const latest = path.join(processed, `${id}-v2.json`);
    const orphan = path.join(raw, `${id}-v3.json`);
    const firstCollection = path.join(raw, `${other}.json`);
    for (const file of [old, latest, orphan, firstCollection]) fs.writeFileSync(file, '{}');
    const queries = [];
    const repository = { async publishedVersions(kind, ids) { queries.push({ kind, ids }); return new Map([[id, 2n]]); } };
    const queue = { async getJob() { return null; } };
    try {
        const preview = await retainCollectionFiles('default', repository, queue, queue);
        assert.equal(preview.arquivos, 1);
        assert.deepEqual(queries, [{ kind: 'lattes', ids: [id] }]);
        assert.ok(fs.existsSync(old));

        let lost = false;
        const interrupted = { async getJob() { lost = true; return null; } };
        await assert.rejects(retainCollectionFiles('default', repository, queue, interrupted, true, () => {
            if (lost) throw new Error('Lock perdido');
        }), /Lock perdido/);
        assert.ok(fs.existsSync(old));

        assert.equal((await retainCollectionFiles('default', repository, queue, queue, true)).removidos, 1);
        assert.equal(fs.existsSync(old), false);
        assert.ok([latest, orphan, firstCollection].every(file => fs.existsSync(file)));
        queries.length = 0;
        assert.equal((await retainCollectionFiles('default', repository, queue, queue, true)).removidos, 0);
        assert.equal(queries.length, 0);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
