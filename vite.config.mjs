import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import { createMockMiddleware } from './mock/server.mjs'

const demoSamples = ['input-valid.csv', 'input-repeat.csv', 'input-empty-result.csv', 'input-invalid.csv']
const demoSample = name => readFileSync(new URL('./fixtures/' + name, import.meta.url))

export default defineConfig(({ mode }) => ({
  esbuild: { jsx: 'automatic' },
  build: {
    rolldownOptions: {
      onLog(level, log, handler) {
        // Client-rendered SPA: bundling server/client and compiler directives in
        // prebuilt dependencies does not require preserving those directives.
        const source = log.id ?? log.message
        const clientDependency = /node_modules[\\/](?:@mui[\\/]|@xyflow[\\/]react[\\/]|lucide-react[\\/])/
        const compilerRuntime = /node_modules[\\/]react-compiler-runtime[\\/]/
        const knownDirective = (log.message.includes('"use client"') && clientDependency.test(source))
          || (log.message.includes('"use no memo"') && compilerRuntime.test(source))
        if (level === 'warn' && log.code === 'MODULE_LEVEL_DIRECTIVE' && knownDirective) return
        handler(level, log)
      },
    },
  },
  server: mode === 'mock' ? {
    fs: {
      allow: [
        searchForWorkspaceRoot(process.cwd()),
        ...['ui-scenarios.json', 'be11-csv-observed.json'].map(name =>
          fileURLToPath(new URL('./fixtures/' + name, import.meta.url))),
      ],
    },
  } : undefined,
  plugins: mode === 'mock' ? [{
    name: 'visual-cloud-mock-api',
    configureServer(server) {
      server.middlewares.use(createMockMiddleware())
    },
  }] : mode === 'static-demo' ? [{
    name: 'visual-cloud-static-demo-assets',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const name = request.url?.split('?')[0]?.replace(/^\/demo-files\//, '')
        if (request.method !== 'GET' || !request.url?.startsWith('/demo-files/') || !demoSamples.includes(name)) return next()
        response.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8' })
        response.end(demoSample(name))
      })
    },
    generateBundle() {
      for (const name of demoSamples) {
        this.emitFile({ type: 'asset', fileName: 'demo-files/' + name,
          source: demoSample(name) })
      }
      this.emitFile({ type: 'asset', fileName: '_redirects', source: '/* /index.html 200\n' })
    },
  }] : [],
}))
