const screens = [
  ['inicio', 'Descobrir', 'Público'],
  ['grupos', 'Grupos de pesquisa', 'Público'],
  ['grupo', 'Detalhe do grupo', 'Público'],
  ['pesquisadores', 'Pesquisadores', 'Público'],
  ['producoes', 'Produções', 'Público'],
  ['producao', 'Detalhe da produção', 'Público'],
  ['ia-busca', 'IA: busca semântica', 'Público'],
  ['ia-chat', 'IA: assistente', 'Público'],
  ['docs-geral', 'Documentação: visão geral', 'Público'],
  ['docs-endpoints', 'Documentação: endpoints', 'Público'],
  ['docs-filtros', 'Documentação: filtros', 'Público'],
  ['sobre', 'Sobre o ODA', 'Público'],
  ['admin-login', 'Administração: acesso', 'Administração'],
  ['admin-visao', 'Administração: visão geral', 'Administração'],
  ['admin-filas', 'Administração: filas', 'Administração'],
  ['admin-rotas', 'Administração: rotas da API', 'Administração'],
  ['admin-pesquisadores', 'Administração: pesquisadores', 'Administração'],
  ['admin-console', 'Administração: comandos', 'Administração'],
  ['admin-coletor', 'Administração: logs do coletor', 'Administração'],
  ['admin-logs', 'Administração: logs do sistema', 'Administração'],
]

const adminScreens = screens.filter(([id]) => id.startsWith('admin-') && id !== 'admin-login')
const params = new URLSearchParams(location.search)
let currentScreen = screens.some(([id]) => id === params.get('tela')) ? params.get('tela') : 'admin-visao'
let direction = ['marinho', 'atlas', 'linha', 'nucleo', 'horizonte', 'convergencia', 'registro', 'panorama'].includes(params.get('modelo')) ? params.get('modelo') : 'convergencia'
let dataset = ['demo','worst','empty','one','huge'].includes(params.get('dados')) ? params.get('dados') : 'demo'
let period = 'semana'
let pageNumber = 1
let pageSize = 10
let selectedRecord = Number.isSafeInteger(Number(params.get('registro'))) && Number(params.get('registro')) >= 0 ? Number(params.get('registro')) : 0
let convergenceIntroduced = false
const dataSelect = document.querySelector('#data-select')
const number = new Intl.NumberFormat('pt-BR')
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))
const fixtures = {
 demo: ['Alexandre Alves da Silva','Maria de Souza','João Ferreira','Ana Santos','Paulo Oliveira','Beatriz Costa'],
 worst: ['Aleksandra Wiśniewska-Kowalczyk','J','王秀英','نور الهدى عبد الرحمن','María José de la Cruz y Fernández','Christopher Alexander Montgomery III'],
 one: ['Jo'], empty: [], huge: Array.from({length:1000},(_,index) => `Pesquisador de demonstração ${index + 1}`),
}
const activeNames = () => fixtures[dataset]
const preview = document.querySelector('#preview')
const screenSelect = document.querySelector('#screen-select')
document.addEventListener('keydown', () => { document.body.dataset.input = 'keyboard' })
document.addEventListener('pointerdown', () => { document.body.dataset.input = 'pointer' })

for (const category of ['Público', 'Administração']) {
  const group = document.createElement('optgroup')
  group.label = category
  for (const [id, label, section] of screens.filter((item) => item[2] === category)) {
    const option = document.createElement('option')
    option.value = id
    option.textContent = label
    group.append(option)
  }
  screenSelect.append(group)
}

