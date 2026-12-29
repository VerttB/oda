import type {
  ResearcherDegreeFilter,
  ResearchersMetrics,
  ResearchersPage as ResearchersPageData,
  ResearcherSortField,
  ResearcherTypeFilter,
} from '#/api/pesquisadores'
import type { SortOrder } from '#/api/sorting'
import { Button } from '#/components/ui/button'
import { AiSearchEntry } from '#/features/ai/AiSearchEntry'
import type { ResearcherItem } from '#/core/interfaces'
import { RotateCcw, UserCheck } from 'lucide-react'
import type { FC } from 'react'

import { ResearcherListItem } from './ResearcherListItem'
import { ResearchersFilterSidebar } from './ResearcherFilterSidebar'
import { ResearchersPagination } from './ResearcherPagination'
import { ResearcherStats } from './ResearcherStats'
import { ResearchersTopInstitutionsBand } from './ResearcherTopInstitutions'

interface ResearchersPageProps {
  researchersPage: ResearchersPageData
  isUpdating: boolean
  hasSearchError: boolean
  onRetrySearch: () => void
  metrics?: ResearchersMetrics
  onSelectResearcher: (researcher: ResearcherItem) => void
  searchQuery: string
  onSearchChange: (query: string) => void
  selectedDegree: ResearcherDegreeFilter | ''
  onSelectedDegreeChange: (degree: ResearcherDegreeFilter | '') => void
  selectedType: ResearcherTypeFilter | ''
  onSelectedTypeChange: (type: ResearcherTypeFilter | '') => void
  sortField: ResearcherSortField
  onSortFieldChange: (field: ResearcherSortField) => void
  sortOrder: SortOrder
  onSortOrderChange: (order: SortOrder) => void
  currentPage: number
  onPageChange: (page: number) => void
}

export const ResearchersPage: FC<ResearchersPageProps> = ({
  researchersPage,
  isUpdating,
  hasSearchError,
  onRetrySearch,
  metrics,
  onSelectResearcher,
  searchQuery,
  onSearchChange,
  selectedDegree,
  onSelectedDegreeChange,
  selectedType,
  onSelectedTypeChange,
  sortField,
  onSortFieldChange,
  sortOrder,
  onSortOrderChange,
  currentPage,
  onPageChange,
}) => {
  const handleClearFilters = () => {
    onSearchChange('')
    onSelectedDegreeChange('')
    onSelectedTypeChange('')
    onSortFieldChange('nome')
    onSortOrderChange('asc')
    onPageChange(1)
  }

  const pageStart =
    researchersPage.meta.totalItems === 0
      ? 0
      : (researchersPage.meta.page - 1) * researchersPage.meta.size + 1
  const pageEnd = Math.min(
    researchersPage.meta.page * researchersPage.meta.size,
    researchersPage.meta.totalItems,
  )

  return (
    <div
      id="researchers-directory-page"
      className="flex w-full flex-grow flex-col"
    >
      <ResearcherStats
        totalIndexed={(
          metrics?.totalResearchers ?? researchersPage.meta.totalItems
        ).toLocaleString('pt-BR')}
        totalWithOrcid={metrics?.totalWithOrcid.toLocaleString('pt-BR')}
      />

      <ResearchersTopInstitutionsBand metrics={metrics} />
      <AiSearchEntry entity="pesquisadores" />

      <main className="mx-auto flex w-full max-w-7xl flex-grow flex-col gap-6 px-4 py-8 md:flex-row md:px-10">
        <ResearchersFilterSidebar
          searchQuery={searchQuery}
          onSearchChange={onSearchChange}
          selectedDegree={selectedDegree}
          onSelectedDegreeChange={onSelectedDegreeChange}
          selectedType={selectedType}
          onSelectedTypeChange={onSelectedTypeChange}
          sortField={sortField}
          onSortFieldChange={onSortFieldChange}
          sortOrder={sortOrder}
          onSortOrderChange={onSortOrderChange}
          onClearFilters={handleClearFilters}
          metrics={metrics}
        />

        <div className="flex min-w-0 flex-grow flex-col gap-3">
          {isUpdating && (
            <p role="status" className="text-xs text-secondary">
              Atualizando resultados. A lista anterior ainda está visível.
            </p>
          )}
          {hasSearchError && (
            <div
              role="alert"
              className="rounded-lg border border-border-subtle bg-surface p-4 text-sm text-secondary"
            >
              <p>Não foi possível atualizar os pesquisadores.</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onRetrySearch}
                className="mt-3"
              >
                Tentar novamente
              </Button>
            </div>
          )}
          {!hasSearchError && (
            <>
              <div className="mb-1 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-xs text-secondary">
                  Mostrando {pageStart}-{pageEnd} de{' '}
                  {researchersPage.meta.totalItems.toLocaleString('pt-BR')}{' '}
                  resultados
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-secondary">Ordenar por:</span>
                  <select
                    value={sortField}
                    onChange={(event) =>
                      onSortFieldChange(
                        event.target.value as ResearcherSortField,
                      )
                    }
                    className="cursor-pointer rounded-lg border border-border-subtle bg-background px-3 py-1 text-xs font-medium text-foreground focus:outline-none"
                  >
                    <option value="nome">Nome</option>
                    <option value="tipo">Tipo</option>
                    <option value="formacaoAcademica">
                      Formação acadêmica
                    </option>
                    <option value="indexH">Índice H</option>
                  </select>
                  <select
                    value={sortOrder}
                    onChange={(event) =>
                      onSortOrderChange(event.target.value as SortOrder)
                    }
                    aria-label="Ordem"
                    className="cursor-pointer rounded-lg border border-border-subtle bg-background px-3 py-1 text-xs font-medium text-foreground focus:outline-none"
                  >
                    <option value="asc">Crescente</option>
                    <option value="desc">Decrescente</option>
                  </select>
                </div>
              </div>

              <div
                aria-busy={isUpdating}
                className="flex flex-col divide-y divide-border-subtle overflow-hidden rounded-lg border border-border-subtle bg-surface"
              >
                {researchersPage.data.length === 0 ? (
                  <div className="bg-surface p-6 py-16 text-center text-secondary">
                    <UserCheck className="mx-auto mb-3 h-10 w-10 text-secondary/40" />
                    <p className="text-sm font-semibold text-primary">
                      Nenhum pesquisador encontrado
                    </p>
                    <p className="mt-1 text-xs text-secondary">
                      Tente ajustar o nome, a formação ou o tipo selecionado.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleClearFilters}
                      className="mt-4"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Restaurar filtros</span>
                    </Button>
                  </div>
                ) : (
                  researchersPage.data.map((researcher) => (
                    <ResearcherListItem
                      key={researcher.id}
                      researcher={researcher}
                      onSelect={onSelectResearcher}
                    />
                  ))
                )}
              </div>

              <ResearchersPagination
                currentPage={
                  isUpdating ? researchersPage.meta.page : currentPage
                }
                onPageChange={onPageChange}
                totalPages={researchersPage.meta.totalPages}
              />
            </>
          )}
        </div>
      </main>
    </div>
  )
}
