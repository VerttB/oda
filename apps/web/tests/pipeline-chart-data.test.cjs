const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const { runInNewContext } = require('node:vm')
const ts = require('typescript')

const source = readFileSync(
  path.join(
    __dirname,
    '../src/routes/admin/-components/pipeline-chart-data.ts',
  ),
  'utf8',
)
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})
const moduleObject = { exports: {} }
runInNewContext(compiled.outputText, { exports: moduleObject.exports })
const { summarizePipelineRows, percentage } = moduleObject.exports

test('combina contagens por dia e calcula percentual ponderado', () => {
  const rows = [
    { dia: '2026-12-10', processamento: 'SCRAPER_DGP', sucessos: 9, falhas: 1 },
    {
      dia: '2026-12-10',
      processamento: 'SCRAPER_LATTES',
      sucessos: 1,
      falhas: 9,
    },
    {
      dia: '2026-12-11',
      processamento: 'SCRAPER_DGP',
      sucessos: 80,
      falhas: 0,
    },
  ]
  const days = summarizePipelineRows(rows, (row) => row.dia)
  assert.equal(days.length, 2)
  assert.equal(days[0].processados, 20)
  assert.equal(days[0].sucessos, 10)
  assert.equal(days[0].falhas, 10)
  const processes = summarizePipelineRows(rows, (row) => row.processamento)
  assert.equal(processes[0].processados, 90)
  assert.equal(
    percentage(processes[0].falhas, processes[0].processados),
    100 / 90,
  )
  assert.equal(percentage(0, 0), null)
  assert.equal(summarizePipelineRows([], (row) => row.dia).length, 0)
})
