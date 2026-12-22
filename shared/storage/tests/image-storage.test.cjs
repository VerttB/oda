const { test } = require('node:test');
const assert = require('node:assert/strict');
const fsPromises = require('node:fs/promises');
const { access, mkdtemp, readFile, readdir, rm } = fsPromises;
const { tmpdir } = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { ImageStorage, detectImageFormat, imageKeyFromStaticPath } = require('../dist');
const { describeStorageError, annotateStorageError } = require('../dist/operation-error');

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZkAAAAASUVORK5CYII=', 'base64');
const id = '1234567890123456';
const config = { IMAGE_STORAGE: 's3', S3_ENDPOINT: 'https://s3.example.test', S3_BUCKET: 'imagens',
  S3_ACCESS_KEY: 'fixture-access-key', S3_SECRET_KEY: 'fixture-secret-key' };

test('reconhece o formato pelos bytes, inclusive WebP salvo com outra extensao; rejeita HTML', () => {
  assert.equal(detectImageFormat(png).extension, 'png');
  assert.equal(detectImageFormat(Buffer.from('RIFFxxxxWEBPxxxx')).contentType, 'image/webp');
  assert.equal(detectImageFormat(Buffer.from([255,216,255,224,0,0,0,0,0,0,0,0])).extension, 'jpg');
  assert.throws(() => detectImageFormat(Buffer.from('<html>erro no CNPq</html>')), /nao reconhecido/);
});

test('referencias JPG e WebP antigas usam a mesma chave; rejeita caminhos fora do acervo', () => {
  assert.equal(imageKeyFromStaticPath(`/static/${id}.webp`), `pesquisadores/${id}`);
  assert.equal(imageKeyFromStaticPath(`/static/${id}.jpg`), `pesquisadores/${id}`);
  assert.equal(imageKeyFromStaticPath('/static/instituicoes/uneb.svg'), 'instituicoes/uneb.svg');
  for (const reference of ['/static/../.env', '/static/instituicoes/%2e%2e/x.svg', '/static/instituicoes/%2f.env.svg', '/static/a.png?token=1']) {
    assert.equal(imageKeyFromStaticPath(reference), null);
  }
});

test('modo local salva a extensao real sem credenciais S3', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'oda-image-local-'));
  const storage = new ImageStorage({});
  try {
    assert.equal(await storage.saveResearcherImage(id, png, directory), `/static/${id}.png`);
    assert.deepEqual(await readFile(path.join(directory, `${id}.png`)), png);
    assert.equal(await storage.resolveImageUrl(`/static/${id}.png`), `/static/${id}.png`);
  } finally { storage.destroy(); await rm(directory, { recursive: true }); }
});

test('fotos de tentativas diferentes não sobrescrevem a referência publicada', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'oda-image-versions-'));
  const storage = new ImageStorage({});
  const versionA = 'v11111111-1111-4111-8111-111111111111-1';
  const versionB = 'v22222222-2222-4222-8222-222222222222-2';
  const updated = Buffer.concat([png, Buffer.from('outro-conteudo')]);
  const immutable = `h${createHash('sha256').update(updated).digest('hex')}`;
  try {
    const newer = await storage.saveResearcherImage(id, updated, directory, undefined, versionB);
    const older = await storage.saveResearcherImage(id, png, directory, undefined, versionA);
    assert.notEqual(older, newer);
    assert.equal(imageKeyFromStaticPath(newer), `pesquisadores/${id}/${immutable}`);
    assert.deepEqual(await readFile(path.join(directory, 'pesquisadores', id, `${immutable}.png`)), updated);
    assert.equal(await storage.resolveImageUrl(newer), newer);
    const s3 = new ImageStorage(config);
    try {
      const url = new URL(await s3.resolveImageUrl(`s3://imagens/pesquisadores/${id}/${immutable}`));
      assert.equal(url.pathname, `/imagens/pesquisadores/${id}/${immutable}`);
    } finally { s3.destroy(); }
    await assert.rejects(storage.saveResearcherImage(id, png, directory, undefined, '../foto'), /invalida/);
  } finally { storage.destroy(); await rm(directory, { recursive: true }); }
});

