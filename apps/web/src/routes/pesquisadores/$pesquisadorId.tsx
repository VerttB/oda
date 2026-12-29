import {
  getResearcherDetail,
  getResearcherProfileMetrics,
  researcherDetailQueryKey,
  researcherMetricsQueryKey,
} from '#/api/pesquisadores'
import { Button } from '#/components/ui/button'
import { ResearcherProfilePage } from '#/components/researchers/researcher-profile-page'
import { createFileRoute, Link } from '@tanstack/react-router'

export const Route = createFileRoute('/pesquisadores/$pesquisadorId')({
  loader: async ({ context, params }) => {
    const researcherId = params.pesquisadorId
    const [profile, metrics] = await Promise.all([
      context.queryClient.ensureQueryData({
        queryKey: researcherDetailQueryKey(researcherId),
        queryFn: () => getResearcherDetail(researcherId),
        staleTime: 'static',
      }),
      context.queryClient.ensureQueryData({
        queryKey: researcherMetricsQueryKey(researcherId),
        queryFn: async () => {
          try {
            return await getResearcherProfileMetrics(researcherId)
          } catch {
            return null
          }
        },
        staleTime: 'static',
      }),
    ])

    return { profile, metrics }
  },
  pendingComponent: ResearcherProfilePending,
  errorComponent: ({ error, reset }) => (
    <ResearcherProfileError error={error} onRetry={reset} />
  ),
  component: ResearcherProfileRoute,
})

function ResearcherProfileRoute() {
  const { profile, metrics } = Route.useLoaderData()

  return <ResearcherProfilePage key={profile.researcher.id} profile={profile} metrics={metrics} />
}

function ResearcherProfilePending() {
  return (
    <main className="min-h-[70vh] bg-background pt-28">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 md:px-10">
        <div className="h-64 animate-pulse rounded-2xl bg-surface" />
        <div className="grid gap-6 md:grid-cols-2">
          <div className="h-72 animate-pulse rounded-2xl bg-surface" />
          <div className="h-72 animate-pulse rounded-2xl bg-surface" />
        </div>
      </div>
    </main>
  )
}

function ResearcherProfileError({
  error,
  onRetry,
}: {
  error: unknown
  onRetry: () => void
}) {
  return (
    <main className="min-h-[70vh] bg-background pt-28">
      <section className="mx-auto max-w-[780px] px-4 py-16 text-center md:px-10">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-primary">
          Perfil indisponível
        </p>
        <h1 className="mb-4 text-3xl font-semibold tracking-tight text-secondary">
          Não foi possível carregar este pesquisador.
        </h1>
        <p className="mb-6 text-sm leading-relaxed text-muted-foreground">
          {error instanceof Error
            ? error.message
            : 'A API retornou uma resposta inesperada.'}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Button type="button" onClick={onRetry} size="lg">
            Tentar novamente
          </Button>
          <Button asChild type="button" variant="outline" size="lg">
            <Link to="/pesquisadores">Voltar à listagem</Link>
          </Button>
        </div>
      </section>
    </main>
  )
}
