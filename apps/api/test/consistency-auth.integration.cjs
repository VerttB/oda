// HTTP, JWT e guards reais; nenhum banco, Redis ou provedor externo é acessado.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
require('ts-node').register({
  project: path.join(__dirname, '../tsconfig.json'),
  transpileOnly: true,
});
require('tsconfig-paths').register({
  baseUrl: path.join(__dirname, '..'),
  paths: { '@/*': ['src/*'] },
});
const { Test } = require('@nestjs/testing');
const { ConfigService } = require('@nestjs/config');
const { JwtService } = require('@nestjs/jwt');
const { Reflector } = require('@nestjs/core');
const { ZodSerializerInterceptor, ZodValidationPipe } = require('nestjs-zod');
const request = require('supertest');
const source = (file) => require(path.join(__dirname, '../src', file));
const { configureApiVersioning } = source('common/api-versioning');
const { createApiDocument } = source('common/openapi');
const { JwtAuthGuard } = source('common/auth/jwt-auth.guard');
const { JwtStrategy } = source('resources/auth/jwt.strategy');
const { SimccConsistencyAuthGuard } = source(
  'common/auth/simcc-consistency-auth.guard',
);
const { ConsistencyController } = source(
  'resources/observabilidade/consistency.controller',
);
const { PipelineController } = source(
  'resources/observabilidade/pipeline.controller',
);
const { PipelineService } = source(
  'resources/observabilidade/pipeline.service',
);
const { LogsExportService } = source(
  'resources/observabilidade/logs-export.service',
);
const { PrismaService } = source('prisma/prisma.service');
const { FilasController } = source('resources/filas/filas.controller');
const { FilasService } = source('resources/filas/filas.service');
const { DGP_QUEUE } = source('resources/filas/filas.constants');

const key = `test-SIMCC-${randomBytes(32).toString('hex')}`;
const jwtSecret = randomBytes(32).toString('hex');
const jwt = new JwtService({ secret: jwtSecret });
const route = '/v1/admin/consistencia-dados';
const report = {
  id: 'a3181c46-35a8-47fb-acbd-02c9ff64de8c',
  pipelineLogId: null,
  estado: 'CONCLUIDO',
  escopo: 'simcc',
  iniciadoEm: '2026-11-22T00:00:00Z',
  finalizadoEm: '2026-11-22T01:00:00Z',
  resultado: null,
  erro: null,
};
let app, configuredKey, rows, reads;
const config = {
  get(name, fallback) {
    if (name === 'JWT_SECRET') return jwtSecret;
    if (name === 'SIMCC_CONSISTENCY_API_KEY') return configuredKey;
    return fallback;
  },
};

before(async () => {
  const module = await Test.createTestingModule({
    controllers: [ConsistencyController, PipelineController, FilasController],
    providers: [
      JwtStrategy,
      SimccConsistencyAuthGuard,
      { provide: ConfigService, useValue: config },
      {
        provide: PrismaService,
        useValue: {
          async $queryRaw() {
            reads++;
            return rows;
          },
          async $transaction(queries) {
            return Promise.all(queries);
          },
        },
      },
      { provide: PipelineService, useValue: {} },
      { provide: LogsExportService, useValue: {} },
      {
        provide: FilasService,
        useValue: {
          findActiveWorkers: async () => ({ total: 0, workers: [] }),
        },
      },
      { provide: DGP_QUEUE, useValue: { getWorkers: async () => [] } },
    ],
  }).compile();
  app = module.createNestApplication({ logger: false });
  configureApiVersioning(app);
  app.useGlobalGuards(new JwtAuthGuard(app.get(Reflector)));
  app.useGlobalPipes(new ZodValidationPipe());
  app.useGlobalInterceptors(new ZodSerializerInterceptor(app.get(Reflector)));
  await app.init();
});
beforeEach(() => {
  configuredKey = key;
  rows = [report];
  reads = 0;
});
after(async () => {
  if (app) await app.close();
});

test('chave válida permite ler o último relatório com o contrato existente', async () => {
  await request(app.getHttpServer())
    .get(`${route}/ultima`)
    .set('X-SIMCC-Key', key)
    .expect(200, report);
  assert.equal(reads, 1);
});

