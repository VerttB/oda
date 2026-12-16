import type {
  ResearcherProfile,
  ResearcherProfileMetrics,
} from '#/api/pesquisadores'
import { Button } from '#/components/ui/button'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  ExternalLink,
  FileText,
  GraduationCap,
  Landmark,
  Microscope,
  Users,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'

function getDegreeLabel(value?: string | null) {
  switch (value) {
    case 'GRADUACAO':
      return 'Graduação'
    case 'ESPECIALIZACAO':
      return 'Especialização'
    case 'MESTRADO':
      return 'Mestrado'
    case 'DOUTORADO':
      return 'Doutorado'
    case 'OUTRO':
      return 'Outra formação'
    default:
      return 'Formação não informada'
  }
}

function getTypeLabel(value?: string | null) {
  switch (value) {
    case 'PESQUISADOR':
      return 'Pesquisador'
    case 'ESTUDANTE':
      return 'Estudante'
    case 'TECNICO':
      return 'Técnico'
    case 'COLABORADOR_ESTRANGEIRO':
      return 'Colaborador estrangeiro'
    default:
      return 'Tipo não informado'
  }
}

function getAreaTypeLabel(value?: string | null) {
  switch (value) {
    case 'GRANDE_AREA':
      return 'Grande área'
    case 'AREA':
      return 'Área'
    case 'SUBAREA':
      return 'Subárea'
    case 'TOPICO':
      return 'Tópico'
    default:
      return 'Área de conhecimento'
  }
}

function getGroupStatusLabel(value: string) {
  switch (value) {
    case 'CERTIFICADO':
      return 'Certificado'
    case 'EM_PREENCHIMENTO':
      return 'Em preenchimento'
    case 'EXCLUIDO':
      return 'Excluído'
    case 'AGUARDANDO_CERTIFICACAO':
      return 'Aguardando certificação'
    default:
      return value.replaceAll('_', ' ').toLowerCase()
  }
}

function researcherExternalLinks(profile: ResearcherProfile) {
  const { lattesId, orcidId, openAlexId } = profile.researcher
  const lattesUrl = /^\d{16}$/.test(lattesId)
    ? `https://lattes.cnpq.br/${lattesId}`
    : null
  const orcidUrl = orcidId
    ? /^https?:\/\//i.test(orcidId)
      ? orcidId
      : `https://orcid.org/${encodeURIComponent(orcidId)}`
    : null
  const openAlexUrl = openAlexId
    ? /^https?:\/\//i.test(openAlexId)
      ? openAlexId
      : `https://openalex.org/${encodeURIComponent(openAlexId)}`
    : null

  return [
    { label: 'Currículo Lattes', href: lattesUrl },
    { label: 'ORCID', href: orcidUrl },
    { label: 'OpenAlex', href: openAlexUrl },
  ].filter((item): item is { label: string; href: string } =>
    Boolean(item.href),
  )
}

function metricValue(
  metrics: ResearcherProfileMetrics | null,
  key: keyof ResearcherProfileMetrics['totais'],
  fallback: number | null,
) {
  const value = metrics?.totais[key] ?? fallback

  return value === null ? '—' : value.toLocaleString('pt-BR')
}

