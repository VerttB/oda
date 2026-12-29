import { API_BASE_URL, API_ASSET_BASE_URL } from '#/api/config'
import { getApiAssetUrl } from '#/api/base-url'
import { formatProductionYear } from '#/api/producoes'
import type { SortOrder } from '#/api/sorting'
import type { ProductionItem, ResearcherItem } from '#/core/interfaces'
import type {
  FindAllPesquisadoresQuery,
  MetricasPesquisadoresResponse,
  PaginatedPesquisadorResumoResponse,
  PesquisadorResumoResponse,
  PesquisadorResponse,
  PesquisadorMetricasResponse,
} from '@oda/shared-types'

export type ResearcherSortField =
  | 'nome'
  | 'tipo'
  | 'formacaoAcademica'
  | 'indexH'

export type ResearchersFilters = Partial<FindAllPesquisadoresQuery> & {
  ordenarPor?: ResearcherSortField
  ordem?: SortOrder
}

export type ResearcherDegreeFilter = NonNullable<
  FindAllPesquisadoresQuery['formacaoAcademica']
>

export type ResearcherTypeFilter = NonNullable<
  FindAllPesquisadoresQuery['tipo']
>

export const researchersQueryKey = (filters: ResearchersFilters = {}) => [
  'researchers',
  filters,
]

export const researchersMetricsQueryKey = ['researchers-metrics']
export const researcherDetailQueryKey = (researcherId: string) => [
  'researcher',
  researcherId,
]
export const researcherMetricsQueryKey = (researcherId: string) => [
  'researcher-metrics',
  researcherId,
]

export type ResearchersPage = {
  data: ResearcherItem[]
  meta: {
    page: number
    size: number
    totalItems: number
    totalPages: number
  }
}

export type ResearchersMetrics = {
  totalResearchers: number
  totalWithOrcid: number
  byDegree: {
    degree: string
    label: string
    count: number
  }[]
  byType: {
    type: string
    label: string
    count: number
  }[]
}

type ResearcherGroup = NonNullable<PesquisadorResponse['membrosGrupo']>[number]
type ResearcherArea = NonNullable<PesquisadorResponse['areasConhecimento']>[number]
type ResearcherProduction = NonNullable<PesquisadorResponse['producoes']>[number]

export type ResearcherProfile = {
  researcher: ResearcherItem & {
    orcidId: string | null
    openAlexId: string | null
  }
  groups: ResearcherGroup[]
  areas: ResearcherArea[]
  productions: ProductionItem[]
}

export type ResearcherProfileMetrics = PesquisadorMetricasResponse

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('')
}

function getDegreeLabel(value?: string | null) {
  switch (value?.trim().toUpperCase()) {
    case 'GRADUACAO':
      return 'Graduação'
    case 'ESPECIALIZACAO':
      return 'Especialização'
    case 'MESTRADO':
      return 'Mestrado'
    case 'DOUTORADO':
      return 'Doutorado'
    case 'OUTRO':
      return 'Outro'
    default:
      return 'Não informada'
  }
}

function getResearcherTypeLabel(value?: string | null) {
  switch (value?.trim().toUpperCase()) {
    case 'TECNICO':
      return 'Técnico'
    case 'ESTUDANTE':
      return 'Estudante'
    case 'PESQUISADOR':
      return 'Pesquisador'
    case 'COLABORADOR_ESTRANGEIRO':
      return 'Colaborador estrangeiro'
    default:
      return 'Tipo não informado'
  }
}

function getResearchersFromResponse(
  response: PesquisadorResumoResponse[] | PaginatedPesquisadorResumoResponse,
) {
  if (Array.isArray(response)) {
    return {
      data: response,
      meta: {
        page: 1,
        size: response.length,
        totalItems: response.length,
        totalPages: 1,
      },
    }
  }

  const data = response.data

  return {
    data,
    meta: {
      page: response.meta.page,
      size: response.meta.size,
      totalItems: response.meta.totalItems,
      totalPages: response.meta.totalPages,
    },
  }
}