const go = (id, text, className = '') => `<button type="button" class="${className}" data-screen="${id}">${text}</button>`
const button = (text) => `<button type="button" class="button secondary" disabled>${text}</button>`
const header = () => `<header class="app-header"><div class="shell"><a class="brand" href="/">ODA <span>Observatório de Dados Abertos</span></a><nav class="app-nav" aria-label="Navegação do protótipo">${go('inicio', 'Descobrir', currentScreen === 'inicio' ? 'active' : '')}${go('grupos', 'Grupos', ['grupos', 'grupo'].includes(currentScreen) ? 'active' : '')}${go('pesquisadores', 'Pesquisadores', currentScreen === 'pesquisadores' ? 'active' : '')}${go('producoes', 'Produções', ['producoes', 'producao'].includes(currentScreen) ? 'active' : '')}${go('ia-busca', 'IA', currentScreen.startsWith('ia-') ? 'active' : '')}${go('docs-geral', 'Documentação', currentScreen.startsWith('docs-') ? 'active' : '')}</nav></div></header>`
const page = (content) => `${header()}<div class="shell page">${content}</div>`
const title = (heading, description, action = '') => `<div class="page-title"><div><h1>${heading}</h1><p class="subtitle">${description}</p></div>${action}</div>`
const record = (name, summary, meta, destination) => `<article class="record"><h3>${destination ? go(destination, escapeHtml(name), 'record-link') : escapeHtml(name)}</h3><p>${escapeHtml(summary)}</p><div class="record-meta">${meta.map((item) => `<span>${escapeHtml(item)}</span>`).join('')}</div></article>`
const tabs = (items, current) => `<nav class="tabs" aria-label="Seções">${items.map(([id, name]) => go(id, name, id === current ? 'active' : '')).join('')}</nav>`
const fields = (rows) => rows.map(([key, value]) => `<div class="definition"><strong>${key}</strong><span>${value}</span></div>`).join('')
const placeholder = (heading, content) => `<div class="empty"><h3>${heading}</h3><p>${content}</p></div>`

const metadataPaths = {
  Ano: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  Membros: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  DOI: '<path d="M10 13a5 5 0 0 0 7 .5l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.5l-3 3a5 5 0 0 0 7 7l2-2"/>',
  Linhas: '<path d="m12 3 10 6-10 6L2 9zM2 15l10 6 10-6"/>',
}
const copyIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>'
function metadata(items, className = '') {
  const enhanced = direction === 'convergencia'
  return `<dl class="metadata ${className}">${items.map(([label,value,wide]) => {
    const present = value !== null && value !== undefined && value !== ''
    const priority = present && ['Ano','Membros','Linhas de pesquisa','Produções','Formação'].includes(label)
    const path = metadataPaths[label] ?? (label.toLowerCase().includes('linha') ? metadataPaths.Linhas : '')
    const symbol = enhanced && path ? `<svg class="metadata-icon" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>` : ''
    const copy = enhanced && label === 'DOI' && present ? `<button type="button" class="copy-doi" data-copy="${escapeHtml(value)}" aria-label="Copiar DOI demonstrativo" title="Copiar DOI demonstrativo">${copyIcon}</button>` : ''
    return `<div class="metadata-item ${wide ? 'metadata-wide' : ''}" ${priority ? 'data-priority="high"' : ''} ${label === 'DOI' && present ? 'data-identifier="true"' : ''}><dt>${symbol}${escapeHtml(label)}</dt><dd dir="auto"><span class="metadata-value">${present ? escapeHtml(value) : '<span class="metadata-missing">Não informado</span>'}</span>${copy}</dd>${copy ? '<span class="copy-status" role="status"></span>' : ''}</div>`
  }).join('')}</dl>`
}

function researchRecord(kind,index) {
  const name = activeNames()[index] ?? 'Pesquisador demonstrativo'
  const year = 2025 - index % 4
  const missing = dataset === 'worst' && index % 3 === 1
  const institution = index % 2 ? 'Universidade Estadual da Bahia' : 'Instituto de Pesquisa'
  const line = dataset === 'worst' ? 'Políticas públicas interinstitucionais de educação, ciência, tecnologia e desenvolvimento socioambiental' : ['Educação e tecnologias digitais','Políticas públicas e desenvolvimento','Inclusão e práticas educacionais'][index % 3]
  const productionTitle = dataset === 'worst' ? 'Contribuições interdisciplinares para a avaliação de políticas públicas de ciência, tecnologia e inovação no contexto de transformações socioambientais' : ['Educação, tecnologia e desenvolvimento regional','Práticas de pesquisa e inclusão no ensino superior','Ciência aberta e colaboração entre instituições'][index % 3]
  const groupTitle = dataset === 'worst' ? 'Núcleo Interinstitucional de Pesquisa em Desenvolvimento Sustentável, Tecnologias Educacionais e Transformação Social' : ['Grupo de pesquisa em educação e tecnologia','Núcleo de estudos em políticas públicas','Grupo de pesquisa em práticas educacionais'][index % 3]
  const doi = missing ? null : dataset === 'worst' ? '10.0000/oda.demonstracao.identificador-longo-de-publicacao-interdisciplinar.2025.000001' : `10.0000/oda.demonstracao.${year}.${String(index+1).padStart(3,'0')}`
  const members = dataset === 'one' ? 1 : dataset === 'worst' ? 1284 : 18 + index * 3
  const facts = kind === 'producoes' ? [['Ano',year],['Tipo',index % 2 ? 'Capítulo de livro' : 'Artigo'],['Qualis',missing ? null : 'A2'],['Autores',dataset === 'one' ? 1 : 3+index%3],['DOI',doi,true],['Linha de pesquisa',missing ? null : line,true]] : kind === 'grupos' ? [['Formação',2010+index],['Membros',number.format(members)],['Linhas de pesquisa',dataset === 'one' ? 1 : 3+index%3],['Localização','Salvador, BA'],['Instituição',institution,true],['Linha principal',missing ? null : line,true]] : [['Formação',missing ? null : 'Doutorado'],['Produções',number.format(dataset === 'worst' ? 12345 : 24+index*7)],['Grupos',dataset === 'one' ? 1 : 2],['Papel',index % 2 ? 'Integrante' : 'Líder'],['Instituição',missing ? null : institution,true],['Linha de pesquisa',line,true]]
  return {title:kind === 'grupos' ? groupTitle : kind === 'producoes' ? productionTitle : name, name, institution, line, doi, year, members, facts}
}