export function ResearcherProfilePage({
  profile,
  metrics,
}: {
  profile: ResearcherProfile
  metrics: ResearcherProfileMetrics | null
}) {
  const { researcher } = profile
  const sortedProductions = [...profile.productions].sort((left, right) => {
    const leftYear = typeof left.year === 'number' ? left.year : 0
    const rightYear = typeof right.year === 'number' ? right.year : 0
    return (
      rightYear - leftYear || left.title.localeCompare(right.title, 'pt-BR')
    )
  })
  const latestProductions = sortedProductions.slice(0, 10)
  const externalLinks = researcherExternalLinks(profile)
  const initials =
    researcher.initials || researcher.name.slice(0, 2).toUpperCase()

  return (
    <div className="min-h-screen bg-background pt-20 md:pt-20">
      <section className="bg-secondary px-4 pb-10 pt-8 text-white md:px-10 md:pb-12">
        <div className="mx-auto max-w-7xl">
          <Button
            asChild
            type="button"
            variant="ghost"
            size="sm"
            className="mb-7 text-white/80 hover:bg-white/10 hover:text-white"
          >
            <Link to="/pesquisadores">
              <ArrowLeft className="h-4 w-4" />
              Pesquisadores
            </Link>
          </Button>

          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            <ResearcherProfileAvatar
              src={researcher.avatar}
              name={researcher.name}
              initials={initials}
            />

            <div className="min-w-0 flex-1">
              <div className="mb-3 flex flex-wrap gap-2">
                <span className="rounded border border-white/15 bg-white/10 px-2.5 py-1 text-xs font-medium text-white/90">
                  {getTypeLabel(researcher.title)}
                </span>
                <span className="rounded border border-white/15 bg-white/10 px-2.5 py-1 text-xs font-medium text-white/90">
                  {getDegreeLabel(researcher.degree)}
                </span>
              </div>
              <h1 className="break-words text-3xl font-semibold tracking-tight md:text-5xl">
                {researcher.name}
              </h1>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-white/75">
                {researcher.hIndex > 0 && (
                  <span>Índice h {researcher.hIndex}</span>
                )}
                {researcher.productionsCount &&
                researcher.productionsCount > 0 ? (
                  <span>Índice i10 {researcher.productionsCount}</span>
                ) : null}
                {metrics?.cobertura.producoesComDoiPercentual != null && (
                  <span>
                    {metrics.cobertura.producoesComDoiPercentual.toLocaleString(
                      'pt-BR',
                      { maximumFractionDigits: 1 },
                    )}
                    % das produções com DOI
                  </span>
                )}
              </div>
              {externalLinks.length > 0 && (
                <div className="mt-5 flex flex-wrap gap-2">
                  {externalLinks.map((link) => (
                    <a
                      key={link.label}
                      href={link.href}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-9 items-center gap-2 rounded-md border border-white/20 bg-white/10 px-3 text-xs font-medium text-white transition-colors hover:bg-white/20"
                    >
                      {link.label}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="mt-9 grid grid-cols-2 gap-3 border-t border-white/15 pt-6 sm:grid-cols-4">
            <ProfileMetric
              icon={<BookOpen className="h-4 w-4" />}
              label="Produções"
              value={metricValue(
                metrics,
                'producoes',
                profile.productions.length,
              )}
            />
            <ProfileMetric
              icon={<Users className="h-4 w-4" />}
              label="Grupos"
              value={metricValue(metrics, 'grupos', profile.groups.length)}
            />
            <ProfileMetric
              icon={<Microscope className="h-4 w-4" />}
              label="Linhas de pesquisa"
              value={metricValue(metrics, 'linhasPesquisa', null)}
            />
            <ProfileMetric
              icon={<GraduationCap className="h-4 w-4" />}
              label="Áreas de conhecimento"
              value={metricValue(
                metrics,
                'areasConhecimento',
                profile.areas.length,
              )}
            />
          </div>
        </div>
      </section>

      <main className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-9 md:grid-cols-12 md:px-10 md:py-12">
        <section className="space-y-4 md:col-span-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                Trajetória acadêmica
              </p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-secondary">
                Produções acadêmicas
              </h2>
            </div>
            {profile.productions.length > 0 && (
              <Button asChild type="button" variant="outline" size="sm">
                <Link
                  to="/producoes"
                  search={{ pesquisadorId: researcher.id, page: 1 }}
                >
                  Ver todas
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
              </Button>
            )}
          </div>

          <div className="divide-y divide-border-subtle overflow-hidden rounded-xl border border-border-subtle bg-surface">
            {latestProductions.length > 0 ? (
              latestProductions.map((production) => (
                <article
                  key={production.id}
                  className="flex min-w-0 items-start gap-3 p-4 md:p-5"
                >
                  <FileText className="mt-1 h-4 w-4 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span className="rounded bg-background px-2 py-0.5 font-medium text-secondary">
                        {production.type}
                      </span>
                      <span>{production.year}</span>
                      {production.qualis && (
                        <span>Qualis {production.qualis}</span>
                      )}
                    </div>
                    <Link
                      to="/producoes/$producaoId"
                      params={{ producaoId: production.id }}
                      className="break-words text-sm font-semibold leading-relaxed text-primary hover:text-primary-hover hover:underline"
                    >
                      {production.title}
                    </Link>
                    {production.venue && (
                      <p className="mt-1 break-words text-xs text-muted-foreground">
                        {production.venue}
                      </p>
                    )}
                  </div>
                </article>
              ))
            ) : (
              <EmptySection>
                Nenhuma produção foi vinculada a este pesquisador.
              </EmptySection>
            )}
          </div>
          {sortedProductions.length > latestProductions.length && (
            <p className="text-right text-xs text-muted-foreground">
              Exibindo {latestProductions.length} de{' '}
              {sortedProductions.length.toLocaleString('pt-BR')} produções.
            </p>
          )}
        </section>

        <aside className="space-y-8 md:col-span-4">
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              <h2 className="text-xl font-semibold tracking-tight text-secondary">
                Grupos de pesquisa
              </h2>
            </div>
            <div className="space-y-3">
              {profile.groups.length > 0 ? (
                profile.groups.map((group) => (
                  <Link
                    key={group.id}
                    to="/grupos/$grupoId"
                    params={{ grupoId: group.id }}
                    className="block rounded-xl border border-border-subtle bg-surface p-4 transition-colors hover:border-primary/40 hover:bg-surface-hover"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-primary">
                        {group.eLider ? 'Liderança' : 'Membro'}
                      </span>
                      <span className="text-muted-foreground">·</span>
                      <span className="text-xs text-muted-foreground">
                        {getGroupStatusLabel(group.situacao)}
                      </span>
                    </div>
                    <h3 className="mt-2 break-words text-sm font-semibold leading-snug text-secondary">
                      {group.nome}
                    </h3>
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {group.anoFormacao && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="h-3.5 w-3.5" />
                          Desde {group.anoFormacao}
                        </span>
                      )}
                      {(group.cidade || group.uf) && (
                        <span className="inline-flex items-center gap-1">
                          <Landmark className="h-3.5 w-3.5" />
                          {[group.cidade, group.uf].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </div>
                  </Link>
                ))
              ) : (
                <EmptySection>Nenhum grupo de pesquisa informado.</EmptySection>
              )}
            </div>
          </section>

          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <GraduationCap className="h-5 w-5 text-primary" />
              <h2 className="text-xl font-semibold tracking-tight text-secondary">
                Áreas de conhecimento
              </h2>
            </div>
            <div className="rounded-xl border border-border-subtle bg-surface p-4">
              {profile.areas.length > 0 ? (
                <ul className="space-y-3">
                  {profile.areas.map((area) => (
                    <li
                      key={area.id}
                      className="border-b border-border-subtle pb-3 last:border-0 last:pb-0"
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {getAreaTypeLabel(area.tipo)}
                      </span>
                      <p className="mt-0.5 break-words text-sm font-medium text-secondary">
                        {area.nome}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Nenhuma área de conhecimento informada.
                </p>
              )}
            </div>
          </section>
        </aside>
      </main>
    </div>
  )
}

function ProfileMetric({
  icon,
  label,
  value,
}: {
  icon: ReactNode
  label: string
  value: string
}) {
  return (
    <div className="min-w-0 rounded-lg border border-white/10 bg-white/5 px-3 py-3 md:px-4">
      <div className="flex items-center gap-2 text-xs text-white/70">
        {icon}
        <span>{label}</span>
      </div>
      <p className="mt-2 text-xl font-bold text-white md:text-2xl">{value}</p>
    </div>
  )
}

function EmptySection({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-border-subtle bg-surface p-5 text-sm text-muted-foreground">
      {children}
    </p>
  )
}

function ResearcherProfileAvatar({
  src,
  name,
  initials,
}: {
  src?: string
  name: string
  initials: string
}) {
  const [failed, setFailed] = useState(false)

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={`Foto de ${name}`}
        onError={() => setFailed(true)}
        className="h-24 w-24 shrink-0 rounded-full border-4 border-white/15 bg-white/10 object-cover md:h-32 md:w-32"
      />
    )
  }

  return (
    <div
      role="img"
      aria-label={`Iniciais de ${name}`}
      className="flex h-24 w-24 shrink-0 items-center justify-center rounded-full border-4 border-white/15 bg-white/10 text-2xl font-bold md:h-32 md:w-32 md:text-3xl"
    >
      {initials}
    </div>
  )
}
