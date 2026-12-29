import type {
  ProductionsPage,
  ProductionSortField,
  ProductionTypeFilter,
} from '#/api/producoes'
import type { SortOrder } from '#/api/sorting'
import { Button } from '#/components/ui/button'
import { AiSearchEntry } from '#/features/ai/AiSearchEntry'
import type { ProductionItem } from '#/core/interfaces'
import { FileText, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { FC, MouseEvent } from 'react'

import { ProductionsFilterSidebar } from './ProductionFilterSidebar'
import { ProductionsListItem } from './ProductionListItem'
import { ProductionsPagination } from './ProductionPagination'
import { ProductionStats } from './ProductionStats'
import { ProductionsTopInstitutionsBand } from './ProductionTopInstitutions'

interface ProductionMainPageProps {
  productionsPage: ProductionsPage
  isUpdating: boolean
  hasSearchError: boolean
  onRetrySearch: () => void
  onSelectProduction: (item: ProductionItem) => void
  searchQuery: string
  onSearchChange: (q: string) => void
  selectedType: ProductionTypeFilter | ''
  onSelectedTypeChange: (type: ProductionTypeFilter | '') => void
  yearFrom?: number
  yearTo?: number
  onApplyYears: (from?: number, to?: number) => void
  onResetSearch: () => void
  sortField: ProductionSortField
  onSortFieldChange: (field: ProductionSortField) => void
  sortOrder: SortOrder
  onSortOrderChange: (order: SortOrder) => void
  currentPage: number
  onPageChange: (page: number) => void
}

export const ProductionMainPage: FC<ProductionMainPageProps> = ({
  productionsPage,
  isUpdating,
  hasSearchError,
  onRetrySearch,
  onSelectProduction,
  searchQuery,
  onSearchChange,
  selectedType,
  onSelectedTypeChange,
  yearFrom,
  yearTo,
  onApplyYears,
  onResetSearch,
  sortField,
  onSortFieldChange,
  sortOrder,
  onSortOrderChange,
  currentPage,
  onPageChange,
}) => {
  const [selectedQualis, setSelectedQualis] = useState<string[]>([])
  const [yearFormVersion, setYearFormVersion] = useState(0)
  const [selectedInstitution, setSelectedInstitution] = useState(
    'Todas as instituições',
  )
  const [copiedCitationId, setCopiedCitationId] = useState<string | null>(null)

  const handleToggleQualis = (qualis: string) => {
    setSelectedQualis((previous) =>
      previous.includes(qualis)
        ? previous.filter((item) => item !== qualis)
        : [...previous, qualis],
    )
  }

  const handleCopyCitation = (
    production: ProductionItem,
    event: MouseEvent,
  ) => {
    event.stopPropagation()

    const authorsFormatted = Array.isArray(production.authors)
      ? production.authors.join('; ')
      : production.authors
    const venue = production.journalOrConference ?? production.venue ?? ''
    const citation = `${authorsFormatted}. ${production.title}. ${venue}, ${production.year}.${production.doi ? ` DOI: https://doi.org/${production.doi}` : ''}`

    void navigator.clipboard.writeText(citation)
    setCopiedCitationId(production.id)
    window.setTimeout(() => setCopiedCitationId(null), 2500)
  }

  const handleResetFilters = () => {
    setSelectedQualis([])
    setYearFormVersion((version) => version + 1)
    setSelectedInstitution('Todas as instituições')
    onResetSearch()
  }

  const filteredProductions = useMemo(
    () =>
      productionsPage.data.filter((production) => {
        if (
          selectedQualis.length > 0 &&
          (!production.qualis || !selectedQualis.includes(production.qualis))
        ) {
          return false
        }

        return (
          selectedInstitution === 'Todas as instituições' ||
          production.institution === selectedInstitution
        )
      }),
    [
      productionsPage.data,
      selectedInstitution,
      selectedQualis,
    ],
  )

  const pageStart =
    productionsPage.meta.totalItems === 0
      ? 0
      : (productionsPage.meta.page - 1) * productionsPage.meta.size + 1
  const pageEnd = Math.min(
    productionsPage.meta.page * productionsPage.meta.size,
    productionsPage.meta.totalItems,
  )

  return (
    <div
      id="productions-page"
      className="flex min-w-0 w-full flex-grow flex-col"
    >
      <ProductionStats
        totalCount={productionsPage.meta.totalItems.toLocaleString('pt-BR')}
      />

      <ProductionsTopInstitutionsBand
        selectedInstitution={selectedInstitution}
        onSelectInstitution={setSelectedInstitution}
      />

      <AiSearchEntry entity="producoes" />
      <div className="mx-auto grid w-full max-w-7xl flex-grow grid-cols-1 gap-8 px-4 py-8 md:grid-cols-12 md:px-10">
        <ProductionsFilterSidebar
          searchQuery={searchQuery}
          onSearchChange={onSearchChange}
          selectedType={selectedType}
          onSelectedTypeChange={onSelectedTypeChange}
          selectedQualis={selectedQualis}
          onToggleQualis={handleToggleQualis}
          yearFrom={yearFrom}
          yearTo={yearTo}
          onApplyYears={onApplyYears}
          yearFormVersion={yearFormVersion}
          selectedInstitution={selectedInstitution}
          onInstitutionChange={setSelectedInstitution}
          onResetFilters={handleResetFilters}
          sortField={sortField}
          onSortFieldChange={onSortFieldChange}
          sortOrder={sortOrder}
          onSortOrderChange={onSortOrderChange}
          onApplyFilters={() => onPageChange(1)}
        />

        <section className="min-w-0 md:col-span-9">
          {isUpdating && (
            <p role="status" className="mb-3 text-xs text-muted-foreground">
              Atualizando resultados. A lista anterior ainda está visível.
            </p>
          )}
          {hasSearchError ? (
            <div role="alert" className="rounded-lg border border-border-subtle bg-surface p-4 text-sm">
              <p>Não foi possível atualizar as produções.</p>
              <Button type="button" size="sm" variant="outline" onClick={onRetrySearch} className="mt-3">
                Tentar novamente
              </Button>
            </div>
          ) : (
            <>
          <div className="mb-4 flex flex-col gap-3 border-b border-border-subtle pb-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-muted-foreground">
              Mostrando {pageStart}-{pageEnd} de{' '}
              {productionsPage.meta.totalItems.toLocaleString('pt-BR')}{' '}
              resultados
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">
                Ordenar por:
              </span>
              <select
                value={sortField}
                onChange={(event) =>
                  onSortFieldChange(event.target.value as ProductionSortField)
                }
                className="cursor-pointer border-none bg-transparent p-0 pr-4 text-xs font-semibold text-primary focus:ring-0"
              >
                <option value="titulo">Título</option>
                <option value="ano">Ano</option>
                <option value="tipo">Tipo</option>
                <option value="qualis">Qualis</option>
              </select>
              <select
                value={sortOrder}
                onChange={(event) =>
                  onSortOrderChange(event.target.value as SortOrder)
                }
                aria-label="Ordem"
                className="cursor-pointer border-none bg-transparent p-0 pr-4 text-xs font-semibold text-primary focus:ring-0"
              >
                <option value="asc">Crescente</option>
                <option value="desc">Decrescente</option>
              </select>
            </div>
          </div>

          <div aria-busy={isUpdating} className="space-y-0 divide-y divide-border-subtle">
            {filteredProductions.length === 0 ? (
              <div className="mt-2 rounded-lg border border-border-subtle bg-background py-16 text-center text-muted-foreground">
                <FileText className="mx-auto mb-3 h-10 w-10 text-secondary/40" />
                <p className="text-sm font-semibold text-primary">
                  Nenhuma produção encontrada
                </p>
                <p className="mt-1 text-xs text-secondary">
                  Tente ajustar os termos de busca, anos ou filtros de Qualis.
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleResetFilters}
                  className="mt-4"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restaurar filtros</span>
                </Button>
              </div>
            ) : (
              filteredProductions.map((production) => (
                <ProductionsListItem
                  key={production.id}
                  production={production}
                  onSelect={onSelectProduction}
                  copiedCitationId={copiedCitationId}
                  onCopyCitation={handleCopyCitation}
                />
              ))
            )}
          </div>

          <ProductionsPagination
            currentPage={isUpdating ? productionsPage.meta.page : currentPage}
            onPageChange={onPageChange}
            totalPages={productionsPage.meta.totalPages}
          />
            </>
          )}
        </section>
      </div>
    </div>
  )
}