function directoryRecord(kind,index) {
  const data = researchRecord(kind,index)
  const destination = kind === 'grupos' ? 'grupo' : kind === 'producoes' ? 'producao' : null
  const heading = destination ? `<button type="button" class="record-link" data-screen="${destination}" data-record="${index}">${escapeHtml(data.title)}</button>` : escapeHtml(data.title)
  const open = direction === 'convergencia' && destination ? `<button type="button" class="record-open" data-screen="${destination}" data-record="${index}" aria-label="Abrir detalhes de ${escapeHtml(data.title)}" title="Abrir detalhes"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></button>` : ''
  return `<article class="record research-record"><div class="record-body"><div class="record-heading"><h3>${heading}</h3>${open}</div><p class="record-byline" dir="auto">${escapeHtml(kind === 'grupos' ? 'Liderança: ' + data.name : kind === 'producoes' ? data.name : 'Perfil acadêmico')}</p></div>${metadata(data.facts)}</article>`
}

function home() {
  return `${header()}<div class="shell"><section class="gateway"><h1>Conhecimento que aproxima a pesquisa.</h1><p>Explore pesquisadores, grupos e produções acadêmicas em um só lugar.</p><div class="gateway-search"><input aria-label="Buscar no acervo" placeholder="Pesquise no acervo"><button class="button" type="button" disabled>Buscar</button></div></section><section class="grid-3">${[['grupos', 'Grupos de pesquisa', 'Instituições, áreas e linhas de pesquisa.'], ['pesquisadores', 'Pesquisadores', 'Perfis e trajetórias acadêmicas.'], ['producoes', 'Produções', 'Publicações e seus autores.']].map(([id, name, description]) => `<article class="destination"><h2>${name}</h2><p>${description}</p>${go(id, 'Explorar', 'button secondary')}</article>`).join('')}</section></div>`
}

function directory(kind) {
  const configs = {
    grupos: { title: 'Grupos de pesquisa', description: 'Explore grupos, instituições e suas linhas de pesquisa.', search: 'Nome do grupo', extra: 'Estado', options: '<option>Todos os estados</option><option>Bahia</option>', rows: [['Grupo de pesquisa (exemplo)', 'Instituição vinculada e área de conhecimento', ['Instituição', 'Área de pesquisa'], 'grupo'], ['Outro grupo (exemplo)', 'Informações sobre o grupo e suas linhas de pesquisa', ['Instituição', 'Linha de pesquisa'], 'grupo']] },
    pesquisadores: { title: 'Pesquisadores', description: 'Encontre pesquisadores e conheça suas trajetórias acadêmicas.', search: 'Nome do pesquisador', extra: 'Formação', options: '<option>Todas as formações</option><option>Doutorado</option>', rows: [['Pesquisador (exemplo)', 'Formação acadêmica e instituição vinculada', ['Currículo Lattes', 'Área de pesquisa']], ['Outra pessoa (exemplo)', 'Formação acadêmica e linhas de atuação', ['Instituição', 'Perfil acadêmico']]] },
    producoes: { title: 'Produções acadêmicas', description: 'Consulte publicações e trabalhos do acervo.', search: 'Título da produção', extra: 'Tipo', options: '<option>Todos os tipos</option><option>Artigo</option>', rows: [['Produção acadêmica (exemplo)', 'Autores e informações da publicação', ['Artigo', 'Periódico'], 'producao'], ['Outra produção (exemplo)', 'Autores e informações da publicação', ['Livro', 'Área de pesquisa'], 'producao']] },
  }
  const config = configs[kind]
  const names = activeNames().slice((pageNumber - 1) * pageSize, pageNumber * pageSize)
  const rows = names.map((name,index) => directoryRecord(kind,(pageNumber-1)*pageSize+index))
  return page(`${title(config.title, config.description)}<div class="split"><aside class="filters"><h2>Filtros</h2><label><span class="label">${config.search}</span><input placeholder="Digite para buscar"></label><label><span class="label">${config.extra}</span><select>${config.options}</select></label>${button('Mais filtros')}</aside><section class="results"><div class="section-heading"><h2>Resultados</h2><label class="small">Ordenar <select aria-label="Ordenar resultados"><option>Nome</option><option>Mais recentes</option></select></label></div><p class="small">Registros demonstrativos</p><div class="list">${rows.length ? rows.join('') : placeholder('Nenhum resultado', 'Ajuste os termos da busca.')}</div>${pagination()}</section></div>`)
}

