import type {
  ResearchGroupSortField,
  ResearchGroupsDirectoryMetrics,
} from '#/api/grupos-pesquisa'
import type { SortOrder } from '#/api/sorting'
import { Button } from '#/components/ui/button'
import type { DirectoryGroupItem } from '#/core/interfaces'
import type { AreaConhecimentoResponse, SituacaoGrupoPesquisa } from '@oda/shared-types'
import type { FC } from 'react'
import { AiSearchEntry } from '#/features/ai/AiSearchEntry'

import { DirectoryFilterSidebar } from './GroupFilterSidebar'
import { GroupMainPageListItem } from './GroupMainPageListItem'
import { DirectoryPagination } from './GroupMainPagePagination'
import { GroupMainPageStats } from './GroupMainPageStats'

interface GroupMainPageProps {
  groups: { data: DirectoryGroupItem[]; meta: { page: number; size: number; totalItems: number; totalPages: number } }
  areas: AreaConhecimentoResponse[]
  selectedArea: string
  onAreaChange: (id: string) => void
  selectedUf: string
  onUfChange: (uf: string) => void
  selectedStatus: SituacaoGrupoPesquisa | ''
  onStatusChange: (status: SituacaoGrupoPesquisa | '') => void
  onClearFilters: () => void
  onPageChange: (page: number) => void
  metrics?: ResearchGroupsDirectoryMetrics
  onSelectGroup: (group: DirectoryGroupItem) => void
  searchQuery: string
  onSearchChange: (q: string) => void
  sortField: ResearchGroupSortField
  onSortFieldChange: (field: ResearchGroupSortField) => void
  sortOrder: SortOrder
  onSortOrderChange: (order: SortOrder) => void
}

export const GroupMainPage: FC<GroupMainPageProps> = ({
  groups,
  areas,
  selectedArea,
  onAreaChange,
  selectedUf,
  onUfChange,
  selectedStatus,
  onStatusChange,
  onClearFilters,
  onPageChange,
  metrics,
  onSelectGroup,
  searchQuery,
  onSearchChange,
  sortField,
  onSortFieldChange,
  sortOrder,
  onSortOrderChange,
}) => {
  const { data, meta } = groups
  const currentPage = meta.page
  const totalPages = Math.max(1, meta.totalPages)
  const pageStart =
    data.length === 0 ? 0 : (currentPage - 1) * meta.size + 1
  const pageEnd = data.length === 0 ? 0 : pageStart + data.length - 1

  return (
    <main id="directory-page" className="min-w-0 w-full flex-grow">
      <GroupMainPageStats
        totalCount={(metrics?.total ?? meta.totalItems).toLocaleString('pt-BR')}
      />

      <AiSearchEntry entity="grupos" />
      <div className="mx-auto max-w-7xl px-4 py-10 md:px-10">
        <div className="grid items-start gap-8 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <DirectoryFilterSidebar
            searchQuery={searchQuery}
            onSearchChange={onSearchChange}
            selectedUf={selectedUf}
            onUfChange={onUfChange}
            areas={areas}
            selectedArea={selectedArea}
            onAreaChange={onAreaChange}
            selectedStatus={selectedStatus}
            onStatusChange={onStatusChange}
            onClearFilters={onClearFilters}
            sortField={sortField}
            onSortFieldChange={onSortFieldChange}
            sortOrder={sortOrder}
            onSortOrderChange={onSortOrderChange}
          />

          <div className="flex min-w-0 w-full flex-col">
            <div className="mb-6 flex flex-col gap-3 border-b border-border-subtle pb-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-xs text-muted-foreground">
                Exibindo {pageStart}-{pageEnd} de{' '}
                {meta.totalItems.toLocaleString('pt-BR')} resultados
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  Ordenar por:
                </span>
                <select
                  aria-label="Ordenar grupos por"
                  value={sortField}
                  onChange={(event) =>
                    onSortFieldChange(
                      event.target.value as ResearchGroupSortField,
                    )
                  }
                  className="cursor-pointer border-none bg-transparent px-2 py-1 text-xs font-semibold text-primary focus:outline-hidden"
                >
                  <option value="nome">Nome</option>
                  <option value="anoFormacao">Ano de formação</option>
                  <option value="situacao">Situação</option>
                </select>
                <select
                  value={sortOrder}
                  onChange={(event) =>
                    onSortOrderChange(event.target.value as SortOrder)
                  }
                  aria-label="Ordem"
                  className="cursor-pointer border-none bg-transparent px-2 py-1 text-xs font-semibold text-primary focus:outline-hidden"
                >
                  <option value="asc">Crescente</option>
                  <option value="desc">Decrescente</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col divide-y divide-border-subtle">
              {data.length === 0 ? (
                <div className="py-16 text-center text-secondary">
                  <p className="text-sm font-medium">
                    Nenhum grupo encontrado com os filtros selecionados.
                  </p>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={onClearFilters}
                    className="mt-3"
                  >
                    Limpar filtros
                  </Button>
                </div>
              ) : (
                data.map((item) => (
                  <GroupMainPageListItem
                    key={item.id}
                    group={item}
                    onSelect={onSelectGroup}
                  />
                ))
              )}
            </div>

            <DirectoryPagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={onPageChange}
            />
          </div>
        </div>
      </div>
    </main>
  )
}
