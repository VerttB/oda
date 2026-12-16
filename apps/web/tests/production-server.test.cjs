const assert = require('node:assert/strict')
const { before, after, test } = require('node:test')
const { createServer } = require('node:http')
const { spawn } = require('node:child_process')
const path = require('node:path')
const { person, paginated } = require('./ai-fixtures.cjs')

const calls = []
const researcherProfile = {
  ...person,
  producoes: [
    {
      id: 'production-test',
      titulo: 'Robótica educacional em escolas públicas',
      ano: 2024,
      tipo: 'ARTIGO',
      doi: null,
      url: null,
      veiculo: 'Revista de Educação',
      issn: null,
      qualis: null,
      resumo: null,
      ordemAutoria: 1,
    },
  ],
  membrosGrupo: [
    {
      id: 'group-test',
      dgpId: null,
      nome: 'Grupo de Robótica Educacional',
      anoFormacao: 2020,
      areaPredominante: 'Computação',
      repercussao: null,
      situacao: 'CERTIFICADO',
      email: null,
      telefone: null,
      website: null,
      logradouro: null,
      numero: null,
      complemento: null,
      bairro: null,
      cidade: 'Salvador',
      uf: 'BA',
      cep: null,
      latitude: null,
      longitude: null,
      eLider: true,
      dataEntrada: null,
    },
  ],
  areasConhecimento: [
    {
      id: 'area-test',
      nome: 'Ciência da Computação',
      nomeNormalizado: 'ciencia da computacao',
      tipo: 'AREA',
      areaPaiId: null,
    },
  ],
}
const researcherMetrics = {
  pesquisador: person,
  totais: {
    grupos: 1,
    gruposComoLider: 1,
    linhasPesquisa: 1,
    areasConhecimento: 1,
    producoes: 1,
  },
  cobertura: {
    producoesComDoi: 0,
    producoesComDoiPercentual: 0,
    producoesComQualis: 0,
    producoesComQualisPercentual: 0,
  },
  producoesPorTipo: [],
  producoesPorAno: [],
  producoesPorQualis: [],
}

const api = createServer((request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname
  calls.push(pathname)
  const body = {
    '/v1/pesquisadores': paginated([person]),
    '/v1/pesquisadores/person-test': researcherProfile,
    '/v1/pesquisadores/person-test/metricas': researcherMetrics,
    '/v1/metricas/pesquisadores': {
      totalPesquisadores: 1,
      totalComOrcid: 0,
      porFormacao: [{ formacao: 'doutorado', total: 1 }],
      porTipo: [{ tipo: 'pesquisador', total: 1 }],
    },
  }[pathname]
  response.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(body ?? {}))
})

let child
let base
let internalApi

before(async () => {
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve))
  internalApi = `http://127.0.0.1:${api.address().port}`
  const reservation = createServer()
  await new Promise((resolve) => reservation.listen(0, '127.0.0.1', resolve))
  const port = reservation.address().port
  await new Promise((resolve) => reservation.close(resolve))
  base = `http://127.0.0.1:${port}`

  child = spawn(process.execPath, ['server.mjs'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      API_INTERNAL_URL: internalApi,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  await new Promise((resolve, reject) => {
    let output = ''
    const deadline = setTimeout(
      () => reject(new Error(`Servidor não iniciou: ${output}`)),
      15000,
    )
    const collect = (data) => {
      output += data.toString()
      if (output.includes('[Web] Frontend disponível')) {
        clearTimeout(deadline)
        resolve()
      }
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.once('error', (error) => {
      clearTimeout(deadline)
      reject(error)
    })
    child.once('exit', (code) => {
      clearTimeout(deadline)
      reject(new Error(`Servidor encerrou com código ${code}: ${output}`))
    })
  })
})

after(async () => {
  if (child && child.exitCode === null) {
    await new Promise((resolve) => {
      child.once('exit', resolve)
      child.kill('SIGTERM')
    })
  }
  await new Promise((resolve) => api.close(resolve))
})

test('healthcheck responde sem consultar a API', async () => {
  const response = await fetch(`${base}/healthz`)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { status: 'ok' })
  assert.deepEqual(calls, [])
})

test('servidor renderiza uma rota interna com dados da API privada', async () => {
  const response = await fetch(`${base}/pesquisadores`)
  assert.equal(response.status, 200)
  const html = await response.text()
  assert.ok(html.includes(person.nome))
  assert.ok(html.includes('Doutorado'))
  assert.ok(calls.includes('/v1/pesquisadores'))
  assert.ok(calls.includes('/v1/metricas/pesquisadores'))
  assert.equal(html.includes(internalApi), false)
})

test('servidor renderiza perfil de pesquisador com grupos, áreas e produções', async () => {
  const response = await fetch(`${base}/pesquisadores/person-test`)
  assert.equal(response.status, 200)
  const html = await response.text()
  assert.ok(html.includes(person.nome))
  assert.ok(html.includes('Robótica educacional em escolas públicas'))
  assert.ok(html.includes('Grupo de Robótica Educacional'))
  assert.ok(html.includes('Ciência da Computação'))
  assert.ok(calls.includes('/v1/pesquisadores/person-test'))
  assert.ok(calls.includes('/v1/pesquisadores/person-test/metricas'))
  assert.equal(html.includes(internalApi), false)
})

test('servidor atende CSS do build e páginas estáticas dos protótipos', async () => {
  const page = await fetch(`${base}/ia`)
  assert.equal(page.status, 200)
  const html = await page.text()
  const css = html.match(/href="(\/assets\/[^"?]+\.css)"/)
  assert.ok(css, 'A página precisa referenciar o CSS de produção.')
  const asset = await fetch(`${base}${css[1]}`)
  assert.equal(asset.status, 200)
  assert.match(asset.headers.get('content-type'), /text\/css/)
  assert.match(asset.headers.get('cache-control'), /immutable/)
  const prototype = await fetch(`${base}/modelos-oda/index.html`)
  assert.equal(prototype.status, 200)
  assert.ok((await prototype.text()).includes('Modelos ODA'))
})