function detail(kind) {
  if (!activeNames().length) return page(`${title(kind === 'grupo' ? 'Grupo de pesquisa' : 'Produção acadêmica','Detalhe demonstrativo')}${placeholder('Nenhum registro disponível','Selecione outro conjunto de dados para visualizar os detalhes.')}`)
  const data = researchRecord(kind === 'grupo' ? 'grupos' : 'producoes', Math.min(selectedRecord,activeNames().length-1))
  const heading = `<header class="detail-hero"><h1>${escapeHtml(data.title)}</h1><p class="subtitle" dir="auto">${escapeHtml(kind === 'grupo' ? 'Liderança: ' + data.name : data.name)}</p>${metadata(data.facts,'detail-metadata')}</header>`
  if (kind === 'grupo') return page(`${heading}<div class="detail-content"><section class="stack"><div><h2>Sobre o grupo</h2><p class="subtitle">Estudos sobre educação, tecnologia e desenvolvimento, com atuação colaborativa entre pesquisadores e instituições. Descrição demonstrativa.</p></div><div><h2>Linhas de pesquisa</h2><div class="list">${record(data.line,'Investigações sobre práticas educacionais e seus contextos sociais.',['Ciências humanas'])}${record('Formação e práticas de ensino','Estudos sobre formação e aprendizagem.',['Educação'])}</div></div></section><aside><h2>Integrantes</h2><div class="list">${record(data.name,'Liderança do grupo',['Pesquisador'])}</div></aside></div>`)
  return page(`${heading}<div class="detail-content"><section class="stack"><div><h2>Resumo</h2><p class="subtitle">Esta produção demonstrativa discute relações entre práticas educacionais, desenvolvimento regional e colaboração científica. O resumo permanece separado da ficha técnica para facilitar a consulta aos identificadores e à classificação.</p></div><div><h2>Palavras-chave</h2><p class="subtitle">Educação, ciência aberta, desenvolvimento regional.</p></div></section><aside><h2>Autores e vínculos</h2><div class="list">${record(data.name,data.institution,['Pesquisador'])}</div></aside></div>`)
}

function ai(mode) {
  return page(`${title('Explore com IA', 'Busque por significado ou converse com o acervo do ODA.')}${tabs([['ia-busca', 'Busca semântica'], ['ia-chat', 'Assistente']], mode)}<div class="grid-2"><section class="panel stack">${mode === 'ia-busca' ? '<h2>Encontre pesquisas por tema</h2><label><span class="label">Entidade</span><select><option>Grupos de pesquisa</option><option>Pesquisadores</option><option>Produções</option><option>Linhas de pesquisa</option></select></label><label><span class="label">Sua busca</span><textarea placeholder="Descreva o tema de pesquisa"></textarea></label>' : '<h2>Converse com o acervo</h2><p>Faça uma pergunta sobre os dados disponíveis.</p><label><span class="label">Sua pergunta</span><textarea placeholder="Digite sua pergunta"></textarea></label>'}${button(mode === 'ia-busca' ? 'Buscar' : 'Enviar pergunta')}</section><section><h2>${mode === 'ia-busca' ? 'Resultados' : 'Conversa'}</h2><div style="height: 16px"></div>${placeholder('Sua consulta aparece aqui', 'A prévia não envia solicitações à IA.')}</section></div>`)
}

