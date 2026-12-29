import {
  getResearchGroups,
  getResearchGroupsMetrics,
  getKnowledgeAreas,
  researchGroupsMetricsQueryKey,
  researchGroupsQueryKey,
  type ResearchGroupSortField,
  type ResearchGroupsFilters,
} from '#/api/grupos-pesquisa'
import type { SortOrder } from '#/api/sorting'
import { Button } from '#/components/ui/button'
import { createFileRoute } from '@tanstack/react-router'
import type { SituacaoGrupoPesquisa } from '@oda/shared-types'

import { GroupMainPage } from './-components/GroupMainPage'

type GroupsSearch = {
  page?: number
  nome?: string
  uf?: string
  areaConhecimentoId?: string
  situacao?: SituacaoGrupoPesquisa
  ordenarPor?: ResearchGroupSortField
  ordem?: SortOrder
}

function isResearchGroupSortField(
  value: unknown,
): value is ResearchGroupSortField {
  return value === 'nome' || value === 'anoFormacao' || value === 'situacao'
}

function isSortOrder(value: unknown): value is SortOrder {
  return value === 'asc' || value === 'desc'
}

function parseGroupsSearch(search: Record<string, unknown>): GroupsSearch {
  return {
    page: Number.isInteger(Number(search.page)) && Number(search.page) > 0 ? Number(search.page) : 1,
    nome: typeof search.nome === 'string' ? search.nome : undefined,
    uf: typeof search.uf === 'string' ? search.uf : undefined,
    areaConhecimentoId: typeof search.areaConhecimentoId === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(search.areaConhecimentoId) ? search.areaConhecimentoId : undefined,
    situacao: ['CERTIFICADO', 'EM_PREENCHIMENTO', 'EXCLUIDO', 'AGUARDANDO_CERTIFICACAO', 'INATIVO', 'EM_ANALISE'].includes(String(search.situacao))
      ? search.situacao as SituacaoGrupoPesquisa : undefined,
    ordenarPor: isResearchGroupSortField(search.ordenarPor)
      ? search.ordenarPor
      : 'nome',
    ordem: isSortOrder(search.ordem) ? search.ordem : 'asc',
  }
}

function getResearchGroupsFilters(search: GroupsSearch): ResearchGroupsFilters {
  return {
    page: search.page,
    nome: search.nome,
    uf: search.uf,
    areaConhecimentoId: search.areaConhecimentoId,
    situacao: search.situacao,
    ordenarPor: search.ordenarPor ?? 'nome',
    ordem: search.ordem ?? 'asc',
  }
}

export const Route = createFileRoute('/grupos/')({
  validateSearch: parseGroupsSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => {
    const filters = getResearchGroupsFilters(deps)

    return Promise.all([
      context.queryClient.query({
        queryKey: researchGroupsQueryKey(filters),
        queryFn: () => getResearchGroups(filters),
        staleTime: 'static',
      }),
      context.queryClient.query({
        queryKey: researchGroupsMetricsQueryKey,
        queryFn: getResearchGroupsMetrics,
        staleTime: 'static',
      }),
      context.queryClient.query({
        queryKey: ['knowledge-areas'],
        queryFn: getKnowledgeAreas,
        staleTime: 'static',
      }),
    ])
  },
  component: GroupsRoute,
  pendingComponent: GroupsPendingState,
  errorComponent: ({ error, reset }) => (
    <GroupsErrorState error={error} onRetry={reset} />
  ),
})

function GroupsPendingState() {
  return (
    <main className="bg-background pt-28">
      <div className="mx-auto max-w-7xl px-4 py-10 md:px-10">
        <div className="h-40 animate-pulse rounded-lg bg-surface" />
        <div className="mt-10 grid gap-8 lg:grid-cols-[16rem_1fr]">
          <div className="h-96 animate-pulse rounded-lg bg-surface" />
          <div className="space-y-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="h-28 animate-pulse rounded-lg bg-surface"
              />
            ))}
          </div>
        </div>
      </div>
    </main>
  )
}

function GroupsErrorState({
  error,
  onRetry,
}: {
  error: unknown
  onRetry: () => void
}) {
  return (
    <main className="bg-background pt-28">
      <section className="mx-auto max-w-[780px] px-4 py-16 text-center md:px-10">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-primary">
          Diretório indisponível
        </p>
        <h1 className="mb-4 text-3xl font-semibold tracking-tight text-secondary">
          Não foi possível carregar os grupos de pesquisa.
        </h1>
        <p className="mb-6 text-sm leading-relaxed text-muted-foreground">
          {error instanceof Error
            ? error.message
            : 'A API retornou uma resposta inesperada.'}
        </p>
        <Button type="button" onClick={onRetry} size="lg">
          Tentar novamente
        </Button>
      </section>
    </main>
  )
}

function GroupsRoute() {
  const navigate = Route.useNavigate()
  const search = Route.useSearch()
  const [groups, metrics, areas] = Route.useLoaderData()

  const updateSearch = (nextSearch: Partial<GroupsSearch>) =>
    void navigate({
      search: (previous) => ({
        ...previous,
        ...nextSearch,
      }),
    })

  return (
    <GroupMainPage
      groups={groups}
      metrics={metrics}
      areas={areas}
      onSelectGroup={(group) =>
        void navigate({
          to: '/grupos/$grupoId',
          params: { grupoId: group.id },
        })
      }
      searchQuery={search.nome ?? ''}
      onSearchChange={(nome) => updateSearch({ nome: nome || undefined, page: 1 })}
      selectedArea={search.areaConhecimentoId ?? ''}
      onAreaChange={(areaConhecimentoId) => updateSearch({ areaConhecimentoId: areaConhecimentoId || undefined, page: 1 })}
      selectedUf={search.uf ?? ''}
      onUfChange={(uf) => updateSearch({ uf: uf || undefined, page: 1 })}
      selectedStatus={search.situacao ?? ''}
      onStatusChange={(situacao) => updateSearch({ situacao: situacao || undefined, page: 1 })}
      onClearFilters={() => updateSearch({ nome: undefined, uf: undefined, areaConhecimentoId: undefined, situacao: undefined, ordenarPor: 'nome', ordem: 'asc', page: 1 })}
      onPageChange={(page) => updateSearch({ page })}
      sortField={search.ordenarPor ?? 'nome'}
      onSortFieldChange={(ordenarPor) => updateSearch({ ordenarPor, page: 1 })}
      sortOrder={search.ordem ?? 'asc'}
      onSortOrderChange={(ordem) => updateSearch({ ordem, page: 1 })}
    />
  )
}