function mapResearcher(researcher: PesquisadorResumoResponse): ResearcherItem {
  const name = researcher.nome
  const avatar = getApiAssetUrl(researcher.imageUrl, API_ASSET_BASE_URL)

  return {
    id: researcher.id,
    name,
    institution: '',
    degree: getDegreeLabel(researcher.formacaoAcademica),
    title: getResearcherTypeLabel(researcher.tipo),
    isActive: true,
    avatar,
    avatarUrl: avatar,
    initials: getInitials(name),
    citationsCount: 0,
    hIndex: researcher.indexH ?? 0,
    productionsCount: researcher.indexI10 ?? 0,
    lattesId: researcher.lattesId ?? '',
    primaryArea: 'Área não informada',
    field: getDegreeLabel(researcher.formacaoAcademica),
  }
}

async function fetchJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`)

  if (!response.ok) {
    throw new Error(`Erro ${response.status} ao carregar dados da API`)
  }

  return response.json() as Promise<T>
}

function buildResearchersSearchParams(filters: ResearchersFilters) {
  const params = new URLSearchParams()

  if (filters.page) {
    params.set('page', String(filters.page))
  }

  if (filters.size) {
    params.set('size', String(filters.size))
  }

  if (filters.nome?.trim()) {
    params.set('nome', filters.nome.trim())
  }

  if (filters.formacaoAcademica) {
    params.set('formacaoAcademica', filters.formacaoAcademica)
  }

  if (filters.tipo) {
    params.set('tipo', filters.tipo)
  }

  if (filters.ordenarPor) {
    params.set('ordenarPor', filters.ordenarPor)
  }

  if (filters.ordem) {
    params.set('ordem', filters.ordem)
  }

  return params
}

export async function getResearchers(
  filters: ResearchersFilters = {},
): Promise<ResearchersPage> {
  const params = buildResearchersSearchParams(filters)
  const query = params.toString()
  const response = await fetchJson<
    PesquisadorResumoResponse[] | PaginatedPesquisadorResumoResponse
  >(`/pesquisadores${query ? `?${query}` : ''}`)
  const page = getResearchersFromResponse(response)

  return {
    data: page.data.map(mapResearcher),
    meta: page.meta,
  }
}

export async function getResearchersMetrics(): Promise<ResearchersMetrics> {
  const metrics = await fetchJson<MetricasPesquisadoresResponse>(
    '/metricas/pesquisadores',
  )

  return {
    totalResearchers: metrics.totalPesquisadores,
    totalWithOrcid: metrics.totalComOrcid,
    byDegree: metrics.porFormacao.map((item) => ({
      degree: item.formacao,
      label: getDegreeLabel(item.formacao),
      count: item.total,
    })),
    byType: metrics.porTipo.map((item) => ({
      type: item.tipo,
      label: getResearcherTypeLabel(item.tipo),
      count: item.total,
    })),
  }
}

function mapResearcherProduction(production: ResearcherProduction): ProductionItem {
  const type =
    production.tipo === 'ARTIGO'
      ? 'Artigo'
      : production.tipo === 'LIVROCAPITULO'
        ? 'Capítulo de livro'
        : 'Outra produção'

  return {
    id: production.id,
    title: production.titulo,
    authors: [],
    venue: production.veiculo ?? undefined,
    journalOrConference: production.veiculo ?? undefined,
    year: formatProductionYear(production.ano),
    qualis: production.qualis ?? undefined,
    type,
    openAccess: Boolean(production.url),
    isOpenAccess: Boolean(production.url),
    doi: production.doi ?? undefined,
    url: production.url ?? undefined,
    abstract: production.resumo ?? undefined,
    issn: production.issn ?? undefined,
  }
}

export async function getResearcherDetail(
  researcherId: string,
): Promise<ResearcherProfile> {
  const response = await fetchJson<PesquisadorResponse | null>(
    `/pesquisadores/${encodeURIComponent(researcherId)}`,
  )

  if (!response) {
    throw new Error('Pesquisador não encontrado.')
  }

  return {
    researcher: {
      ...mapResearcher(response),
      orcidId: response.orcidId,
      openAlexId: response.openAlexId,
    },
    groups: response.membrosGrupo ?? [],
    areas: response.areasConhecimento ?? [],
    productions: (response.producoes ?? []).map(mapResearcherProduction),
  }
}

export async function getResearcherProfileMetrics(
  researcherId: string,
): Promise<ResearcherProfileMetrics> {
  return fetchJson<ResearcherProfileMetrics>(
    `/pesquisadores/${encodeURIComponent(researcherId)}/metricas`,
  )
}
