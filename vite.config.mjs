import { fileURLToPath } from 'node:url'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import { createMockMiddleware } from './mock/server.mjs'

export default defineConfig(({ mode }) => ({
  // Do not share optimized dependency state between mock and HTTP developers/tests.
  cacheDir: `node_modules/.vite/${mode}`,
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
  server: mode === 'mock' || mode === 'mock-parity' ? {
    fs: {
      allow: [
        searchForWorkspaceRoot(process.cwd()),
        ...['ui-scenarios.json', 'be11-csv-observed.json'].map(name =>
          fileURLToPath(new URL('./fixtures/' + name, import.meta.url))),
      ],
    },
  } : undefined,
  plugins: mode === 'mock' || mode === 'mock-parity' ? [{
    name: 'visual-cloud-mock-api',
    configureServer(server) {
      server.middlewares.use(createMockMiddleware({ connectedParity: mode === 'mock-parity' }))
    },
  }] : [],
}))