function docs(mode) {
  const menus = [['docs-geral', 'Visão geral'], ['docs-endpoints', 'Endpoints'], ['docs-filtros', 'Filtros']]
  const content = mode === 'docs-geral' ? `<h2>Comece pela API</h2><p class="subtitle">Consulte dados públicos de pesquisadores, grupos e produções.</p><div class="example-code">GET /grupos-pesquisa</div><p class="subtitle">A resposta apresenta registros e informações de paginação.</p>` : mode === 'docs-endpoints' ? `<h2>Endpoints por entidade</h2><div class="list">${record('GET /grupos-pesquisa', 'Listar grupos de pesquisa.', ['Grupos'])}${record('GET /pesquisadores', 'Listar pesquisadores.', ['Pesquisadores'])}${record('GET /producoes', 'Listar produções acadêmicas.', ['Produções'])}</div>` : `<h2>Filtros e ordenação</h2><p class="subtitle">Use parâmetros na URL para paginação, filtros e ordenação.</p><div class="table-wrap"><table class="data-table"><thead><tr><th>Parâmetro</th><th>Descrição</th></tr></thead><tbody><tr><td>page</td><td>Página solicitada</td></tr><tr><td>size</td><td>Registros por página</td></tr><tr><td>ordenarPor</td><td>Campo de ordenação</td></tr><tr><td>ordem</td><td>Crescente ou decrescente</td></tr></tbody></table></div>`
  return page(`${title('Documentação da API', 'Referência para consultar dados abertos do ODA.')}${tabs(menus, mode)}<div class="split"><aside class="filters"><h2>Documentação</h2><div class="list">${menus.map(([id, name]) => `<div class="record">${go(id, name)}</div>`).join('')}</div></aside><section class="results panel">${content}</section></div>`)
}

function about() {
  return page(`${title('Sobre o ODA', 'Observatório de Dados Abertos para a pesquisa acadêmica.')}<div class="grid-2"><section><h2>Dados conectados</h2><p class="subtitle">O ODA reúne informações de pesquisadores, grupos e produções acadêmicas para facilitar a descoberta.</p></section><section><h2>Explore o acervo</h2><div class="list">${[['grupos','Grupos de pesquisa'],['pesquisadores','Pesquisadores'],['producoes','Produções']].map(([id, name]) => `<div class="record">${go(id, name)}</div>`).join('')}</div></section></div>`)
}

function adminLogin() {
  return page(`${title('Administração', 'Acesso ao ambiente administrativo do ODA.')}<div class="grid-2"><section class="panel stack"><h2>Entrar</h2><label><span class="label">Usuário</span><input autocomplete="username" placeholder="Usuário" disabled></label><label><span class="label">Senha</span><input type="password" autocomplete="current-password" placeholder="Senha" disabled></label>${button('Entrar')}</section><section><h2>Acesso administrativo</h2><p class="subtitle">A prévia não recebe credenciais nem realiza autenticação.</p>${go('admin-visao', 'Ver prévia administrativa', 'button secondary')}</section></div>`)
}

