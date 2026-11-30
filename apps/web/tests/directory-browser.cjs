const assert = require('node:assert/strict')
const { test, before, after } = require('node:test')
const { createRequire } = require('node:module')
const { createServer } = require('node:http')
const path = require('node:path')
const fs = require('node:fs/promises')
const { chromium } = createRequire(
  path.resolve(__dirname, '../../scraper/package.json'),
)('playwright')
const { person, paginated } = require('./ai-fixtures.cjs')

const base = process.env.WEB_TEST_URL || 'http://127.0.0.1:4000'
const audit = path.resolve(__dirname, '../../../audit/web-directory')
const image =
  '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="#0f172a"/></svg>'
const metrics = {
  totalPesquisadores: 128585,
  totalComOrcid: 2345,
  porFormacao: [
    { formacao: 'graduacao', total: 52865 },
    { formacao: 'especializacao', total: 7385 },
    { formacao: 'mestrado', total: 31599 },
    { formacao: 'doutorado', total: 24606 },
    { formacao: 'outro', total: 1575 },
    { formacao: 'NAO_INFORMADA', total: 10555 },
  ],
  porTipo: [
    { tipo: 'tecnico', total: 1470 },
    { tipo: 'estudante', total: 70095 },
    { tipo: 'pesquisador', total: 52969 },
    { tipo: 'colaborador_estrangeiro', total: 4051 },
  ],
}
const researchers = [
  {
    ...person,
    id: 'relative',
    nome: 'Ana Exemplo',
    imageUrl: 'static/1111111111111111.jpg',
  },
  {
    ...person,
    id: 'legacy',
    nome: 'Bruno Exemplo',
    imageUrl: '/static/2222222222222222.webp?versao=1',
  },
  {
    ...person,
    id: 'missing',
    nome: 'Carla Exemplo',
    imageUrl: '/static/3333333333333333.webp',
    tipo: null,
    formacaoAcademica: null,
  },
  { ...person, id: 'absent', nome: 'Daniel Exemplo', imageUrl: null },
]
let browser
// O Vite de teste deve usar VITE_PUBLIC_BASE_URL=http://127.0.0.1:4101.
// As mesmas respostas atendem a renderização SSR e a navegação no navegador.
const apiResponses = {
  '/v1/metricas/pesquisadores': metrics,
  '/v1/pesquisadores': paginated(researchers),
  '/v1/metricas': {
    pesquisadores: metrics,
    gruposDePesquisa: { total: 6138 },
    producoes: {
      total: 548689,
      cobertura: { doiPercentual: 50, resumoPercentual: 40, urlPercentual: 60 },
    },
    instituicoes: { total: 42 },
  },
  '/v1/grupos-pesquisa': paginated([]),
  '/v1/producoes': paginated([]),
}
const apiServer = createServer((request, response) => {
  const pathname = new URL(request.url, 'http://127.0.0.1:4101').pathname
  const body = apiResponses[pathname]
  response.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(body ?? { message: 'Fixture não encontrada' }))
})

before(async () => {
  await new Promise((resolve, reject) => {
    apiServer.once('error', reject)
    apiServer.listen(4101, '127.0.0.1', resolve)
  })
  browser = await chromium.launch({ headless: true })
  await fs.mkdir(audit, { recursive: true })
})
after(async () => {
  await browser?.close()
  if (apiServer.listening) {
    await new Promise((resolve) => apiServer.close(resolve))
  }
})

async function setup(t) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    colorScheme: 'light',
  })
  const errors = []
  const json = (route, body) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(body),
    })
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (![new URL(base).origin, 'http://127.0.0.1:4101'].includes(url.origin)) {
      return route.abort()
    }
    const assetPath = url.pathname.replace(/^\/api\//, '/')
    if (assetPath.startsWith('/static/')) {
      if (
        [
          '/static/1111111111111111.jpg',
          '/static/2222222222222222.jpg',
        ].includes(assetPath)
      ) {
        return route.fulfill({ contentType: 'image/svg+xml', body: image })
      }
      return route.fulfill({ status: 404, body: '' })
    }
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const body = apiResponses[url.pathname.slice('/api'.length)]
    if (!body)
      throw new Error(`Requisição inesperada no teste: ${url.pathname}`)
    return json(route, body)
  })
  const page = await context.newPage()
  t.after(async () => {
    await page.screenshot({
      path: path.join(
        audit,
        `estado-${t.name.startsWith('métricas') ? 'pesquisadores' : 'inicio'}.png`,
      ),
      fullPage: true,
    })
    await context.close()
  })
  page.on('pageerror', (error) => errors.push(error.message))
  // Começa em uma página que não consulta dados ao ser aberta.
  await page.goto(`${base}/ia`)
  await page.locator('main[data-ai-ready="true"]').waitFor()
  return { page, errors }
}

