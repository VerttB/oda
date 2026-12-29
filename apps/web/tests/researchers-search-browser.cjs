const assert = require('node:assert/strict')
const { before, after, test } = require('node:test')
const { createServer } = require('node:http')
const { spawn } = require('node:child_process')
const { createRequire } = require('node:module')
const path = require('node:path')
const { person, paginated, work, group } = require('./ai-fixtures.cjs')
const areaId = '11111111-1111-4111-8111-111111111111'
const areas = paginated([
  { id: areaId, nome: 'Ciência da Computação', nomeNormalizado: 'ciencia da computacao', tipo: 'AREA', areaPaiId: null },
  { id: '22222222-2222-4222-8222-222222222222', nome: 'Ciências Exatas e da Terra', nomeNormalizado: 'ciencias exatas e da terra', tipo: 'GRANDE_AREA', areaPaiId: null },
  { id: '33333333-3333-4333-8333-333333333333', nome: 'Computação Aplicada', nomeNormalizado: 'computacao aplicada', tipo: 'SUBAREA', areaPaiId: areaId },
])
const groupMetrics = { total: 100, porUf: [], porInstituicao: [] }

const { chromium } = createRequire(
  path.resolve(__dirname, '../../scraper/package.json'),
)('playwright')

const metrics = {
  totalPesquisadores: 30,
  totalComOrcid: 0,
  porFormacao: [],
  porTipo: [],
}
const people = (name) =>
  Array.from({ length: 30 }, (_, index) => ({
    ...person,
    id: `person-${index}`,
    nome: `${name} ${index}`,
  }))
const works = (title) =>
  Array.from({ length: 30 }, (_, index) => ({
    ...work,
    id: `work-${index}`,
    titulo: `${title} ${index}`,
  }))
const profile = {
  ...person,
  producoes: Array.from({ length: 12 }, (_, index) => ({
    ...work,
    id: `work-${index + 1}`,
    titulo: `Produção do perfil ${index + 1}`,
    ano: 2025 - index,
    ordemAutoria: null,
  })),
}
const api = createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://localhost')
  const body = {
    '/v1/pesquisadores': paginated(people('Pessoa inicial'), 1, 30),
    '/v1/pesquisadores/person-test': profile,
    '/v1/metricas/pesquisadores': metrics,
    '/v1/producoes': paginated(works('Produção inicial'), 1, 30),
    '/v1/grupos-pesquisa': paginated([group('group-other', 'Outro grupo')], 1, 100),
    '/v1/area-conhecimento': paginated(areas.data.filter(area => area.tipo === searchParams.get('tipo'))),
    '/v1/metricas/grupos-pesquisa': groupMetrics,
  }[pathname]
  response.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(body))
})

let child
let browser
let base

