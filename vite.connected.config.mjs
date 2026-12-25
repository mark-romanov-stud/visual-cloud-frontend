import { defineConfig, mergeConfig } from 'vite'
import baseConfig from './vite.config.mjs'

// The deployed reverse proxy must expose the SPA and /api/v1 on one HTTPS origin.
const define = Object.fromEntries(
  ['AUTH', 'WORKFLOWS', 'UPLOADS', 'RUNS'].map(service => [
    `import.meta.env.VITE_${service}_ORIGIN`,
    JSON.stringify(''),
  ]),
)

export default defineConfig(async env => mergeConfig(
  typeof baseConfig === 'function' ? await baseConfig(env) : baseConfig,
  { define },
))
