import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_CONNECTED_DIST_ORIGIN
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/, 'Provide a local production preview URL.')
const fixtures = JSON.parse(await readFile(new URL('../../fixtures/ui-scenarios.json', import.meta.url), 'utf8'))
const session = fixtures.scenarios.find(scenario => scenario.id === 'session-active').response
const saved = fixtures.save_response

test('Connected production bundle opens an exact saved workflow, without demo routes or API mutations', async t => {
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })
  const requests = [], unexpected = [], scripts = [], errors = []
  const workflow = { ...saved.workflow, latest_version: saved.version }
  const version = { ...saved.version, graph: saved.graph, operations: fixtures.operations.items }
  const responses = new Map([
    ['/api/v1/auth/session', session],
    ['/api/v1/workflows', fixtures.workflows],
    ['/api/v1/workflows/' + workflow.id, workflow],
    ['/api/v1/workflow-versions/' + version.id, version],
    ['/api/v1/operations', fixtures.operations],
  ])
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url())
    if (url.origin !== origin || request.method() !== 'GET') {
      unexpected.push(request.method() + ' ' + url.origin + url.pathname)
      return route.abort()
    }
    if (!url.pathname.startsWith('/api/v1/')) return route.continue()
    requests.push(url.pathname)
    if (!responses.has(url.pathname)) {
      unexpected.push(url.pathname)
      return route.fulfill({ status: 404, json: { error: { code: 'RESOURCE_NOT_FOUND' } } })
    }
    return route.fulfill({ json: responses.get(url.pathname) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (response.request().resourceType() === 'script') scripts.push({ url: response.url(), status: response.status() })
  })
  const document = await page.goto(origin + '/workflows')
  assert.equal(document.status(), 200)
  const html = await document.text()
  assert.match(html, /\/assets\/[^"']+\.js/)
  assert.doesNotMatch(html, /@vite\/client|\/src\/main\.tsx/)
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
  assert.equal(await page.getByText('Local demo', { exact: true }).count(), 0)
  assert.equal(await page.getByRole('link', { name: 'History', exact: true }).count(), 0)
  await page.getByRole('button', { name: 'Open ' + workflow.name, exact: true }).click()
  const launch = origin + '/workflows/' + workflow.id + '/versions/' + version.id + '/launch'
  await page.waitForURL(launch)
  const summary = page.getByRole('region', { name: 'Saved workflow' })
  await summary.getByRole('heading', { name: workflow.name, exact: true }).waitFor()
  await summary.getByText('Saved version v' + version.version, { exact: false }).waitFor()
  assert.equal(await summary.getByRole('listitem').count(), version.graph.nodes.length)
  assert.ok(await page.getByRole('button', { name: 'Run workflow' }).isDisabled())
  await page.reload()
  await summary.getByRole('heading', { name: workflow.name, exact: true }).waitFor()
  assert.equal(page.url(), launch, 'Deep-link reload must serve SPA entry.')
  await page.goto(origin + '/history')
  await page.getByRole('heading', { name: 'Resource unavailable' }).waitFor()
  assert.ok(scripts.length >= 2 && scripts.every(script => script.status === 200 && new URL(script.url).pathname.startsWith('/assets/')), JSON.stringify(scripts))
  assert.ok(requests.includes('/api/v1/workflows/' + workflow.id))
  assert.ok(requests.includes('/api/v1/workflow-versions/' + version.id))
  assert.deepEqual(unexpected, [])
  assert.deepEqual(errors, [])
})
