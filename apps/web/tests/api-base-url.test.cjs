const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');
// Executa a função real sem carregar import.meta.env ou precisar de um navegador.
const source = readFileSync(path.join(__dirname, '../src/api/base-url.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
const apiModule = { exports: {} };
runInNewContext(compiled.outputText, { exports: apiModule.exports });
const { getApiUrls, getApiAssetUrl } = apiModule.exports;

test('acrescenta /v1 uma vez, com ou sem versão e barra final na configuração', () => {
  for (const base of ['https://oda.example', 'https://oda.example/', 'https://oda.example/v1', ' https://oda.example/v1/ ']) {
    const urls = getApiUrls(base);
    assert.equal(urls.apiUrl, 'https://oda.example/v1');
    assert.equal(urls.rootUrl, 'https://oda.example');
  }
});

test('preserva a URL assinada do Garage sem trocar host, caminho ou parametros', () => {
  const signed = 'https://s3.example/imagens/pesquisadores/1234567890123456?X-Amz-Expires=3600&X-Amz-Signature=fixture';
  assert.equal(getApiAssetUrl(signed, 'https://api.example/oda'), signed);
});

test('preserva o prefixo do proxy reverso e separa o endereço das imagens', () => {
  const urls = getApiUrls('https://oda.example/backend/v1/');
  assert.equal(urls.apiUrl + '/grupos-pesquisa', 'https://oda.example/backend/v1/grupos-pesquisa');
  assert.equal(urls.rootUrl + '/static/foto.jpg', 'https://oda.example/backend/static/foto.jpg');
});

test('proxy local usa /api/v1 nas consultas e /api/static nas imagens', () => {
  const urls = getApiUrls('/api');
  assert.equal(urls.apiUrl + '/auth/login', '/api/v1/auth/login');
  assert.equal(urls.rootUrl + '/static/foto.jpg', '/api/static/foto.jpg');
});

test('configuração vazia continua produzindo erro claro', () => {
  assert.throws(() => getApiUrls('  '), /VITE_PUBLIC_BASE_URL/);
});

test('imagens relativas usam a raiz dos arquivos estáticos, preservando o prefixo do proxy', () => {
  for (const asset of ['/static/foto.jpg', 'static/foto.jpg', ' static/foto.jpg ']) {
    assert.equal(getApiAssetUrl(asset, '/api'), '/api/static/foto.jpg');
    assert.equal(getApiAssetUrl(asset, 'https://oda.example/oda/'), 'https://oda.example/oda/static/foto.jpg');
  }
});

test('imagens externas preservam a URL e ausência de foto permite usar iniciais', () => {
  assert.equal(getApiAssetUrl('https://images.example/foto.jpg', '/api'), 'https://images.example/foto.jpg');
  assert.equal(getApiAssetUrl('//images.example/foto.jpg', '/api'), '//images.example/foto.jpg');
  for (const asset of [null, undefined, '', '   ']) {
    assert.equal(getApiAssetUrl(asset, '/api'), undefined);
  }
});

function loadApiConfig(viteEnv, internalUrl) {
  const configSource = readFileSync(path.join(__dirname, '../src/api/config.ts'), 'utf8')
    .replaceAll('import.meta.env', 'viteEnv');
  const compiledConfig = ts.transpileModule(configSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const configModule = { exports: {} };
  runInNewContext(compiledConfig.outputText, {
    exports: configModule.exports,
    viteEnv,
    process: { env: { API_INTERNAL_URL: internalUrl } },
    require: (name) => {
      assert.equal(name, './base-url');
      return apiModule.exports;
    },
  });
  return configModule.exports;
}

test('SSR usa a API interna e mantém imagens e endereço público fora da rede Docker', () => {
  const config = loadApiConfig({ SSR: true, DEV: false, VITE_PUBLIC_BASE_URL: 'https://oda.example/oda/v1' }, 'http://api:3000');
  assert.equal(config.API_BASE_URL, 'http://api:3000/v1');
  assert.equal(config.PUBLIC_API_BASE_URL, 'https://oda.example/oda/v1');
  assert.equal(config.API_ASSET_BASE_URL, 'https://oda.example/oda');
});

test('navegador em produção consulta o endereço público da API', () => {
  const config = loadApiConfig({ SSR: false, DEV: false, VITE_PUBLIC_BASE_URL: 'https://oda.example/oda' }, 'http://api:3000');
  assert.equal(config.API_BASE_URL, 'https://oda.example/oda/v1');
  assert.equal(config.API_ASSET_BASE_URL, 'https://oda.example/oda');
});

test('desenvolvimento mantém o proxy local e SSR pode usar a URL pública', () => {
  const env = { DEV: true, VITE_PUBLIC_BASE_URL: 'http://localhost:3000' };
  const client = loadApiConfig({ ...env, SSR: false }, 'http://api:3000');
  assert.equal(client.API_BASE_URL, '/api/v1');
  assert.equal(client.API_ASSET_BASE_URL, '/api');
  const server = loadApiConfig({ ...env, SSR: true });
  assert.equal(server.API_BASE_URL, 'http://localhost:3000/v1');
});
