import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_MOCK_PARITY_URL ?? process.env.VCP_HTTP_TEST_URL ?? process.env.VCP_TEST_URL
if (origin && !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname)) {
  throw new Error('Rate-limit feedback checks require a loopback mock URL')
}
const options = { skip: !origin, timeout: 30_000 }
let browser
before(async () => { if (origin) browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })
const button = (page, name) => page.getByRole('button', { name, exact: true })
const path = value => origin + '/api/v1' + value

async function ready(page, name) {
  await page.waitForFunction(label => [...document.querySelectorAll('button')].some(
    item => item.textContent.trim() === label && !item.disabled,
  ), name)
}

/** Both allowed header forms describe a deadline at least two seconds ahead. */
function throttle(route, date = false) {
  const retryAfter = date ? new Date(Math.ceil((Date.now() + 2000) / 1000) * 1000).toUTCString() : '2'
  return route.fulfill({ status: 429, headers: { 'Retry-After': retryAfter }, json: { error: {
    code: 'RATE_LIMITED', message: 'Please wait before retrying.', field_errors: [], retryable: true,
  } } })
}

async function fixture(t) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  t.after(() => context.close())
  const external = [], errors = []
  await context.route('**/*', route => {
    const requestOrigin = new URL(route.request().url()).origin
    if (requestOrigin !== origin) { external.push(requestOrigin); return route.abort() }
    return route.continue()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', error => errors.push(String(error)))
  t.after(() => {
    assert.deepEqual(external, [], 'Browser requests stay on the loopback mock server')
    assert.deepEqual(errors, [], 'No browser JavaScript errors')
  })
  const login = await page.request.post(path('/auth/login'), {
    headers: { origin }, data: { email: 'demo@example.test', password: 'demo-password' },
  })
  assert.equal(login.status(), 200)
  const operations = await (await page.request.get(path('/operations'))).json()
  const operation = operations.items.find(item => item.code === 'export')
  assert.ok(operation)
  const response = await page.request.post(path('/workflows'), { headers: { origin }, data: {
    request_key: randomUUID(), name: 'Rate-limit feedback ' + randomUUID().slice(0, 8),
    graph: { nodes: [{ client_id: 'export', operation_version_id: operation.id, title: 'Export',
      parameters: { delimiter: ',' }, position_x: 0, position_y: 0 }], edges: [] },
  } })
  assert.equal(response.status(), 201)
  const { workflow, version } = await response.json()
  async function launch() {
    await page.goto(origin + `/workflows/${workflow.id}/versions/${version.id}/launch`)
    await page.getByRole('heading', { name: 'Input file', exact: true }).waitFor()
  }
  return { page, workflow, version, launch }
}

function assertWaited(since) {
  assert.ok(Date.now() - since >= 1950, 'No follow-up request before the exposed Retry-After deadline')
}

function uploadKey(request) {
  return /name="upload_request_key"\r?\n\r?\n([^\r\n]+)/.exec(request.postData() ?? '')?.[1]
}

test('429 · Save waits, reconciles and retries the original key', options, async t => {
  const { page, workflow } = await fixture(t)
  await page.goto(origin + '/workflows/' + workflow.id + '/edit')
  await button(page, 'Configure Export').click()
  await page.getByLabel('Display name', { exact: true }).fill('Export checked')
  await button(page, 'Done').click()
  const keys = [], lookups = []
  let pausedAt
  await page.route(path('/workflows/' + workflow.id + '/versions'), route => {
    keys.push(route.request().postDataJSON().request_key)
    if (keys.length === 1) { pausedAt = Date.now(); return throttle(route) }
    assertWaited(pausedAt)
    return route.continue()
  })
  await page.route(path('/workflow-saves/*'), route => {
    assertWaited(pausedAt)
    lookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    return route.continue()
  })
  const save = button(page, 'Save')
  await save.click()
  await page.getByRole('alert').filter({ hasText: 'Try again after' }).waitFor()
  assert.equal(await save.isDisabled(), true)
  assert.deepEqual(lookups, [])
  await ready(page, 'Save')
  await save.click()
  await page.waitForURL(/\/workflows$/)
  assert.equal(keys.length, 2)
  assert.equal(keys[0], keys[1])
  assert.deepEqual(lookups, [keys[0]])
})

test('429 · saved-workflow Retry honors an HTTP-date header', options, async t => {
  const { page, workflow, version } = await fixture(t)
  let requests = 0, pausedAt
  await page.route(path('/workflows/' + workflow.id), route => {
    if (++requests === 1) { pausedAt = Date.now(); return throttle(route, true) }
    assertWaited(pausedAt)
    return route.continue()
  })
  await page.goto(origin + `/workflows/${workflow.id}/versions/${version.id}/launch`)
  const retry = button(page, 'Retry')
  await retry.waitFor()
  assert.equal(await retry.isDisabled(), true)
  await ready(page, 'Retry')
  await retry.click()
  await page.getByRole('heading', { name: 'Input file', exact: true }).waitFor()
  assert.equal(requests, 2)
})

test('429 · upload recovery waits and retains its upload request key', options, async t => {
  const { page, launch } = await fixture(t)
  await launch()
  const keys = []
  let pausedAt, lookups = 0
  await page.route(path('/uploads'), route => {
    keys.push(uploadKey(route.request()))
    if (keys.length === 1 || keys.length === 3) { pausedAt = Date.now(); return throttle(route) }
    assertWaited(pausedAt)
    return route.continue()
  })
  await page.route(path('/uploads/by-request/*'), route => {
    lookups++
    assertWaited(pausedAt)
    return route.continue()
  })
  await button(page, 'Use sample CSV').click()
  const retry = button(page, 'Check upload')
  await retry.waitFor()
  assert.equal(await retry.isDisabled(), true)
  assert.equal(lookups, 0)
  await ready(page, 'Check upload')
  await retry.click()
  await button(page, 'Retry upload').click()
  await page.getByText('Approximate whole-workflow estimate', { exact: true }).waitFor()
  assert.equal(keys.length, 2)
  assert.ok(keys[0])
  assert.equal(keys[0], keys[1])
  assert.equal(lookups, 1)
  // Even programmatic file selection during a cooldown must validate a new
  // file before exposing any same-key send control for that new selection.
  const fileInput = page.getByRole('region', { name: 'Input file', exact: true }).locator('input[type=file]')
  await fileInput.setInputFiles(new URL('../fixtures/input-valid.csv', import.meta.url).pathname)
  await button(page, 'Check upload').waitFor()
  await fileInput.setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('not a CSV file') })
  await page.getByRole('alert').filter({ hasText: 'Choose a file with the .csv or .json extension.' }).waitFor()
  assert.equal(await button(page, 'Retry upload').count(), 0)
  assert.equal(await button(page, 'Check upload').count(), 0)
  assert.equal(keys.length, 3)
})

