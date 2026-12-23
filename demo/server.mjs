import { createServer } from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMockMiddleware } from '../mock/server.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = resolve(root, 'dist-demo')
const port = Number(process.env.PORT ?? 8080)
const host = process.env.HOST ?? (process.env.RENDER ? '0.0.0.0' : '127.0.0.1')
const configuredOrigin = process.env.DEMO_PUBLIC_ORIGIN || process.env.RENDER_EXTERNAL_URL || `http://127.0.0.1:${port}`
const parsedOrigin = new URL(configuredOrigin)
if (!['http:', 'https:'].includes(parsedOrigin.protocol) || parsedOrigin.username || parsedOrigin.password ||
    parsedOrigin.pathname !== '/' || parsedOrigin.search || parsedOrigin.hash) throw new Error('DEMO_PUBLIC_ORIGIN must be an HTTP(S) origin without a path.')
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.')
if (!statSync(resolve(dist, 'index.html')).isFile()) throw new Error('Run npm run build:demo first.')
const publicOrigin = parsedOrigin.origin
const mock = createMockMiddleware({ publicDemo: true, publicOrigin })
const sampleFiles = new Set(['input-valid.csv', 'input-repeat.csv', 'input-empty-result.csv', 'input-invalid.csv'])
const contentType = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.csv': 'text/csv; charset=utf-8',
  '.webp': 'image/webp',
}
function plain(response, status, message) {
  response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(message)
}
function serveFile(request, response, file, headers = {}) {
  let stat
  try { stat = statSync(file) } catch { return false }
  if (!stat.isFile()) return false
  response.writeHead(200, {
    'Content-Type': contentType[extname(file)] ?? 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': file.startsWith(resolve(dist, 'assets') + sep) ? 'public, max-age=31536000, immutable' : 'no-store',
    ...headers,
  })
  if (request.method === 'HEAD') response.end()
  else createReadStream(file).on('error', () => response.destroy()).pipe(response)
  return true
}

const server = createServer((request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('X-Robots-Tag', 'noindex, nofollow')
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  let path
  try { path = decodeURIComponent(new URL(request.url ?? '/', publicOrigin).pathname) }
  catch { return plain(response, 400, 'Invalid URL') }
  if (path === '/healthz' && ['GET', 'HEAD'].includes(request.method)) return plain(response, 200, 'ok')
  if (path.startsWith('/api/v1/')) {
    response.setHeader('X-Accel-Buffering', 'no')
    return mock(request, response, () => plain(response, 404, 'API route not found'))
  }
  if (path.startsWith('/api/')) return plain(response, 404, 'API route not found')
  if (!['GET', 'HEAD'].includes(request.method)) return plain(response, 405, 'Method not allowed')
  if (path.startsWith('/demo-files/')) {
    const name = path.slice('/demo-files/'.length)
    if (!sampleFiles.has(name)) return plain(response, 404, 'Sample not found')
    return serveFile(request, response, resolve(root, 'fixtures', name), {
      'Content-Disposition': `attachment; filename="${name}"`,
    }) || plain(response, 404, 'Sample not found')
  }
  if (path.includes('\0') || path.includes('\\')) return plain(response, 400, 'Invalid URL')
  const file = resolve(dist, '.' + path)
  if (file !== dist && !file.startsWith(dist + sep)) return plain(response, 404, 'Not found')
  if (serveFile(request, response, file)) return
  // Only application routes receive SPA history fallback, never missing assets or arbitrary files.
  if (/^\/(?:$|login\/?$|register\/?$|research\/?$|history\/?$|workflows(?:\/[^.]*)?$|runs\/[^./]+\/?$)/.test(path)) {
    if (serveFile(request, response, resolve(dist, 'index.html'))) return
  }
  plain(response, 404, 'Not found')
})
server.requestTimeout = 30_000
server.headersTimeout = 10_000
server.maxHeadersCount = 100
server.listen(port, host, () => console.log(`Visual Cloud demo listening on ${host}:${port}; origin ${publicOrigin}`))
function shutdown() {
  server.close(() => process.exit(0))
  setTimeout(() => { server.closeAllConnections(); process.exit(0) }, 1000).unref()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