test('métricas reconhecem enums SQL em minúsculas e fotos tratam caminhos, legado e ausência', async (t) => {
  const { page, errors } = await setup(t)
  await page
    .locator('#top-navbar')
    .getByRole('link', { name: 'Pesquisadores', exact: true })
    .click()
  await page
    .getByRole('heading', { name: 'Ana Exemplo', exact: true })
    .waitFor()
  for (const label of [
    'Graduação: 52.865',
    'Especialização: 7.385',
    'Mestrado: 31.599',
    'Doutorado: 24.606',
    'Outro: 1.575',
    'Não informada: 10.555',
    'Técnico: 1.470',
    'Estudante: 70.095',
    'Pesquisador: 52.969',
    'Colaborador estrangeiro: 4.051',
  ]) {
    assert.equal(
      await page.getByText(label, { exact: true }).isVisible(),
      true,
      label,
    )
  }
  for (const name of ['Ana Exemplo', 'Bruno Exemplo']) {
    await page.getByRole('img', { name, exact: true }).waitFor()
    await page.waitForFunction(
      (name) =>
        Array.from(document.images).some(
          (img) => img.alt === name && img.complete && img.naturalWidth > 0,
        ),
      name,
      { timeout: 5000 },
    )
  }
  const legacyImage = page.getByRole('img', {
    name: 'Bruno Exemplo',
    exact: true,
  })
  const legacyUrl = new URL(await legacyImage.getAttribute('src'), base)
  assert.equal(
    legacyUrl.pathname.replace(/^\/api\//, '/'),
    '/static/2222222222222222.jpg',
  )
  assert.equal(legacyUrl.search, '?versao=1')
  for (const name of ['Carla Exemplo', 'Daniel Exemplo']) {
    await page
      .getByRole('img', { name: `Iniciais de ${name}`, exact: true })
      .waitFor()
  }
  assert.equal(
    await page.getByText('Instituição não informada', { exact: true }).count(),
    0,
  )
  assert.equal(
    await page.getByText('Tipo não informado', { exact: true }).isVisible(),
    true,
  )
  assert.equal(
    await page
      .locator('img')
      .evaluateAll((images) =>
        images.some((image) => image.complete && image.naturalWidth === 0),
      ),
    false,
  )
  await page.screenshot({
    path: path.join(audit, 'pesquisadores-desktop.png'),
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  )
  await page.screenshot({
    path: path.join(audit, 'pesquisadores-mobile.png'),
    fullPage: true,
  })
  assert.deepEqual(errors, [])
})

test('totais da página inicial ficam visíveis no desktop e no celular', async (t) => {
  const { page, errors } = await setup(t)
  await page
    .locator('#top-navbar')
    .getByRole('link', { name: 'Descobrir', exact: true })
    .click()
  for (const [id, value] of [
    ['metric-curricula', '128.585'],
    ['metric-groups', '6.138'],
    ['metric-publications', '548.689'],
  ]) {
    const total = page.locator(`#${id} .hero-metric-value`)
    await total.waitFor()
    assert.equal(await total.innerText(), value)
  }
  await page.screenshot({
    path: path.join(audit, 'inicio-desktop.png'),
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  for (const id of [
    'metric-curricula',
    'metric-groups',
    'metric-publications',
  ]) {
    assert.equal(
      await page.locator(`#${id} .hero-metric-value`).isVisible(),
      true,
    )
  }
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  )
  await page.screenshot({
    path: path.join(audit, 'inicio-mobile.png'),
    fullPage: true,
  })
  assert.deepEqual(errors, [])
})
