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
let currentScreen = screens.some(([id]) => id === params.get('tela')) ? params.get('tela') : 'inicio'
let direction = ['clara', 'editorial', 'compacta'].includes(params.get('modelo')) ? params.get('modelo') : 'clara'
const preview = document.querySelector('#preview')
const screenSelect = document.querySelector('#screen-select')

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
const record = (name, summary, meta, destination) => `<article class="record"><h3>${destination ? go(destination, name, 'record-link') : name}</h3><p>${summary}</p><div class="record-meta">${meta.map((item) => `<span>${item}</span>`).join('')}</div></article>`
const tabs = (items, current) => `<nav class="tabs" aria-label="Seções">${items.map(([id, name]) => go(id, name, id === current ? 'active' : '')).join('')}</nav>`
const fields = (rows) => rows.map(([key, value]) => `<div class="definition"><strong>${key}</strong><span>${value}</span></div>`).join('')
const placeholder = (heading, content) => `<div class="empty"><h3>${heading}</h3><p>${content}</p></div>`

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
  return page(`${title(config.title, config.description)}<div class="split"><aside class="filters"><h2>Filtros</h2><label><span class="label">${config.search}</span><input placeholder="Digite para buscar"></label><label><span class="label">${config.extra}</span><select>${config.options}</select></label>${button('Mais filtros')}</aside><section class="results"><div class="section-heading"><h2>Resultados</h2><label class="small">Ordenar <select aria-label="Ordenar resultados"><option>Nome</option><option>Mais recentes</option></select></label></div><p class="small">Registros ilustrativos para comparação visual</p><div class="list">${config.rows.map((row) => record(...row)).join('')}</div></section></div>`)
}

function detail(kind) {
  if (kind === 'grupo') return page(`<div class="detail-hero"><span class="tag">Exemplo de grupo</span><h1>Grupo de pesquisa</h1><p class="subtitle">Descrição do grupo e de suas atividades de pesquisa.</p></div><div class="split"><aside class="panel"><h2>Vínculos</h2>${fields([['Instituição', 'Instituição de exemplo'], ['Localização', 'Estado e município'], ['Formação', 'Ano de formação']])}</aside><section class="stack"><div><h2>Sobre o grupo</h2><p class="subtitle">Repercussões e informações fornecidas pelo grupo.</p></div><div><h2>Linhas de pesquisa</h2><div class="list">${record('Linha de pesquisa (exemplo)', 'Objetivo e área de conhecimento.', ['Área de pesquisa'])}</div></div><div><h2>Integrantes</h2><div class="list">${record('Pesquisador (exemplo)', 'Liderança e participação no grupo.', ['Líder'])}</div></div></section></div>`)
  return page(`<div class="detail-hero"><span class="tag">Exemplo de produção</span><h1>Título da produção acadêmica</h1><p class="subtitle">Autores da publicação e informações sobre o veículo.</p></div><div class="split"><aside class="panel"><h2>Dados da publicação</h2>${fields([['Tipo', 'Artigo'], ['Ano', 'Ano de publicação'], ['Qualis', 'Classificação'], ['DOI', 'Identificador da publicação']])}</aside><section class="stack"><div><h2>Resumo</h2><p class="subtitle">O resumo da produção aparece neste espaço quando disponível.</p></div><div><h2>Autores</h2><div class="list">${record('Autor (exemplo)', 'Vínculo e informações do pesquisador.', ['Pesquisador'])}</div></div><div><h2>Palavras-chave</h2><p class="subtitle">Termos relacionados à produção.</p></div></section></div>`)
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

function admin(id) {
  return `<div class="admin-layout"><aside class="admin-nav"><strong>ODA Console</strong>${adminScreens.map(([key, name]) => go(key, name.replace('Administração: ', ''), key === id ? 'active' : '')).join('')}${go('inicio', 'Voltar ao portal')}</aside><div class="admin-content">${adminContent(id)}</div></div>`
}

function render() {
  screenSelect.value = currentScreen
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
  const url = new URL(location.href)
  url.searchParams.set('tela', currentScreen)
  url.searchParams.set('modelo', direction)
  history.replaceState(null, '', url)
}

screenSelect.addEventListener('change', () => { currentScreen = screenSelect.value; render() })
document.querySelector('.direction-picker').addEventListener('click', (event) => {
  const element = event.target.closest('[data-direction]')
  if (element) { direction = element.dataset.direction; render() }
})
preview.addEventListener('click', (event) => {
  const element = event.target.closest('[data-screen]')
  if (element) { currentScreen = element.dataset.screen; render(); window.scrollTo({ top: 0 }) }
})
render()