test('foto cancelada antes da gravação não cria arquivo local', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'oda-image-cancel-'));
  const storage = new ImageStorage({});
  const controller = new AbortController();
  controller.abort();
  try {
    await assert.rejects(storage.saveResearcherImage(id, png, directory, controller.signal), /cancelado/);
    await assert.rejects(access(path.join(directory, `${id}.png`)), { code: 'ENOENT' });
  } finally { storage.destroy(); await rm(directory, { recursive: true }); }
});

test('cancelamento durante gravação preserva a foto anterior e remove o temporário', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'oda-image-interrupted-'));
  const storage = new ImageStorage({});
  const controller = new AbortController();
  const originalWrite = fsPromises.writeFile;
  const previous = Buffer.from('foto-anterior');
  await originalWrite(path.join(directory, `${id}.png`), previous);
  t.mock.method(fsPromises, 'writeFile', async filename => {
    await originalWrite(filename, 'parcial');
    controller.abort();
    throw new Error('gravação interrompida');
  });
  try {
    await assert.rejects(storage.saveResearcherImage(id, png, directory, controller.signal), /interrompida/);
    assert.deepEqual(await readFile(path.join(directory, `${id}.png`)), previous);
    assert.deepEqual(await readdir(directory), [`${id}.png`]);
  } finally { storage.destroy(); await rm(directory, { recursive: true }); }
});

test('assina leitura sem acessar a rede e nao assina objetos de outro bucket ou fora das imagens', async () => {
  const storage = new ImageStorage(config);
  try {
    const url = new URL(await storage.resolveImageUrl(`/static/${id}.webp`));
    assert.equal(url.hostname, 's3.example.test');
    assert.equal(url.pathname, `/imagens/pesquisadores/${id}`);
    assert.equal(url.searchParams.get('X-Amz-Expires'), '3600');
    assert.ok(url.searchParams.get('X-Amz-Signature'));
    assert.equal(await storage.resolveImageUrl('s3://outro/pesquisadores/' + id), null);
    assert.equal(await storage.resolveImageUrl('s3://imagens/backups/banco.sql'), null);
    assert.equal(await storage.resolveImageUrl('https://externo.test/foto.png'), 'https://externo.test/foto.png');
  } finally { storage.destroy(); }
});

test('configuracao S3 incompleta e validade incorreta falham de forma explicita', () => {
  assert.throws(() => new ImageStorage({ IMAGE_STORAGE: 's3' }), /exige/);
  assert.throws(() => new ImageStorage({ ...config, S3_URL_TTL_SECONDS: '0' }), /entre/);
  assert.throws(() => new ImageStorage({ ...config, S3_ENDPOINT: 'https://user:pass@example.test' }), /sem caminho/);
});

test('envio HTTP preserva os bytes e MIME; reexecucao ignora a foto identica e falha preserva copia local', async () => {
  let stored;
  let puts = 0;
  let fail = false;
  const server = http.createServer(async (request, response) => {
    if (fail === request.method) {
      response.writeHead(403, request.method === 'HEAD'
        ? { 'content-type': 'text/html', server: 'cloudflare', 'cf-ray': 'fixture-ray', 'cf-mitigated': 'challenge' }
        : { 'content-type': 'application/xml' });
      response.end('<Error><Code>AccessDenied</Code></Error>'); return;
    }
    if (request.method === 'HEAD') {
      response.writeHead(stored ? 200 : 404, stored ? {
        'content-length': stored.body.length, 'content-type': stored.type, 'x-amz-meta-sha256': stored.hash,
      } : {});
      response.end(); return;
    }
    const parts = [];
    for await (const chunk of request) parts.push(chunk);
    stored = { body: Buffer.concat(parts), hash: request.headers['x-amz-meta-sha256'], type: request.headers['content-type'] };
    puts++; response.writeHead(200, { ETag: '"fixture"' }); response.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const directory = await mkdtemp(path.join(tmpdir(), 'oda-image-s3-'));
  const storage = new ImageStorage({ ...config, S3_ENDPOINT: `http://127.0.0.1:${server.address().port}` });
  try {
    const reference = await storage.saveResearcherImage(id, png, directory);
    assert.equal(reference, `s3://imagens/pesquisadores/${id}`);
    assert.ok(!reference.includes('X-Amz'));
    assert.deepEqual(stored.body, png);
    assert.equal(stored.type, 'image/png');
    await storage.saveResearcherImage(id, png, directory);
    assert.equal(puts, 1);
    fail = 'HEAD';
    await assert.rejects(storage.saveResearcherImage(id, png, directory), error => {
      assert.equal(error.storageOperation, 'HEAD');
      assert.equal(error.$metadata.httpStatusCode, 403);
      assert.ok(describeStorageError(error).includes('cf-mitigated=challenge'));
      return true;
    });
    assert.deepEqual(await readFile(path.join(directory, `${id}.png`)), png);
    fail = 'PUT';
    await assert.rejects(storage.putImage(`pesquisadores/${id}`, png, 'image/png'), error => {
      assert.equal(error.storageOperation, 'PUT');
      assert.equal(error.$metadata.httpStatusCode, 403);
      return true;
    });
  } finally {
    storage.destroy(); server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true });
  }
});