function adminContent(id) {
  if (id === 'admin-visao') return `${title('Visão geral', 'Acompanhe a operação do sistema.') }<div class="grid-3"><div class="panel"><h2>Filas</h2><p class="subtitle">Estado e processamento dos trabalhos.</p>${go('admin-filas', 'Abrir filas', 'button secondary')}</div><div class="panel"><h2>Coleta</h2><p class="subtitle">Registros da execução dos coletores.</p>${go('admin-coletor', 'Ver logs', 'button secondary')}</div><div class="panel"><h2>API</h2><p class="subtitle">Rotas disponíveis para administração.</p>${go('admin-rotas', 'Ver rotas', 'button secondary')}</div></div>`
  if (id === 'admin-filas') return `${title('Filas de processamento', 'Acompanhe e gerencie os trabalhos das filas.', button('Enfileirar'))}${tabs([['admin-filas','Filas'],['admin-coletor','Logs do coletor']], id)}<section class="panel"><div class="section-heading"><h2>Trabalhos ativos</h2>${button('Atualizar')}</div><div class="table-wrap"><table class="data-table"><thead><tr><th>Fila</th><th>Trabalho</th><th>Etapa</th><th>Progresso</th><th>Início</th></tr></thead><tbody><tr><td>Lattes</td><td>Trabalho de exemplo</td><td>Etapa de exemplo</td><td>Sem dados</td><td>Sem dados</td></tr></tbody></table></div></section>`
  if (id === 'admin-rotas') return `${title('Rotas da API', 'Consulte as operações administrativas disponíveis.')}<section class="panel"><div class="toolbar"><label><span class="label">Buscar rota</span><input placeholder="Nome ou caminho"></label>${button('Filtrar')}</div><div class="list">${record('GET /admin/filas/workers', 'Consulta workers ativos.', ['Filas'])}${record('GET /admin/filas/lattes/jobs/ativos', 'Consulta trabalhos ativos.', ['Filas'])}</div></section>`
  if (id === 'admin-pesquisadores') return `${title('Pesquisadores', 'Consulte registros para operações administrativas.')}<section class="panel"><div class="toolbar"><label><span class="label">Nome ou identificador</span><input placeholder="Buscar pesquisador"></label>${button('Buscar')}</div><div class="list">${record('Pesquisador (exemplo)', 'Identificadores e informações de coleta.', ['Lattes', 'Grupo de pesquisa'])}</div></section>`
  if (id === 'admin-console') return `${title('Console de comandos', 'Acesse operações administrativas disponíveis.')}<section class="panel stack"><h2>Executar comando</h2><label><span class="label">Comando</span><select><option>Selecione uma operação</option></select></label><label><span class="label">Parâmetros</span><textarea placeholder="Parâmetros da operação" disabled></textarea></label>${button('Executar')}${placeholder('Nenhuma operação executada', 'O resultado aparecerá aqui na aplicação.')}</section>`
  const isCollector = id === 'admin-coletor'
  return `${title(isCollector ? 'Logs do coletor' : 'Logs do sistema', 'Acompanhe os registros de execução.') }<section class="panel"><div class="toolbar"><label><span class="label">Pesquisar</span><input placeholder="Filtrar registros"></label><label><span class="label">Nível</span><select><option>Todos os níveis</option><option>Erro</option></select></label>${button('Aplicar filtros')}</div><div style="height: 20px"></div>${placeholder('Sem registros nesta prévia', 'Os dados serão exibidos quando conectados à API.')}</section>`
}