before(async () => {
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve))
  const reservation = createServer()
  await new Promise((resolve) => reservation.listen(0, '127.0.0.1', resolve))
  const port = reservation.address().port
  await new Promise((resolve) => reservation.close(resolve))
  base = `http://127.0.0.1:${port}`
  child = spawn(process.execPath, ['server.mjs'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      API_INTERNAL_URL: `http://127.0.0.1:${api.address().port}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error('Frontend não iniciou')),
      15000,
    )
    child.stdout.on('data', (data) => {
      if (data.toString().includes('[Web] Frontend disponível')) {
        clearTimeout(timeout)
        resolve()
      }
    })
    child.once('error', reject)
    child.once('exit', (code) =>
      reject(new Error(`Frontend encerrou: ${code}`)),
    )
  })
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.BROWSER_EXECUTABLE || undefined,
  })
})

after(async () => {
  await browser?.close()
  if (child && child.exitCode === null) {
    await new Promise((resolve) => {
      child.once('exit', resolve)
      child.kill('SIGTERM')
    })
  }
  await new Promise((resolve) => api.close(resolve))
})

test('pesquisa preserva a página e a rolagem durante a atualização dos resultados', async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 700 },
  })
  t.after(() => context.close())
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (
      url.pathname.endsWith('/v1/pesquisadores') &&
      route.request().resourceType() === 'fetch'
    ) {
      await new Promise((resolve) => setTimeout(resolve, 1400))
      const name = url.searchParams.get('nome') || 'Pessoa inicial'
      return route.fulfill({ json: paginated(people(name), 1, 30) })
    }
    if (url.pathname.endsWith('/v1/metricas/pesquisadores')) {
      return route.fulfill({ json: metrics })
    }
    if (url.origin !== base) return route.abort()
    return route.continue()
  })
  const page = await context.newPage()
  await page.goto(`${base}/pesquisadores`)
  const input = page.getByPlaceholder('Buscar por nome')
  await input.waitFor()
  await page.evaluate(() => window.scrollTo(0, 500))
  await input.fill('Carlos')
  const before = await page.evaluate(() => window.scrollY)
  assert.ok(before > 0)
  await page
    .getByRole('status')
    .getByText(/Atualizando resultados/)
    .waitFor()
  assert.equal(await input.inputValue(), 'Carlos')
  assert.equal(
    await input.evaluate((element) => document.activeElement === element),
    true,
  )
  assert.ok(await page.getByText('Pessoa inicial 0').isVisible())
  assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - before) < 80)
  await input.fill('Carlos Silva')
  await page.getByText('Carlos Silva 0').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('q'), 'Carlos Silva')
  assert.equal(await input.inputValue(), 'Carlos Silva')
  assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - before) < 80)
})

test('perfil mostra a segunda página de produções e permite voltar', async (t) => {
  const page = await browser.newPage()
  t.after(() => page.close())
  await page.goto(`${base}/pesquisadores/person-test`)
  const next = page.getByRole('button', { name: 'Próxima página' })
  const previous = page.getByRole('button', { name: 'Página anterior' })
  await page.getByRole('link', { name: 'Produção do perfil 1', exact: true }).waitFor()
  assert.ok(await previous.isDisabled())
  await next.click()
  await page.getByRole('link', { name: 'Produção do perfil 12', exact: true }).waitFor()
  assert.ok(await next.isDisabled())
  await previous.click()
  await page.getByRole('link', { name: 'Produção do perfil 1', exact: true }).waitFor()
})

test('busca de produções mantém foco, rolagem e resultados enquanto atualiza', async (t) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 700 } })
  t.after(() => context.close())
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/v1/producoes') && route.request().resourceType() === 'fetch') {
      await new Promise((resolve) => setTimeout(resolve, 1400))
      return route.fulfill({ json: paginated(works(url.searchParams.get('titulo') || 'Produção inicial'), 1, 30) })
    }
    if (url.origin !== base) return route.abort()
    return route.continue()
  })
  const page = await context.newPage()
  await page.goto(`${base}/producoes`)
  const input = page.getByPlaceholder('Buscar por título')
  await input.waitFor()
  await page.evaluate(() => window.scrollTo(0, 500))
  const before = await page.evaluate(() => window.scrollY)
  assert.ok(before > 0)
  await input.fill('Robótica')
  await page.getByRole('status').getByText(/Atualizando resultados/).waitFor()
  assert.ok(await page.getByText('Produção inicial 0', { exact: true }).isVisible())
  assert.equal(await input.evaluate(element => document.activeElement === element), true)
  assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - before) < 80)
  await page.getByText('Robótica 0', { exact: true }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('q'), 'Robótica')
  assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - before) < 80)
})

test('aplicar período usa limites no pedido e reinicia a paginação', async (t) => {
  const page = await browser.newPage()
  t.after(() => page.close())
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/v1/producoes')) {
      const filtered = url.searchParams.get('anoInicio') === '2020' &&
        url.searchParams.get('anoFim') === '2024' && url.searchParams.get('page') === '1'
      return route.fulfill({ json: paginated(filtered ? [work] : []) })
    }
    if (url.origin !== base) return route.abort()
    return route.continue()
  })
  await page.goto(`${base}/producoes?page=2`)
  await page.getByRole('spinbutton', { name: 'Ano inicial' }).fill('2020')
  await page.getByRole('spinbutton', { name: 'Ano final' }).fill('2024')
  await page.getByRole('button', { name: 'Aplicar período' }).click()
  await page.getByText(work.titulo, { exact: true }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('anoInicio'), '2020')
  assert.equal(new URL(page.url()).searchParams.get('anoFim'), '2024')
})

test('área usa o identificador da API e pagina os grupos filtrados', async (t) => {
  const context = await browser.newContext()
  t.after(() => context.close())
  const requests = []
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/v1/grupos-pesquisa')) {
      requests.push(url.searchParams.toString())
      const page = Number(url.searchParams.get('page') || 1)
      const filtered = url.searchParams.get('areaConhecimentoId') === areaId
      const data = filtered
        ? [group(`group-${page}`, `Computação página ${page}`)]
        : [group('group-other', 'Outro grupo')]
      return route.fulfill({ json: paginated(data, page, filtered ? 11 : 100) })
    }
    if (url.pathname.endsWith('/v1/metricas/grupos-pesquisa')) {
      return route.fulfill({ json: groupMetrics })
    }
    if (url.pathname.endsWith('/v1/area-conhecimento')) {
      return route.fulfill({ json: paginated(areas.data.filter(area => area.tipo === url.searchParams.get('tipo'))) })
    }
    if (url.origin !== base) return route.abort()
    return route.continue()
  })
  const page = await context.newPage()
  await page.goto(`${base}/grupos`)
  await page.getByRole('button', { name: 'Mais filtros' }).click()
  const area = page.getByRole('combobox', { name: 'Área de conhecimento' })
  await area.fill('computacao')
  await page.getByRole('option', { name: 'Ciência da Computação' }).waitFor()
  assert.equal(await page.getByRole('option', { name: 'Computação Aplicada' }).count(), 0)
  await area.press('Enter')
  await page.getByText('Computação página 1').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('areaConhecimentoId'), areaId)
  assert.ok(requests.some(query => new URLSearchParams(query).get('areaConhecimentoId') === areaId))
  assert.ok(requests.some(query => new URLSearchParams(query).get('incluirSubareas') === 'true'))
  await page.getByRole('button', { name: 'Aplicar filtros' }).click()
  await page.getByRole('button', { name: 'Próxima página' }).click()
  await page.getByText('Computação página 2').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '2')
  await page.getByRole('button', { name: 'Mais filtros' }).click()
  await page.getByRole('button', { name: 'Limpar área' }).click()
  await page.getByText('Outro grupo').waitFor()
  await page.getByRole('combobox', { name: 'Área de conhecimento' }).fill('exatas')
  await page.getByRole('option', { name: 'Ciências Exatas e da Terra' }).click()
  await page.waitForURL((url) => url.searchParams.get('areaConhecimentoId') === '22222222-2222-4222-8222-222222222222')
})

test('página inicial carrega se uma métrica falhar e busca destaques ao rolar', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 700 } })
  t.after(() => page.close())
  const requests = []
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url.pathname)
    if (url.pathname.endsWith('/v1/metricas/pesquisadores'))
      return route.fulfill({ json: metrics })
    if (url.pathname.endsWith('/v1/metricas/grupos-pesquisa'))
      return route.fulfill({ status: 503, body: 'indisponível' })
    if (url.pathname.endsWith('/v1/metricas/producoes'))
      return route.fulfill({
        json: {
          total: 42,
          cobertura: { doiPercentual: 50, resumoPercentual: 25 },
        },
      })
    if (url.pathname.endsWith('/v1/metricas/instituicoes'))
      return route.fulfill({ json: { total: 7 } })
    if (url.pathname.endsWith('/v1/producoes'))
      return route.fulfill({ json: paginated([work]) })
    if (url.pathname.endsWith('/v1/grupos-pesquisa'))
      return route.fulfill({
        json: paginated([group('group-test', 'Grupo de teste')]),
      })
    if (url.origin !== base) return route.abort()
    return route.continue()
  })
  await page.goto(base)
  await page
    .getByRole('heading', { name: /Acesso integrado ao Lattes e DGP/ })
    .waitFor()
  await page
    .locator('#metric-curricula')
    .getByText('30', { exact: true })
    .waitFor()
  await page
    .locator('#metric-groups')
    .getByRole('button', { name: /Indisponível/ })
    .waitFor()
  assert.equal(
    requests.some((path) => path.endsWith('/v1/metricas')),
    false,
  )
  assert.equal(
    requests.some((path) => path.endsWith('/v1/area-conhecimento')),
    false,
  )
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.getByText('Grupo de teste', { exact: true }).waitFor()
  await page.getByText(work.titulo, { exact: true }).waitFor()
  assert.equal(
    requests.filter((path) => path.endsWith('/v1/metricas/producoes')).length,
    1,
  )
})
