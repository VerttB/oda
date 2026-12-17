import { API_BASE_URL } from '#/api/config'
import type {
  MetricasGruposPesquisaResponse,
  MetricasInstituicoesResponse,
  MetricasPesquisadoresResponse,
  MetricasProducoesResponse,
} from '@oda/shared-types'

type MetricsByEntity = {
  pesquisadores: MetricasPesquisadoresResponse
  'grupos-pesquisa': MetricasGruposPesquisaResponse
  producoes: MetricasProducoesResponse
  instituicoes: MetricasInstituicoesResponse
}

export function metricsQuery<K extends keyof MetricsByEntity>(entity: K) {
  return {
    queryKey: ['metricas', entity] as const,
    queryFn: async (): Promise<MetricsByEntity[K]> => {
      const response = await fetch(`${API_BASE_URL}/metricas/${entity}`)
      if (!response.ok)
        throw new Error(`Não foi possível carregar as métricas de ${entity}.`)
      return response.json() as Promise<MetricsByEntity[K]>
    },
    staleTime: 5 * 60 * 1000,
    retry: 1,
  }
}