const iconPaths = [
 '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
 '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
 '<circle cx="6" cy="6" r="3"/><circle cx="18" cy="18" r="3"/><path d="M6 9v9h9M9 6h9v9"/>',
 '<circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2M16 4a4 4 0 0 1 0 8M22 21v-2a7 7 0 0 0-4-6"/>',
 '<path d="m4 5 6 7-6 7M13 19h7"/>',
 '<path d="M6 3h9l5 5v13H6zM14 3v6h6M9 13h8M9 17h6"/>',
 '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
]
const icon = (index) => `<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">${iconPaths[index % iconPaths.length]}</svg>`
function pagination() {
 const total = activeNames().length
 const pages = Math.max(1,Math.ceil(total/pageSize))
 return `<div class="pagination"><span class="small">${number.format(total)} ${total === 1 ? 'registro demonstrativo' : 'registros demonstrativos'}</span><label class="small">Por página <select data-page-size aria-label="Registros por página">${[10,30,60].map(size => `<option ${size === pageSize ? 'selected' : ''}>${size}</option>`).join('')}</select></label><div class="pagination-controls"><button class="button secondary" data-page="-1" ${pageNumber === 1 ? 'disabled' : ''}>Anterior</button><span class="small">${pageNumber} / ${pages}</span><button class="button secondary" data-page="1" ${pageNumber >= pages ? 'disabled' : ''}>Próxima</button></div></div>`
}
function jobTable() {
 const rows = activeNames().slice((pageNumber-1)*pageSize,pageNumber*pageSize)
 return `<div class="table-wrap"><table class="data-table"><thead><tr><th>Pesquisador</th><th>Fila</th><th>Etapa</th><th>Tentativa</th><th>Estado</th></tr></thead><tbody>${rows.map((name,index) => `<tr><td data-label="Pesquisador"><div class="cell-value" dir="auto">${escapeHtml(name)}${dataset === 'worst' && index === 0 ? '<p class="small">bartholomew.fitzgerald@northwind-industries-holdings.example.com</p>' : ''}</div></td><td data-label="Fila">${index % 2 ? 'DGP' : 'Lattes'}</td><td data-label="Etapa">${dataset === 'worst' ? 'Extraindo currículo e validando vínculos institucionais' : ['Extraindo currículo','Aguardando processamento','Persistindo dados'][index % 3]}</td><td data-label="Tentativa">1 de 4</td><td data-label="Estado"><span class="status">${index % 3 ? 'Aguardando' : 'Em execução'}</span></td></tr>`).join('')}</tbody></table>${rows.length ? '' : placeholder('Nenhum trabalho neste conjunto', 'Selecione outro conjunto demonstrativo no topo.')}</div>${pagination()}`
}
function charts() {
 const values = dataset === 'empty' ? [0,0,0,0,0,0,0] : period === 'semana' ? [24,44,32,64,48,82,70] : [40,28,52,38,74,56,92]
 const points = values.map((value,index) => `${40 + index*65},${150-value}`).join(' ')
 const second = values.map((value,index) => `${40+index*65},${155-value*.55}`).join(' ')
 return `<div class="analytics"><section class="panel"><div class="section-heading"><div><h2>Processamento ao longo do tempo</h2><span class="sample-mark">Série ilustrativa</span></div><label class="chart-period"><span class="label">Período</span><select data-period aria-label="Período do gráfico"><option value="semana" ${period === 'semana' ? 'selected' : ''}>Semana</option><option value="mes" ${period === 'mes' ? 'selected' : ''}>Mês</option></select></label></div><svg class="chart" viewBox="0 0 480 200" role="img" aria-label="Gráfico demonstrativo de trabalhos processados e novas entradas"><title>Série demonstrativa; sem dados reais</title>${[40,80,120,160].map((y,index) => `<path class="grid" d="M36 ${y}H450"/><text x="2" y="${y+4}">${120-index*40}</text>`).join('')}<polyline class="series" points="${points}"/><polyline class="series-two" points="${second}"/>${['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'].map((day,index) => `<text x="${32+index*65}" y="190">${day}</text>`).join('')}</svg><div class="chart-legend"><span>Processados</span><span>Novas entradas</span></div></section><section class="panel"><h2>Distribuição por fila</h2><span class="sample-mark">Volumes demonstrativos</span><div class="queue-bars">${[['Lattes',72],['DGP',48],['ETL',28]].map(([label,value]) => `<div class="bar-row"><span>${label}</span><div class="bar-track"><div class="bar-fill" style="transform:scaleX(${dataset === 'empty' ? 0 : value/100})"></div></div><span>${dataset === 'empty' ? 0 : value}</span></div>`).join('')}</div></section></div>`
}
function dashboard() {
 const total = dataset === 'empty' ? 0 : dataset === 'one' ? 1 : dataset === 'worst' ? 1284902 : 1248
 return `${title('Visão geral', 'Acompanhe a coleta e o processamento do acervo.', go('admin-filas','Gerenciar filas','button'))}<div class="stat-row">${[['Processados',total,'No período selecionado'],['Em execução',activeNames().length,'Trabalhos demonstrativos'],['Aguardando',dataset === 'empty' ? 0 : 86,'Próximos da fila'],['Com falha',dataset === 'empty' ? 0 : 3,'Revisão necessária']].map(([label,value,note]) => `<div class="stat"><span>${label}</span><strong>${number.format(value)}</strong><small>${note}</small></div>`).join('')}</div>${charts()}<section class="panel"><div class="section-heading"><div><h2>Trabalhos recentes</h2><span class="sample-mark">Demonstração de operação</span></div>${go('admin-filas','Ver todos','button secondary')}</div>${jobTable()}</section>`
}
function admin(id) {
 const content = id === 'admin-visao' ? dashboard() : id === 'admin-filas' ? `${title('Filas de processamento','Acompanhe os trabalhos e as etapas de execução.',button('Enfileirar'))}${charts()}<section class="panel"><div class="section-heading"><h2>Trabalhos</h2><span class="sample-mark">Dados de demonstração</span></div>${jobTable()}</section>` : adminContent(id)
 return `<div class="admin-layout"><aside class="admin-nav"><strong>ODA</strong><p class="nav-caption">Console de administração</p><button class="mobile-nav" aria-expanded="false" aria-controls="admin-navigation">Navegação <span aria-hidden="true">+</span></button><nav class="nav-items" id="admin-navigation" aria-label="Administração">${adminScreens.map(([key,name],index) => go(key,icon(index) + `<span>${name.replace('Administração: ','')}</span>`,key === id ? 'active' : '')).join('')}${go('inicio','Voltar ao portal')}</nav></aside><div class="admin-content"><div class="workspace-top"><span>Administração / ${escapeHtml(screens.find(([key]) => key === id)[1].replace('Administração: ',''))}</span><span>Ambiente de demonstração</span></div>${content}</div></div>`
}

