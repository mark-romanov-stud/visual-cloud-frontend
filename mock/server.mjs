import { readFileSync } from 'node:fs'
import { createMockEngine } from './engine.mjs'

const fixtures = JSON.parse(readFileSync(new URL('../fixtures/ui-scenarios.json', import.meta.url), 'utf8'))
const fixtureOutputBytes = readFileSync(new URL('../fixtures/expected-output.csv', import.meta.url))

// Keep the Node/Vite middleware interface while sharing the business engine with the static demo.
export function createMockMiddleware(options = {}) {
  return createMockEngine({ fixtures, fixtureOutputBytes, ...options })
}
