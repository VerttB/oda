import { useQuery } from '@tanstack/react-query'
import { metricsQuery } from '#/api/metricas'

type MetricCardProps = {
  value: number | undefined
  isError: boolean
  onRetry: () => void
  label: string
  id: string
}

const numberFormatter = new Intl.NumberFormat('pt-BR')

function MetricCard({ value, label, id, isError, onRetry }: MetricCardProps) {
  return (
    <div
      id={id}
      className="relative flex flex-1 flex-col items-center rounded-lg border-b-2 border-border bg-transparent p-6 pb-2 shadow-[0_4px_12px_rgba(15,23,42,0.05)] transition-transform duration-200 before:absolute before:bottom-0 before:left-2 before:h-1/8 before:w-0.5 before:rounded-md before:bg-border after:absolute after:right-2 after:bottom-0 after:h-1/8 after:w-0.5 after:rounded-md after:bg-border hover:-translate-y-1"
    >
      <div className="hero-metric-value text-4xl font-bold tracking-normal text-accent md:text-5xl">
        {value !== undefined
          ? numberFormatter.format(value)
          : isError
            ? '—'
            : '...'}
      </div>
      <div className="hero-metric-label mt-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
        {label}
      </div>
      {isError && value === undefined ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-2 text-xs text-white underline"
        >
          Indisponível. Tentar novamente
        </button>
      ) : null}
    </div>
  )
}

export function HeroMetrics() {
  const researchers = useQuery(metricsQuery('pesquisadores'))
  const groups = useQuery(metricsQuery('grupos-pesquisa'))
  const productions = useQuery(metricsQuery('producoes'))
  return (
    <section
      id="hero-gateway"
      className="bg-secondary px-4 pt-28 pb-16 text-center text-white md:px-10"
    >
      <div className="mx-auto max-w-[1280px]">
        <h1 className="mx-auto mb-4 max-w-4xl text-3xl font-semibold tracking-normal text-white md:text-5xl">
          Acesso integrado ao Lattes e DGP
        </h1>
        <p className="mx-auto mb-10 max-w-2xl text-base leading-relaxed font-normal text-slate-300 md:text-lg">
          Explore dados integrados de pesquisadores, grupos e produção acadêmica
          brasileira em um único ambiente.
        </p>

        <div className="flex flex-col items-center justify-center gap-6 sm:flex-row">
          <MetricCard
            id="metric-curricula"
            value={researchers.data?.totalPesquisadores}
            isError={researchers.isError}
            onRetry={() => void researchers.refetch()}
            label="Pesquisadores"
          />
          <MetricCard
            id="metric-groups"
            value={groups.data?.total}
            isError={groups.isError}
            onRetry={() => void groups.refetch()}
            label="Grupos de pesquisa"
          />
          <MetricCard
            id="metric-publications"
            value={productions.data?.total}
            isError={productions.isError}
            onRetry={() => void productions.refetch()}
            label="Produções acadêmicas"
          />
        </div>
      </div>
    </section>
  )
}