test('diagnostico distingue desafio Cloudflare e permissao S3 sem revelar as chaves', () => {
  const secret = 'fixture-secret-with+/symbols';
  const error = annotateStorageError(Object.assign(new Error(`Forbidden ${secret} ${encodeURIComponent(secret)}`), {
    name: 'Unknown', $metadata: { httpStatusCode: 403 },
    $response: { headers: { server: 'cloudflare', 'content-type': 'text/html',
      'cf-ray': 'fixture-ray', 'cf-mitigated': 'challenge' } },
  }), 'HEAD');
  const message = describeStorageError(error, { S3_SECRET_KEY: secret });
  assert.ok(message.includes('operacao=HEAD'));
  assert.ok(message.includes('HTTP 403'));
  assert.ok(message.includes('cf-ray=fixture-ray'));
  assert.ok(message.includes('Cloudflare apresentou um desafio'));
  assert.ok(!message.includes(secret));
  assert.ok(!message.includes(encodeURIComponent(secret)));
  delete error.$response;
  assert.ok(describeStorageError(error).includes('permissao de leitura'));
  error.storageOperation = 'PUT';
  assert.ok(describeStorageError(error).includes('permissao de escrita'));
});

test('HEAD 403 usa GET para confirmar ausencia ou metadados, e nunca ignora GET negado', async () => {
  const requests = [];
  let stored;
  let denyGet = false;
  let missingBucket = false;
  const server = http.createServer(async (request, response) => {
    requests.push(request.method);
    if (request.method === 'HEAD') {
      response.writeHead(403, { 'content-type': 'application/xml', server: 'cloudflare' });
      response.end(); return;
    }
    if (request.method === 'GET') {
      assert.equal(request.headers.range, undefined);
      if (denyGet || missingBucket || !stored) {
        const code = denyGet ? 'AccessDenied' : missingBucket ? 'NoSuchBucket' : 'NoSuchKey';
        response.writeHead(denyGet ? 403 : 404, { 'content-type': 'application/xml' });
        response.end(`<Error><Code>${code}</Code><Message>${code}</Message></Error>`); return;
      }
      response.writeHead(200, { 'content-length': stored.body.length, 'content-type': 'image/png', 'x-amz-meta-sha256': stored.hash });
      response.end(stored.body); return;
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    stored = { body: Buffer.concat(chunks), hash: request.headers['x-amz-meta-sha256'] };
    response.writeHead(200, { ETag: '"fixture"' }); response.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const storage = new ImageStorage({ ...config, S3_ENDPOINT: `http://127.0.0.1:${server.address().port}` });
  const key = 'instituicoes/foto.JPG';
  try {
    assert.equal(await storage.putImage(key, png, 'image/png', true), true);
    assert.deepEqual(requests.splice(0), ['HEAD', 'GET', 'PUT']);
    assert.deepEqual(stored.body, png);
    assert.equal(await storage.putImage(key, png, 'image/png', true), false);
    assert.deepEqual(requests.splice(0), ['HEAD', 'GET']);
    denyGet = true;
    await assert.rejects(storage.putImage(key, png, 'image/png', true), error => {
      assert.equal(error.storageOperation, 'GET');
      assert.equal(error.$metadata.httpStatusCode, 403);
      return true;
    });
    assert.deepEqual(requests.splice(0), ['HEAD', 'GET']);
    denyGet = false; missingBucket = true;
    await assert.rejects(storage.putImage(key, png, 'image/png', true), error => {
      assert.equal(error.name, 'NoSuchBucket');
      assert.equal(error.storageOperation, 'GET');
      return true;
    });
    assert.deepEqual(requests, ['HEAD', 'GET']);
  } finally {
    storage.destroy(); server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
