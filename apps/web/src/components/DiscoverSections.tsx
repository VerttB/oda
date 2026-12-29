import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  featuredResearchGroupsQueryKey,
  getFeaturedResearchGroups,
} from '#/api/grupos-pesquisa'
import { metricsQuery } from '#/api/metricas'
import { getProductions, productionsQueryKey } from '#/api/producoes'
import { ProductionHighlights } from './ProductionHighlights'
import { ResearchGroupCards } from './ResearchGroupCards'

const filters = { page: 1, size: 4 } as const

export function ProductionSection() {
  const navigate = useNavigate()
  const productions = useQuery({
    queryKey: productionsQueryKey(filters),
    queryFn: () => getProductions(filters),
    staleTime: 5 * 60 * 1000,
    retry: 1,
  })
  const productionMetrics = useQuery(metricsQuery('producoes'))
  const institutions = useQuery(metricsQuery('instituicoes'))
  return (
    <ProductionHighlights
      productions={productions.data?.data ?? []}
      institutions={institutions.data?.total}
      doiCoverage={productionMetrics.data?.cobertura.doiPercentual}
      abstractCoverage={productionMetrics.data?.cobertura.resumoPercentual}
      loading={productions.isPending}
      error={productions.isError && !productions.data}
      onRetry={() => void productions.refetch()}
      metricsError={
        (institutions.isError && !institutions.data) ||
        (productionMetrics.isError && !productionMetrics.data)
      }
      onRetryMetrics={() => {
        if (institutions.isError) void institutions.refetch()
        if (productionMetrics.isError) void productionMetrics.refetch()
      }}
      onSelectProduction={(production) =>
        void navigate({
          to: '/producoes/$producaoId',
          params: { producaoId: production.id },
        })
      }
      onViewAll={() => void navigate({ to: '/producoes' })}
    />
  )
}

export function GroupSection() {
  const navigate = useNavigate()
  const groups = useQuery({
    queryKey: featuredResearchGroupsQueryKey,
    queryFn: () => getFeaturedResearchGroups(6),
    staleTime: 5 * 60 * 1000,
    retry: 1,
  })
  return (
    <ResearchGroupCards
      groups={groups.data?.data ?? []}
      loading={groups.isPending}
      error={groups.isError && !groups.data}
      onRetry={() => void groups.refetch()}
      onSelectGroup={(grupoId) =>
        void navigate({ to: '/grupos/$grupoId', params: { grupoId } })
      }
      onExploreAllGroups={() => void navigate({ to: '/grupos' })}
    />
  )
}
