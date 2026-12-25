import { defineConfig, mergeConfig } from 'vite'
import baseConfig from './vite.config.mjs'

const stagingOrigin = 'https://staging.synfold.net'
const local = new URL('http://127.0.0.1:5173')
const relativeApiOrigins = Object.fromEntries(
  ['AUTH', 'WORKFLOWS', 'UPLOADS', 'RUNS'].map(service => [
    `import.meta.env.VITE_${service}_ORIGIN`,
    JSON.stringify(''),
  ]),
)

export default defineConfig(async env => mergeConfig(
  typeof baseConfig === 'function' ? await baseConfig(env) : baseConfig,
  {
    define: relativeApiOrigins,
    cacheDir: 'node_modules/.vite/staging',
    server: {
      host: local.hostname,
      port: Number(local.port),
      strictPort: true,
      cors: false,
      proxy: {
        '^/api/v1(?:/|$)': {
          target: stagingOrigin,
          changeOrigin: true,
          secure: true,
          bypass(request, response) {
            const origin = request.headers.origin
            if (request.headers.host !== local.host || (origin && origin !== local.origin)) {
              response.writeHead(403)
              response.end('Invalid development origin')
              return request.url
            }
          },
          configure(proxy) {
            proxy.on('proxyReq', (upstream, request) => {
              if (request.headers.origin === local.origin) upstream.setHeader('Origin', stagingOrigin)
            })
          },
        },
      },
    },
  },
))
