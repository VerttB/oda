export const ENDPOINT_GROUPS: {
  entity: string
  description: string
  endpoints: { path: string; description: string; method?: 'POST' }[]
}[] = [
  {
    entity: 'Aplicação',
    description: 'Rotas básicas de disponibilidade da API.',
    endpoints: [
      {
        path: '/',
        description: 'Verifica se a API responde.',
      },
    ],
  },
  {
    entity: 'Grupos de pesquisa',
    description:
      'Consulta de grupos DGP, relacionamento com pesquisadores e busca semântica.',
    endpoints: [
      {
        path: '/grupos-pesquisa',
        description: 'Lista grupos de pesquisa com dados institucionais.',
      },
      {
        path: '/grupos-pesquisa/busca-semantica',
        description: 'Alias de compatibilidade da busca semântica de grupos.',
      },
      {
        path: '/grupos-pesquisa/simcc',
        description: 'Lista grupos com sede em instituições do SIMCC.',
      },
      {
        path: '/grupos-pesquisa/{id}/metricas',
        description: 'Retorna métricas de um grupo de pesquisa.',
      },
      {
        path: '/grupos-pesquisa/{grupoId}/producoes',
        description: 'Lista as produções com vínculo confirmado com o grupo.',
      },
      {
        path: '/grupos-pesquisa/{id}/pesquisadores',
        description: 'Lista pesquisadores vinculados a um grupo de pesquisa.',
      },
      {
        path: '/grupos-pesquisa/{id}',
        description: 'Retorna os dados completos de um grupo específico.',
      },
    ],
  },
  {
    entity: 'Pesquisadores',
    description:
      'Consulta de pesquisadores, vínculo com grupos, produções e busca semântica.',
    endpoints: [
      {
        path: '/pesquisadores',
        description:
          'Lista pesquisadores com paginação e filtros por nome, formação, tipo e identificadores externos.',
      },
      {
        path: '/pesquisadores/busca-semantica',
        description: 'Busca pesquisadores por similaridade semântica.',
      },
      {
        path: '/pesquisadores/{id}',
        description: 'Retorna os dados de um pesquisador específico.',
      },
      {
        path: '/pesquisadores/{id}/producoes',
        description: 'Lista produções vinculadas a um pesquisador específico.',
      },
      {
        path: '/pesquisadores/{id}/metricas',
        description: 'Retorna indicadores e totais de um pesquisador.',
      },
    ],
  },
  {
    entity: 'Produções',
    description:
      'Consulta de produções acadêmicas catalogadas e busca semântica.',
    endpoints: [
      {
        path: '/producoes',
        description:
          'Pesquisa título e resumo. Aceita operadores AND, OR e NOT e filtros por ano, período, tipo, Qualis, ISSN, pesquisador e grupo.',
      },
      {
        path: '/producoes/busca-semantica',
        description: 'Busca produções por similaridade semântica.',
      },
      {
        path: '/producoes/{id}',
        description: 'Retorna os dados de uma produção específica.',
      },
    ],
  },
  {
    entity: 'Instituições',
    description: 'Consulta de instituições cadastradas na base.',
    endpoints: [
      {
        path: '/instituicao',
        description: 'Lista instituições com busca por nome ou sigla, filtro de estado e paginação.',
      },
      {
        path: '/instituicoes',
        description: 'Alias no plural para a listagem de instituições.',
      },
      {
        path: '/instituicoes/simcc',
        description: 'Lista as instituições que integram o recorte SIMCC.',
      },
      {
        path: '/instituicao/{id}',
        description: 'Retorna os dados de uma instituição específica.',
      },
    ],
  },
  {
    entity: 'Linhas de pesquisa',
    description: 'Consulta de linhas de pesquisa e busca semântica.',
    endpoints: [
      {
        path: '/linha-pesquisa',
        description:
          'Lista linhas de pesquisa com filtros por grupo, nome e paginação.',
      },
      {
        path: '/linha-pesquisa/busca-semantica',
        description: 'Busca linhas de pesquisa por similaridade semântica.',
      },
      {
        path: '/linha-pesquisa/{id}',
        description: 'Retorna os dados de uma linha de pesquisa específica.',
      },
    ],
  },
  {
    entity: 'Áreas de conhecimento',
    description: 'Consulta de áreas de conhecimento cadastradas.',
    endpoints: [
      {
        path: '/area-conhecimento',
        description:
          'Lista áreas de conhecimento com filtro por nome e paginação.',
      },
      {
        path: '/area-conhecimento/{id}',
        description: 'Retorna os dados de uma área de conhecimento específica.',
      },
    ],
  },
  {
    entity: 'UFs',
    description: 'Consulta de unidades federativas.',
    endpoints: [
      { path: '/uf', description: 'Lista todas as UFs cadastradas.' },
    ],
  },
  {
    entity: 'Métricas',
    description: 'Consulta de indicadores consolidados da plataforma.',
    endpoints: [
      { path: '/metricas', description: 'Retorna métricas gerais da base.' },
      {
        path: '/metricas/grupos-pesquisa',
        description:
          'Retorna totais, UFs com mais grupos e instituições com mais grupos.',
      },
      {
        path: '/metricas/pesquisadores',
        description:
          'Retorna métricas de pesquisadores, formação acadêmica e tipo de vínculo.',
      },
      { path: '/metricas/producoes', description: 'Retorna totais e cobertura dos dados de produções.' },
      { path: '/metricas/instituicoes', description: 'Retorna indicadores de instituições.' },
      { path: '/metricas/areas-conhecimento', description: 'Retorna indicadores das áreas de conhecimento.' },
      { path: '/metricas/diarias', description: 'Retorna a série histórica de métricas diárias.' },
    ],
  },
  {
    entity: 'Autenticação',
    description: 'Acesso de administradores.',
    endpoints: [
      { method: 'POST', path: '/auth/login', description: 'Valida usuário e senha e retorna um JWT.' },
    ],
  },
  {
    entity: 'Langchain',
    description: 'Disponibilidade, respostas do chatbot e resumos.',
    endpoints: [
      {
        path: '/langchain/health',
        description: 'Verifica a disponibilidade do módulo Langchain.',
      },
      { method: 'POST', path: '/langchain/generate', description: 'Gera uma resposta para o chatbot.' },
      { method: 'POST', path: '/langchain/summarize', description: 'Gera um resumo do texto informado.' },
    ],
  },
]

