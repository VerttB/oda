import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import './visual-prototypes.css'

const models = [
  {
    id: 'indice',
    label: 'Índice editorial',
    note: 'A navegação vira o conteúdo principal.',
  },
  {
    id: 'atlas',
    label: 'Atlas de pesquisa',
    note: 'Uma abertura ampla conduz às três áreas.',
  },
  {
    id: 'catalogo',
    label: 'Catálogo de dados',
    note: 'Os destinos aparecem como registros organizados.',
  },
] as const

type ModelId = (typeof models)[number]['id']

export const Route = createFileRoute('/prototipos-visuais')({
  head: () => ({
    meta: [{ title: 'Modelos visuais | ODA' }],
  }),
  component: VisualPrototypesPage,
})

const destinations = [
  { title: 'Pesquisadores', href: '/pesquisadores', description: 'Currículos e trajetórias acadêmicas' },
  { title: 'Grupos de pesquisa', href: '/grupos', description: 'Instituições, áreas e linhas de pesquisa' },
  { title: 'Produções acadêmicas', href: '/producoes', description: 'Publicações do acervo integrado' },
] as const

function DestinationLinks({ compact = false }: { compact?: boolean }) {
  return (
    <nav className={compact ? 'vp-links vp-links-compact' : 'vp-links'} aria-label="Explorar o acervo">
      {destinations.map((destination, index) => (
        <Link
          className="vp-destination"
          key={destination.href}
          to={destination.href}
        >
          <span className="vp-destination-index" aria-hidden="true">0{index + 1}</span>
          <span className="vp-destination-copy">
            <span className="vp-destination-title">{destination.title}</span>
            <span className="vp-destination-description">{destination.description}</span>
          </span>
          <span className="vp-destination-action">Explorar</span>
        </Link>
      ))}
    </nav>
  )
}

function VisualPrototypesPage() {
  const [selected, setSelected] = useState<ModelId>('indice')

  return (
    <main className="vp-page">
      <div className="vp-shell">
        <header className="vp-heading">
          <h1>Modelos visuais para o ODA</h1>
          <p>Compare três maneiras de apresentar o mesmo acervo, com a identidade atual.</p>
        </header>

        <div className="vp-picker" role="group" aria-label="Escolha um modelo visual">
          {models.map((model) => (
            <button
              aria-pressed={selected === model.id}
              className="vp-choice"
              key={model.id}
              onClick={() => setSelected(model.id)}
              type="button"
            >
              <span className="vp-choice-name">{model.label}</span>
              <span className="vp-choice-note">{model.note}</span>
            </button>
          ))}
        </div>

        <section className={`vp-preview vp-preview-${selected}`} aria-label={`Prévia: ${models.find((model) => model.id === selected)?.label}`}>
          {selected === 'indice' && (
            <>
              <div className="vp-preview-topline"><span>Observatório de Dados Abertos</span><span>Pesquisa brasileira</span></div>
              <div className="vp-index-layout">
                <div className="vp-lead">
                  <h2>Acesso integrado ao Lattes e DGP</h2>
                  <p>Explore dados integrados de pesquisadores, grupos e produção acadêmica brasileira em um único ambiente.</p>
                </div>
                <DestinationLinks />
              </div>
            </>
          )}

          {selected === 'atlas' && (
            <>
              <div className="vp-preview-topline"><span>ODA</span><span>Explore o acervo</span></div>
              <div className="vp-atlas-layout">
                <div className="vp-lead">
                  <h2>Acesso integrado ao Lattes e DGP</h2>
                  <p>Explore dados integrados de pesquisadores, grupos e produção acadêmica brasileira em um único ambiente.</p>
                </div>
                <div className="vp-atlas-index"><DestinationLinks compact /></div>
              </div>
            </>
          )}

          {selected === 'catalogo' && (
            <>
              <div className="vp-preview-topline"><span>Observatório de Dados Abertos</span><span>Catálogo</span></div>
              <div className="vp-catalog-layout">
                <div className="vp-lead">
                  <h2>Acesso integrado ao Lattes e DGP</h2>
                  <p>Explore dados integrados de pesquisadores, grupos e produção acadêmica brasileira em um único ambiente.</p>
                </div>
                <DestinationLinks />
              </div>
            </>
          )}
        </section>

        <p className="vp-footnote">Protótipos de composição. Textos, cores, tipografia e destinos foram mantidos.</p>
      </div>
    </main>
  )
}
