import { defineConfig } from 'vite'
import { createMockMiddleware } from './mock/server.mjs'

export default defineConfig(({ mode }) => ({
  esbuild: { jsx: 'automatic' },
  plugins: mode === 'mock' ? [{
    name: 'visual-cloud-mock-api',
    configureServer(server) {
      server.middlewares.use(createMockMiddleware())
    },
  }] : [],
}))
