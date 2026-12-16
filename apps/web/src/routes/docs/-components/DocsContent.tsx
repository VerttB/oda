import { PUBLIC_API_BASE_URL } from '#/api/config'
import { COMMON_FILTERS, ENDPOINT_GROUPS } from '#/api/docs-reference'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import {
  CheckCircle,
  Gauge,
  GraduationCap,
  Info,
  Key,
  ListTree,
  Send,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'
import { useState, type FC, type ReactNode } from 'react'
import { CodeSnippetBox } from './CodeSnippet'

const BASE_URL = PUBLIC_API_BASE_URL

const CURL_CODE = `curl -X GET "${BASE_URL}/pesquisadores?size=5" \\
  -H "Accept: application/json"`

const PYTHON_CODE = `import requests

url = "${BASE_URL}/grupos-pesquisa"
headers = {
    "Accept": "application/json"
}

response = requests.get(url, headers=headers)
data = response.json()
print(data)`

const RESPONSE_JSON = `{
  "data": [
    {
      "id": "44521000-0000-4000-8000-000000000001",
      "nome": "Laboratório de Inteligência Artificial Aplicada",
      "instituicoes": [],
      "uf": "SP"
    }
  ],
  "meta": {
    "page": 1,
    "size": 30,
    "totalItems": 1,
    "totalPages": 1
  }
}`

function DocsPageShell({
  children,
  description,
  eyebrow,
  title,
}: {
  children: ReactNode
  description: string
  eyebrow: string
  title: string
}) {
  return (
    <div id="docs-content-wrapper" className="max-w-4xl flex-1 space-y-8">
      <section>
        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-primary">
          {eyebrow}
        </p>
        <h1 className="mb-3 text-3xl font-semibold tracking-tight text-secondary md:text-5xl">
          {title}
        </h1>
        <p className="text-base leading-relaxed text-muted-foreground md:text-lg">
          {description}
        </p>
      </section>
      {children}
    </div>
  )
}

export const GeneralDocsContent: FC = () => {
  const [testEndpoint, setTestEndpoint] = useState('/grupos-pesquisa?size=5')
  const [testResult, setTestResult] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const runTestQuery = async () => {
    setLoading(true)
    setTestResult(null)

    try {
      const normalizedEndpoint = testEndpoint.startsWith('/')
        ? testEndpoint
        : `/${testEndpoint}`
      const response = await fetch(`${BASE_URL}${normalizedEndpoint}`, {
        headers: { Accept: 'application/json' },
      })
      const contentType = response.headers.get('content-type')
      const body = contentType?.includes('application/json')
        ? await response.json()
        : await response.text()

      setTestResult(
        JSON.stringify({ status: response.status, resposta: body }, null, 2),
      )
    } catch (error) {
      setTestResult(
        JSON.stringify(
          {
            erro:
              error instanceof Error
                ? error.message
                : 'Não foi possível executar a requisição.',
          },
          null,
          2,
        ),
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <DocsPageShell
      eyebrow="Geral"
      title="Documentação da API ODA"
      description="A API do Observatório de Dados Abertos oferece endpoints JSON para consultar pesquisadores, grupos de pesquisa do DGP, produções acadêmicas e métricas agregadas."
    >
      <section className="space-y-6">
        <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-primary-50 p-4 md:flex-row md:items-center">
          <div className="flex items-center gap-2.5 font-mono text-sm text-primary">
            <Info className="h-5 w-5 shrink-0 text-primary" />
            <span className="font-semibold text-secondary">URL base:</span>
            <span className="rounded border border-border bg-white/80 px-2.5 py-1 text-xs md:text-sm">
              {BASE_URL}
            </span>
          </div>
          <span className="w-fit shrink-0 rounded bg-accent/10 px-2 py-0.5 font-mono text-[11px] font-medium text-accent">
            v1 ativa
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-border bg-surface-card p-5">
            <div className="mb-3 flex items-center gap-2 text-primary">
              <Key className="h-5 w-5" />
              <h2 className="text-lg font-semibold text-secondary">
                Autenticação
              </h2>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              As consultas públicas podem ser feitas sem autenticação. Para
              autenticar-se como administrador, obtenha um JWT em /auth/login
              e envie-o no cabeçalho Authorization.
            </p>
            <div className="mt-4 rounded-lg border border-slate-700 bg-secondary p-3 font-mono text-xs text-slate-100">
              Authorization: Bearer SEU_JWT
            </div>
          </div>

          <div className="rounded-lg border border-border bg-surface-card p-5">
            <div className="mb-3 flex items-center gap-2 text-primary">
              <Gauge className="h-5 w-5" />
              <h2 className="text-lg font-semibold text-secondary">
                Limites de uso
              </h2>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Visitantes podem fazer duas requisições por minuto aos recursos
              de IA. Administradores autenticados não têm esse limite.
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center gap-2 text-primary">
          <GraduationCap className="h-6 w-6" />
          <h2 className="text-2xl font-semibold tracking-tight text-secondary">
            Currículos, grupos e produções
          </h2>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground md:text-base">
          A API organiza a consulta em torno de pesquisadores, grupos de
          pesquisa, produções acadêmicas, instituições, áreas de conhecimento,
          linhas de pesquisa, UFs e métricas consolidadas.
        </p>
      </section>

      <section className="space-y-6 pt-2">
        <div className="border-b border-border pb-2">
          <h2 className="text-xl font-semibold text-secondary">
            Exemplos de implementação
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-6">
          <CodeSnippetBox
            title="Autenticação com cURL"
            language="bash"
            code={CURL_CODE}
            onTryItOut={runTestQuery}
          />
          <CodeSnippetBox
            title="Python - buscar grupos de pesquisa"
            language="python"
            code={PYTHON_CODE}
            onTryItOut={runTestQuery}
          />
          <CodeSnippetBox
            title="Resposta: grupo DGP (200 OK)"
            language="json"
            code={RESPONSE_JSON}
          />
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-border bg-surface-card p-6 shadow-md">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-accent" />
            <h2 className="font-semibold text-secondary">Playground da API</h2>
          </div>
          <span className="rounded border border-border bg-surface-alt px-2 py-0.5 font-mono text-xs text-muted-foreground">
            Modo de teste
          </span>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="flex items-center rounded-lg border border-border bg-surface-alt px-3 font-mono text-xs text-muted-foreground">
            GET
          </div>
          <Input
            type="text"
            variant="filled"
            size="md"
            value={testEndpoint}
            onChange={(e) => setTestEndpoint(e.target.value)}
            className="flex-1 border-border bg-surface-alt font-mono focus:border-accent focus:ring-accent"
          />
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={runTestQuery}
            disabled={loading}
            className="text-xs uppercase tracking-wider hover:bg-slate-800"
          >
            {loading ? (
              <span className="animate-spin">⌛</span>
            ) : (
              <Send className="h-3.5 w-3.5 text-accent" />
            )}
            <span>Executar</span>
          </Button>
        </div>
        {testResult && (
          <div className="animate-in fade-in overflow-x-auto rounded-lg border border-slate-700 bg-surface-dark p-3 font-mono text-xs text-slate-200">
            <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-accent">
              <CheckCircle className="h-3 w-3" /> Resultado da requisição
            </div>
            <pre>{testResult}</pre>
          </div>
        )}
      </section>
    </DocsPageShell>
  )
}

export const EndpointsDocsContent: FC = () => (
  <DocsPageShell
    eyebrow="Referência da API"
    title="Endpoints"
    description="Rotas públicas da API v1 organizadas por recurso."
  >
    <div className="flex w-fit items-center gap-2 rounded border border-accent/20 bg-accent/10 px-2.5 py-1 text-xs font-semibold text-accent">
      <ListTree className="h-3.5 w-3.5" />
      <span>GET e POST</span>
    </div>
    <section className="space-y-5">
      {ENDPOINT_GROUPS.map((group) => (
        <div
          key={group.entity}
          className="rounded-lg border border-border bg-background p-4"
        >
          <div className="mb-3">
            <h2 className="text-base font-semibold text-secondary">
              {group.entity}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {group.description}
            </p>
          </div>
          <div className="divide-y divide-border-subtle overflow-hidden rounded-lg border border-border-subtle">
            {group.endpoints.map((endpoint) => (
              <div
                key={endpoint.path}
                className="grid gap-3 bg-background p-3 md:grid-cols-[minmax(260px,0.95fr)_1fr] md:items-center"
              >
                <div className="flex min-w-0 items-center gap-2 font-mono text-sm">
                  <span className="shrink-0 rounded bg-accent/15 px-2 py-0.5 text-[11px] font-bold text-accent">
                    {endpoint.method ?? 'GET'}
                  </span>
                  <span className="truncate font-semibold text-primary">
                    {endpoint.path}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {endpoint.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  </DocsPageShell>
)

export const FiltersDocsContent: FC = () => (
  <DocsPageShell
    eyebrow="Referência da API"
    title="Filtros"
    description="Referência dos filtros e parâmetros comuns utilizados pelas rotas de leitura. Consulte esta página para entender paginação, busca textual, busca semântica e identificadores reutilizados."
  >
    <div className="flex w-fit items-center gap-2 rounded border border-primary/20 bg-primary-50 px-2.5 py-1 text-xs font-semibold text-primary">
      <SlidersHorizontal className="h-3.5 w-3.5" />
      <span>Query e path params</span>
    </div>
    <section className="divide-y divide-border-subtle overflow-hidden rounded-lg border border-border-subtle bg-background">
      {COMMON_FILTERS.map((filter) => (
        <div
          key={filter.name}
          className="grid gap-3 p-4 md:grid-cols-[160px_1fr] md:items-start"
        >
          <div className="space-y-1">
            <code className="font-mono text-sm font-semibold text-primary">
              {filter.name}
            </code>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {filter.type}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-sm leading-relaxed text-secondary">
              {filter.description}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {filter.routes.map((route) => (
                <code
                  key={`${filter.name}-${route}`}
                  className="rounded border border-border-subtle bg-surface-alt px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                >
                  {route}
                </code>
              ))}
            </div>
          </div>
        </div>
      ))}
    </section>
  </DocsPageShell>
)

export const DocsContent = GeneralDocsContent