export const COMMON_FILTERS = [
  {
    name: 'page',
    type: 'number',
    description: 'Número da página retornada.',
    routes: [
      '/grupos-pesquisa',
      '/grupos-pesquisa/busca-semantica',
      '/pesquisadores',
      '/pesquisadores/busca-semantica',
      '/producoes',
      '/producoes/busca-semantica',
      '/instituicao',
      '/linha-pesquisa',
      '/linha-pesquisa/busca-semantica',
      '/area-conhecimento',
    ],
  },
  {
    name: 'size',
    type: 'number',
    description: 'Quantidade de registros por página.',
    routes: [
      '/grupos-pesquisa',
      '/grupos-pesquisa/busca-semantica',
      '/pesquisadores',
      '/pesquisadores/busca-semantica',
      '/producoes',
      '/producoes/busca-semantica',
      '/instituicao',
      '/linha-pesquisa',
      '/linha-pesquisa/busca-semantica',
      '/area-conhecimento',
    ],
  },
  {
    name: 'ordenarPor',
    type: 'string',
    description:
      'Campo de ordenação: grupos (nome, anoFormacao, situacao), pesquisadores (nome, tipo, formacaoAcademica, indexH), instituições (nome, sigla), linhas (titulo), produções (titulo, ano, tipo, qualis) e áreas (nome, tipo).',
    routes: [
      '/grupos-pesquisa',
      '/pesquisadores',
      '/producoes',
      '/instituicao',
      '/linha-pesquisa',
      '/area-conhecimento',
    ],
  },
  {
    name: 'ordem',
    type: 'string',
    description: 'Direção da ordenação: asc (crescente) ou desc (decrescente).',
    routes: [
      '/grupos-pesquisa',
      '/pesquisadores',
      '/producoes',
      '/instituicao',
      '/linha-pesquisa',
      '/area-conhecimento',
    ],
  },
  {
    name: 'q',
    type: 'string',
    description: 'Texto da consulta. Use modoBusca=semantica para buscar por significado nas rotas que oferecem esse modo.',
    routes: [
      '/grupos-pesquisa',
      '/pesquisadores',
      '/producoes',
      '/linha-pesquisa',
      '/grupos-pesquisa/busca-semantica',
      '/pesquisadores/busca-semantica',
      '/producoes/busca-semantica',
      '/linha-pesquisa/busca-semantica',
    ],
  },
  {
    name: 'nome',
    type: 'string',
    description: 'Busca textual por nome.',
    routes: [
      '/grupos-pesquisa',
      '/pesquisadores',
      '/instituicao',
      '/linha-pesquisa',
      '/area-conhecimento',
    ],
  },
  {
    name: 'id',
    type: 'string',
    description: 'Identificador usado em rotas de detalhe ou relacionamento.',
    routes: [
      '/grupos-pesquisa/{id}',
      '/grupos-pesquisa/{id}/pesquisadores',
      '/pesquisadores/{id}',
      '/pesquisadores/{id}/producoes',
      '/producoes/{id}',
      '/instituicao/{id}',
      '/linha-pesquisa/{id}',
      '/area-conhecimento/{id}',
      '/grupos-pesquisa/{id}/metricas',
      '/pesquisadores/{id}/metricas',
    ],
  },
  {
    name: 'tipo',
    type: 'string',
    description: 'Filtra registros por tipo da entidade.',
    routes: ['/pesquisadores', '/producoes'],
  },
  {
    name: 'uf',
    type: 'string',
    description: 'Filtra grupos de pesquisa por sigla da unidade federativa.',
    routes: ['/grupos-pesquisa'],
  },
  {
    name: 'ano',
    type: 'number',
    description: 'Filtra produções pelo ano de publicação.',
    routes: ['/producoes', '/pesquisadores/{id}/producoes'],
  },
  {
    name: 'anoInicio / anoFim',
    type: 'number',
    description: 'Limites inclusivos do ano de publicação. Você pode enviar um limite ou ambos.',
    routes: ['/producoes', '/pesquisadores/{id}/producoes'],
  },
  {
    name: 'anoFormacao',
    type: 'number',
    description: 'Filtra grupos pelo ano de formação.',
    routes: ['/grupos-pesquisa'],
  },
  {
    name: 'formacaoAcademica',
    type: 'string',
    description: 'Filtra pesquisadores por formação acadêmica.',
    routes: ['/pesquisadores'],
  },
  {
    name: 'titulo',
    type: 'string',
    description: 'Alias da busca textual de produções por título e resumo.',
    routes: ['/producoes'],
  },
]