test('429 · forecast retry honors an HTTP-date header', options, async t => {
  const { page, version, launch } = await fixture(t)
  await launch()
  let requests = 0, pausedAt
  await page.route(path('/workflow-versions/' + version.id + '/forecasts'), route => {
    if (++requests === 1) { pausedAt = Date.now(); return throttle(route, true) }
    assertWaited(pausedAt)
    return route.continue()
  })
  await button(page, 'Use sample CSV').click()
  const retry = button(page, 'Retry forecast')
  await retry.waitFor()
  assert.equal(await retry.isDisabled(), true)
  assert.equal(await button(page, 'Run workflow').isDisabled(), true)
  await ready(page, 'Retry forecast')
  await retry.click()
  await page.getByText('Approximate whole-workflow estimate', { exact: true }).waitFor()
  assert.equal(requests, 2)
})

test('429 · Launch waits before reconciliation and preserves its run key', options, async t => {
  const { page, version, launch } = await fixture(t)
  await launch()
  await button(page, 'Use sample CSV').click()
  await page.getByText('Approximate whole-workflow estimate', { exact: true }).waitFor()
  const keys = [], lookups = []
  let pausedAt
  await page.route(path('/runs'), route => {
    if (route.request().method() !== 'POST') return route.continue()
    keys.push(route.request().postDataJSON().request_key)
    if (keys.length === 1) { pausedAt = Date.now(); return throttle(route) }
    assertWaited(pausedAt)
    return route.continue()
  })
  await page.route(path('/workflow-versions/' + version.id + '/runs/by-request/*'), route => {
    assertWaited(pausedAt)
    lookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    return route.continue()
  })
  await button(page, 'Run workflow').click()
  const retry = button(page, 'Check run status')
  await retry.waitFor()
  assert.equal(await retry.isDisabled(), true)
  assert.deepEqual(lookups, [])
  await ready(page, 'Check run status')
  await retry.click()
  await button(page, 'Retry the same request').click()
  await page.waitForURL(/\/runs\//)
  assert.equal(keys.length, 2)
  assert.equal(keys[0], keys[1])
  assert.deepEqual(lookups, [keys[0], keys[0]])

  // A throttled recovery POST does not establish the original POST's outcome.
  // Preserve the existing check-only fence after its 4xx response.
  const second = await fixture(t)
  await second.launch()
  await button(second.page, 'Use sample CSV').click()
  await second.page.getByText('Approximate whole-workflow estimate', { exact: true }).waitFor()
  const recoveryKeys = [], recoveryLookups = []
  let recoveryPausedAt
  await second.page.route(path('/runs'), route => {
    if (route.request().method() !== 'POST') return route.continue()
    recoveryKeys.push(route.request().postDataJSON().request_key)
    if (recoveryKeys.length === 1) return route.abort()
    recoveryPausedAt = Date.now()
    return throttle(route)
  })
  await second.page.route(path('/workflow-versions/' + second.version.id + '/runs/by-request/*'), route => {
    if (recoveryPausedAt !== undefined) assertWaited(recoveryPausedAt)
    recoveryLookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    return route.continue()
  })
  await button(second.page, 'Run workflow').click()
  await button(second.page, 'Retry the same request').click()
  const checkOnly = button(second.page, 'Check run status')
  await checkOnly.waitFor()
  assert.equal(await checkOnly.isDisabled(), true)
  assert.equal(recoveryLookups.length, 2)
  await ready(second.page, 'Check run status')
  await checkOnly.click()
  await second.page.getByRole('alert').filter({ hasText: 'original request may still succeed' }).waitFor()
  assert.equal(await button(second.page, 'Retry the same request').count(), 0)
  assert.equal(recoveryKeys.length, 2)
  assert.equal(recoveryKeys[0], recoveryKeys[1])
  assert.deepEqual(recoveryLookups, [recoveryKeys[0], recoveryKeys[0], recoveryKeys[0]])
})