test('sem chave, com chave incorreta ou cabeçalho duplicado retorna 401 sem ler dados', async () => {
  const http = request(app.getHttpServer());
  await http.get(`${route}/ultima`).expect(401);
  for (const value of ['incorreta', key.toLowerCase(), [key, key]]) {
    await http.get(`${route}/ultima`).set('X-SIMCC-Key', value).expect(401);
  }
  assert.equal(reads, 0);
});

test('chave em query string ou Bearer não substitui o header específico', async () => {
  const http = request(app.getHttpServer());
  await http
    .get(`${route}/ultima`)
    .query({ token: key, api_key: key })
    .expect(401);
  await http.get(`${route}/ultima`).auth(key, { type: 'bearer' }).expect(401);
  assert.equal(reads, 0);
});

test('configuração ausente, vazia ou só espaços mantém a consulta protegida', async () => {
  for (const value of [undefined, '', '   ']) {
    configuredKey = value;
    await request(app.getHttpServer())
      .get(`${route}/ultima`)
      .set('X-SIMCC-Key', key)
      .expect(401);
  }
  assert.equal(reads, 0);
});

test('JWT administrativo continua válido mesmo sem chave configurada ou com header incorreto', async () => {
  configuredKey = undefined;
  const token = jwt.sign({ sub: 'admin-test', role: 'ADMIN' });
  await request(app.getHttpServer())
    .get(`${route}/ultima`)
    .auth(token, { type: 'bearer' })
    .expect(200, report);
  configuredKey = key;
  await request(app.getHttpServer())
    .get(`${route}/ultima`)
    .set('X-SIMCC-Key', 'incorreta')
    .auth(token, { type: 'bearer' })
    .expect(200, report);
});

test('JWT expirado ou sem permissão administrativa não libera a consulta', async () => {
  for (const token of [
    jwt.sign({ sub: 'admin', role: 'ADMIN' }, { expiresIn: -1 }),
    jwt.sign({ sub: 'user', role: 'USER' }),
  ]) {
    await request(app.getHttpServer())
      .get(`${route}/ultima`)
      .auth(token, { type: 'bearer' })
      .expect(401);
  }
  assert.equal(reads, 0);
});

test('chave não libera histórico, relatório individual, logs ou filas', async () => {
  for (const endpoint of [
    `${route}/historico`,
    `${route}/relatorios/${report.id}`,
    '/v1/admin/logs/metricas',
    '/v1/admin/filas/workers',
  ]) {
    await request(app.getHttpServer())
      .get(endpoint)
      .set('X-SIMCC-Key', key)
      .expect(401);
  }
  assert.equal(reads, 0);
  const token = jwt.sign({ sub: 'admin', role: 'ADMIN' });
  await request(app.getHttpServer())
    .get(`${route}/relatorios/${report.id}`)
    .auth(token, { type: 'bearer' })
    .expect(200, report);
});

test('troca da chave revoga a anterior e não transforma ausência de relatório em sucesso', async () => {
  configuredKey = `${key}-nova`;
  await request(app.getHttpServer())
    .get(`${route}/ultima`)
    .set('X-SIMCC-Key', key)
    .expect(401);
  rows = [];
  await request(app.getHttpServer())
    .get(`${route}/ultima`)
    .set('X-SIMCC-Key', configuredKey)
    .expect(404);
  assert.equal(reads, 1);
});

test('OpenAPI documenta JWT OU chave apenas na consulta autorizada', () => {
  const document = createApiDocument(app);
  assert.deepEqual(document.paths[`${route}/ultima`].get.security, [
    { bearer: [] },
    { 'simcc-consistency-key': [] },
  ]);
  assert.equal(
    document.components.securitySchemes['simcc-consistency-key'].name,
    'X-SIMCC-Key',
  );
  assert.equal(
    document.components.securitySchemes['simcc-consistency-key'].in,
    'header',
  );
  for (const endpoint of [
    `${route}/historico`,
    `${route}/relatorios/{id}`,
    '/v1/admin/logs/metricas',
    '/v1/admin/filas/workers',
  ]) {
    assert.deepEqual(document.paths[endpoint].get.security, [{ bearer: [] }]);
  }
  assert.ok(!JSON.stringify(document).includes(key));
  assert.equal(
    createApiDocument(app, true).paths[`${route}/ultima`],
    undefined,
  );
});
