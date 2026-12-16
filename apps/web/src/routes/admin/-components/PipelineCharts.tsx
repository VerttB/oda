import type { Metrics } from '#/api/observabilidade'
import { percentage, summarizePipelineRows } from './pipeline-chart-data'

const labels: Record<Metrics['serie'][number]['processamento'], string> = {
  SCRAPER_DGP: 'Coleta de grupos (DGP)',
  SCRAPER_LATTES: 'Coleta de currículos (Lattes)',
  DESCOBERTA: 'Descoberta de grupos',
  ETL_GRUPOS: 'ETL de grupos',
  ETL_PESQUISADORES: 'ETL de pesquisadores',
}

const number = (value: number) => value.toLocaleString('pt-BR')
const percent = (value: number | null) =>
  value === null ? 'Sem dados' : `${value.toFixed(1).replace('.', ',')}%`

export function PipelineCharts({ metrics }: { metrics: Metrics }) {
  const days = summarizePipelineRows(metrics.serie, (row) => row.dia).sort(
    (a, b) => a.key.localeCompare(b.key),
  )
  const processes = summarizePipelineRows(
    metrics.serie,
    (row) => row.processamento,
  ).sort((a, b) => b.processados - a.processados)
  const maxVolume = Math.max(1, ...days.map((day) => day.processados))

  if (days.length === 0 || metrics.resumo.processados === 0) {
    return (
      <section className="rounded-lg border bg-white p-5">
        <h2 className="font-semibold">Resultados das coletas e cargas</h2>
        <p className="mt-2 text-sm text-slate-600">
          Nenhum item finalizado nos filtros e no período selecionados.
        </p>
      </section>
    )
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <section className="min-w-0 rounded-lg border bg-white p-5">
        <h2 className="text-lg font-semibold">Itens finalizados por dia</h2>
        <p className="mt-1 text-sm text-slate-600">
          Volume por dia, somando os processamentos e escopos selecionados. Dias
          sem registros não aparecem.
        </p>
        <Legend />
        <div className="mt-4 max-h-80 space-y-3 overflow-auto">
          {days.map((day) => (
            <div key={day.key} className="text-sm">
              <div className="mb-1 flex justify-between gap-2">
                <span>{formatDate(day.key)}</span>
                <span>{number(day.processados)} itens</span>
              </div>
              <ResultBar
                sucessos={day.sucessos}
                falhas={day.falhas}
                total={day.processados}
                width={(day.processados / maxVolume) * 100}
              />
              <p className="mt-1 text-xs text-slate-600">
                {number(day.sucessos)} sucesso(s) · {number(day.falhas)} erro(s)
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="min-w-0 rounded-lg border bg-white p-5">
        <h2 className="text-lg font-semibold">
          Sucesso e erro por processamento
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Percentuais calculados sobre os itens com resultado definitivo.
        </p>
        <Legend />
        <div className="mt-4 space-y-5">
          {processes.map((process) => (
            <div key={process.key} className="text-sm">
              <div className="mb-1 flex flex-wrap justify-between gap-1">
                <strong>{labels[process.key]}</strong>
                <span>{number(process.processados)} itens</span>
              </div>
              <ResultBar
                sucessos={process.sucessos}
                falhas={process.falhas}
                total={process.processados}
              />
              <p className="mt-1 text-xs text-slate-600">
                Sucesso:{' '}
                {percent(percentage(process.sucessos, process.processados))} (
                {number(process.sucessos)}) · Erro:{' '}
                {percent(percentage(process.falhas, process.processados))} (
                {number(process.falhas)})
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function ResultBar({
  sucessos,
  falhas,
  total,
  width = 100,
}: {
  sucessos: number
  falhas: number
  total: number
  width?: number
}) {
  return (
    <div
      role="img"
      aria-label={`${number(sucessos)} sucessos e ${number(falhas)} erros`}
      className="flex h-3 overflow-hidden rounded bg-slate-100"
      style={{ width: `${width}%` }}
    >
      <div
        className="bg-emerald-600"
        style={{ width: `${percentage(sucessos, total) ?? 0}%` }}
      />
      <div
        className="bg-red-500"
        style={{ width: `${percentage(falhas, total) ?? 0}%` }}
      />
    </div>
  )
}

function Legend() {
  return (
    <div className="mt-3 flex gap-4 text-xs text-slate-600">
      <span>
        <span className="mr-1 inline-block size-2 rounded-full bg-emerald-600" />
        Sucesso
      </span>
      <span>
        <span className="mr-1 inline-block size-2 rounded-full bg-red-500" />
        Erro
      </span>
    </div>
  )
}

function formatDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value
}
