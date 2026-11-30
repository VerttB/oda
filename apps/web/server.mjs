import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { fileURLToPath } from 'node:url'
import start from './dist/server/server.js'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))

const port = Number(process.env.PORT || 4000)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT deve ser uma porta válida entre 1 e 65535.')
}

const app = new Hono()
app.get('/healthz', (context) => context.json({ status: 'ok' }))
app.use(
  '/assets/*',
  serveStatic({
    root: './dist/client',
    onFound: (_path, context) => {
      context.header('Cache-Control', 'public, max-age=31536000, immutable')
    },
  }),
)
app.use('*', serveStatic({ root: './dist/client' }))
app.all('*', (context) => start.fetch(context.req.raw))

const server = serve({ fetch: app.fetch, hostname: '0.0.0.0', port }, () => {
  console.log(`[Web] Frontend disponível na porta ${port}.`)
})

const shutdown = () => {
  const deadline = setTimeout(() => process.exit(1), 25_000)
  deadline.unref()
  server.close((error) => {
    clearTimeout(deadline)
    process.exit(error ? 1 : 0)
  })
}

process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