function render(focusTarget) {
  screenSelect.value = currentScreen
  dataSelect.value = dataset
  preview.className = `preview direction-${direction}`
  for (const element of document.querySelectorAll('[data-direction]')) element.setAttribute('aria-pressed', String(element.dataset.direction === direction))
  if (currentScreen === 'inicio') preview.innerHTML = home()
  else if (['grupos', 'pesquisadores', 'producoes'].includes(currentScreen)) preview.innerHTML = directory(currentScreen)
  else if (['grupo', 'producao'].includes(currentScreen)) preview.innerHTML = detail(currentScreen)
  else if (currentScreen.startsWith('ia-')) preview.innerHTML = ai(currentScreen)
  else if (currentScreen.startsWith('docs-')) preview.innerHTML = docs(currentScreen)
  else if (currentScreen === 'sobre') preview.innerHTML = about()
  else if (currentScreen === 'admin-login') preview.innerHTML = adminLogin()
  else preview.innerHTML = admin(currentScreen)
  for(const table of preview.querySelectorAll('table')) {
    const labels = [...table.querySelectorAll('th')].map(cell => cell.textContent)
    for(const row of table.querySelectorAll('tbody tr')) [...row.children].forEach((cell,index) => { if(!cell.dataset.label) cell.dataset.label = labels[index] ?? '' })
  }
  if (focusTarget) { const target = preview.querySelector(focusTarget); if(target) { if(target.tagName === 'H1') target.tabIndex = -1; target.focus({preventScroll:true}) } }
  const url = new URL(location.href)
  url.searchParams.set('tela', currentScreen)
  url.searchParams.set('modelo', direction)
  url.searchParams.set('dados', dataset)
  url.searchParams.set('registro', String(selectedRecord))
  history.replaceState(null, '', url)
  if (direction === 'convergencia' && !convergenceIntroduced && typeof window.matchMedia === 'function') {
    convergenceIntroduced = true
    const target = preview.querySelector('.page-title, .detail-hero, .gateway')
    if (target?.animate && document.body.dataset.input !== 'keyboard' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const tokens = getComputedStyle(target)
      target.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'translateY(0)'}], {duration:Number.parseFloat(tokens.getPropertyValue('--cg-intro-time')),easing:tokens.getPropertyValue('--ease-out').trim()})
    }
  }
}

screenSelect.addEventListener('change', () => { currentScreen = screenSelect.value; pageNumber = 1; render() })
dataSelect.addEventListener('change', () => { dataset = dataSelect.value; pageNumber = 1; render() })
document.querySelector('.direction-picker').addEventListener('click', (event) => {
  const element = event.target.closest('[data-direction]')
  if (element) { direction = element.dataset.direction; render() }
})
preview.addEventListener('click', async (event) => {
  const copy = event.target.closest('[data-copy]')
  if (copy) {
    const status = copy.closest('.metadata-item').querySelector('.copy-status')
    try { await navigator.clipboard.writeText(copy.dataset.copy); status.textContent = 'DOI copiado' }
    catch { status.textContent = 'Não foi possível copiar. Selecione o DOI para copiar manualmente.' }
    return
  }
  const mobile = event.target.closest('.mobile-nav')
  if (mobile) { const open = mobile.getAttribute('aria-expanded') !== 'true'; mobile.setAttribute('aria-expanded', String(open)); mobile.closest('.admin-nav').classList.toggle('is-open',open); return }
  const pager = event.target.closest('[data-page]')
  if (pager && !pager.disabled) { pageNumber += Number(pager.dataset.page); render('h1'); return }
  const element = event.target.closest('[data-screen]')
  if (element) { if(element.hasAttribute('data-record')) selectedRecord = Number(element.dataset.record); currentScreen = element.dataset.screen; pageNumber = 1; render('h1'); window.scrollTo({ top: 0 }) }
})
preview.addEventListener('change', (event) => {
 if(event.target.matches('[data-period]')) { period = event.target.value; render('[data-period]') }
 if(event.target.matches('[data-page-size]')) { pageSize = Number(event.target.value); pageNumber = 1; render('[data-page-size]') }
})
preview.addEventListener('input', (event) => {
 if(event.target.tagName === 'TEXTAREA') { event.target.style.height = 'auto'; event.target.style.height = `${event.target.scrollHeight}px` }
})
render()
