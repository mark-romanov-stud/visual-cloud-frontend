import { fileURLToPath } from 'node:url'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import { createMockMiddleware } from './mock/server.mjs'

export default defineConfig(({ mode }) => ({
  esbuild: { jsx: 'automatic' },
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
  }] : [],
}))
