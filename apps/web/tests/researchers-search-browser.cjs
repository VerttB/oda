const assert = require('node:assert/strict')
const { before, after, test } = require('node:test')
const { createServer } = require('node:http')
const { spawn } = require('node:child_process')
const { createRequire } = require('node:module')
const path = require('node:path')
const { person, paginated } = require('./ai-fixtures.cjs')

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
const api = createServer((request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname
  const body =
    pathname === '/v1/pesquisadores'
      ? paginated(people('Pessoa inicial'), 1, 30)
      : pathname === '/v1/metricas/pesquisadores'
        ? metrics
        : null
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
