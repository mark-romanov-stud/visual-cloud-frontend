import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5173'
const fixture = (name) => fileURLToPath(new URL(
  '../fixtures/' + name, import.meta.url,
))
const valid = fixture('input-valid.csv')
const empty = fixture('input-empty-result.csv')
const apiPath = (path) => origin + '/api/v1' + path
let browser

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
})
after(async () => {
  await browser?.close()
})

async function openLaunch(t) {
  const context = await browser.newContext()
  const page = await context.newPage()
  t.after(() => context.close())
  page.setDefaultTimeout(8000)
  const request = page.request
  const login = await request.post(apiPath('/auth/login'), {
    headers: { origin },
    data: { email: 'demo@example.test', password: 'demo-password' },
  })
  assert.equal(login.status(), 200)
  const catalog = await request.get(apiPath('/operations'))
  assert.equal(catalog.status(), 200)
  const { items } = await catalog.json()
  const operation = items.find(({ code }) => code === 'export')
  assert.ok(operation)
  const saved = await request.post(apiPath('/workflows'), {
    headers: { origin },
    data: {
      request_key: randomUUID(), name: 'Launch acceptance ' + randomUUID().slice(0, 8),
      graph: { nodes: [{
        client_id: 'export', operation_version_id: operation.id, title: 'Export',
        parameters: { delimiter: ',' }, position_x: 0, position_y: 0,
      }], edges: [] },
    },
  })
  assert.equal(saved.status(), 201)
  const { workflow, version } = await saved.json()
  await page.goto(origin + `/workflows/${workflow.id}/versions/${version.id}/launch`)
  await page.getByRole('heading', { name: 'Input file' }).waitFor()
  return {
    page, version,
    fileInput: page.getByRole('region', { name: 'Input file' }).locator('input[type=file]'),
    run: page.getByRole('button', { name: 'Run workflow' }),
  }
}

function deferred() {
  return Promise.withResolvers()
}

function uploadKey(request) {
  return /name="upload_request_key"\r?\n\r?\n([^\r\n]+)/.exec(request.postData() ?? '')?.[1]
}

test('A04 · file boundary and same-key recovery after upload response is lost', { timeout: 30_000 }, async (t) => {
  const { page, fileInput, run } = await openLaunch(t)
  const keys = []
  const lookupKeys = []
  await page.route('**/api/v1/uploads', async (route) => {
    keys.push(uploadKey(route.request()))
    if (keys.length === 1) await route.abort()
    else await route.continue()
  })
  await page.route('**/api/v1/uploads/by-request/*', async (route) => {
    lookupKeys.push(new URL(route.request().url()).pathname.split('/').at(-1))
    await route.continue()
  })

  await fileInput.setInputFiles({ name: 'too-large.csv', mimeType: 'text/csv', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) })
  await page.getByRole('alert').filter({ hasText: 'Choose a CSV up to 10 MiB' }).waitFor()
  assert.equal(keys.length, 0)
  assert.ok(await run.isDisabled())

  await fileInput.setInputFiles(valid)
  await page.getByRole('button', { name: 'Retry upload' }).waitFor()
  assert.ok(await run.isDisabled())
  assert.equal(keys.length, 1)
  assert.match(keys[0], /^[a-f\d-]{36}$/)
  assert.deepEqual(lookupKeys, [keys[0]])

  await page.getByRole('button', { name: 'Retry upload' }).click()
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  assert.deepEqual(keys, [keys[0], keys[0]])
  assert.ok(await run.isEnabled())
})

test('A04 · stopping upload leaves Run off until the receipt is checked', { timeout: 30_000 }, async (t) => {
  const { page, fileInput, run } = await openLaunch(t)
  const arrived = deferred()
  const release = deferred()
  t.after(() => release.resolve())
  let sentKey
  let checkedKey
  await page.route('**/api/v1/uploads', async (route) => {
    sentKey = uploadKey(route.request())
    arrived.resolve()
    await release.promise
    await route.abort().catch(() => {})
  })
  await page.route('**/api/v1/uploads/by-request/*', async (route) => {
    checkedKey = new URL(route.request().url()).pathname.split('/').at(-1)
    await route.continue()
  })
  await fileInput.setInputFiles(valid)
  await arrived.promise
  await page.getByRole('button', { name: 'Stop waiting' }).click()
  assert.ok(await run.isDisabled())
  await page.getByRole('alert').filter({ hasText: 'Upload interrupted.' }).waitFor()
  release.resolve()
  await page.getByRole('button', { name: 'Check upload' }).click()
  await page.getByRole('button', { name: 'Retry upload' }).waitFor()
  assert.ok(await run.isDisabled())
  assert.ok(sentKey)
  assert.equal(checkedKey, sentKey)
})

test('A05 · late forecast, explicit confirmation after stale, accepted response recovery', { timeout: 35_000 }, async (t) => {
  const { page, fileInput, run, version } = await openLaunch(t)
  const firstForecast = deferred()
  const releaseFirstForecast = deferred()
  const firstForecastFinished = deferred()
  t.after(() => releaseFirstForecast.resolve())
  const forecasts = []
  const submissions = []
  const runLookups = []
  let acceptedId

  await page.route('**/api/v1/workflow-versions/*/forecasts', async (route) => {
    const index = forecasts.length
    const responsePromise = route.fetch()
    forecasts.push({ request: route.request().postDataJSON() })
    const response = await responsePromise
    const data = await response.json()
    forecasts[index].id = data.id
    assert.equal(response.status(), 200)
    if (index === 0) {
      firstForecast.resolve()
      await releaseFirstForecast.promise
    }
    try {
      await route.fulfill({
        response,
        json: { ...data, alternatives: data.alternatives.map(
          (alternative) => ({ ...alternative, predicted_ms: [99_000, 7_000, 8_000][index] }),
        ) },
      })
    } catch (error) {
      if (index !== 0) throw error
    } finally {
      if (index === 0) firstForecastFinished.resolve()
    }
  })
  await page.route('**/api/v1/runs', async (route) => {
    submissions.push(route.request().postDataJSON())
    if (submissions.length === 1) {
      await route.fulfill({ status: 409, json: { error: {
        code: 'FORECAST_STALE', message: 'Refresh the estimates before running',
        field_errors: [], retryable: false, correlation_id: randomUUID(),
      } } })
      return
    }
    const response = await route.fetch()
    assert.equal(response.status(), 201)
    acceptedId = (await response.json()).run_id
    await route.abort()
  })
  await page.route('**/api/v1/workflow-versions/*/runs/by-request/*', async (route) => {
    runLookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    await route.continue()
  })

  await fileInput.setInputFiles(valid)
  await firstForecast.promise
  await fileInput.setInputFiles(empty)
  await page.getByText(/≈ 7 s/).waitFor()
  releaseFirstForecast.resolve()
  await firstForecastFinished.promise
  assert.equal(await page.getByText(/≈ 99 s/).count(), 0)

  await page.getByRole('button', { name: /Priority Balanced/ }).click()
  const options = page.getByRole('menuitemradio')
  await options.last().waitFor()
  assert.deepEqual((await options.allTextContents()).map((text) => text.split('≈')[0]), [
    'Balanced', 'Fastest', 'Cheapest',
  ])
  await page.getByRole('menuitemradio', { name: /Fastest/ }).click()
  assert.equal(submissions.length, 0)

  await run.click()
  await page.getByRole('status').filter({ hasText: 'The forecast changed' }).waitFor()
  await page.getByText(/≈ 8 s/).waitFor()
  assert.equal(submissions.length, 1)
  await run.evaluate((button) => {
    button.click()
    button.click()
  })
  await page.waitForURL(/\/runs\/[a-f\d-]+$/)
  assert.equal(submissions.length, 2)
  assert.notEqual(submissions[0].request_key, submissions[1].request_key)
  assert.notEqual(submissions[0].forecast_id, submissions[1].forecast_id)
  assert.notEqual(forecasts[0].request.input_upload_id, forecasts[1].request.input_upload_id)
  for (const submission of submissions) {
    assert.equal(submission.priority, 'FASTEST')
    assert.equal(submission.workflow_version_id, version.id)
    assert.equal(submission.input_upload_id, forecasts[1].request.input_upload_id)
  }
  assert.deepEqual(runLookups, [submissions[1].request_key])
  assert.ok(acceptedId)
  assert.equal(new URL(page.url()).pathname, '/runs/' + acceptedId)
})


test('FE-2.6a · step overlay, unavailable modes, remove during forecast and responsive launch', { timeout: 35_000 }, async (t) => {
  const { page, fileInput, run } = await openLaunch(t)
  const step = page.getByRole('button', { name: 'Step 1: Export' })
  await step.click()
  const overlay = page.getByRole('dialog', { name: 'Export', exact: true })
  await overlay.waitFor()
  await overlay.getByText('Delimiter', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await overlay.waitFor({ state: 'hidden' })
  assert.ok(await step.evaluate(button => button === document.activeElement))
  await page.setViewportSize({ width: 390, height: 844 })
  await step.click()
  await overlay.waitFor()
  await overlay.getByRole('button', { name: 'Close step details' }).click()
  await overlay.waitFor({ state: 'hidden' })

  const requests = []
  const pending = deferred()
  const release = deferred()
  const finished = deferred()
  t.after(() => release.resolve())
  let forecastNumber = 0
  await page.route('**/api/v1/workflow-versions/*/forecasts', async (route) => {
    const number = ++forecastNumber
    const response = await route.fetch()
    const data = await response.json()
    if (number === 2) {
      pending.resolve()
      await release.promise
    }
    try {
      await route.fulfill({ response, json: {
        ...data,
        alternatives: data.alternatives.map(option => option.priority === 'FASTEST'
          ? { ...option, launch_allowed: false, blocking_reason: 'NO_ELIGIBLE_RUNTIME' }
          : option),
      } })
    } catch (error) {
      if (number !== 2) throw error
    } finally {
      if (number === 2) finished.resolve()
    }
  })
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/v1/runs') requests.push(request)
  })

  await fileInput.setInputFiles(valid)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  await page.getByRole('button', { name: /Priority Balanced/ }).click()
  assert.equal(await page.getByRole('menuitemradio', { name: /Fastest/ }).getAttribute('aria-disabled'), 'true')
  assert.equal(await page.getByText('Recommended').count(), 0)
  await page.getByRole('menuitemradio', { name: /Cheapest/ }).click()
  assert.ok(await page.getByRole('button', { name: /Priority Cheapest/ }).isVisible())
  await fileInput.setInputFiles(empty)
  await pending.promise
  assert.ok(await run.isDisabled())
  await page.getByRole('button', { name: 'Remove file' }).click()
  await page.getByRole('button', { name: 'Choose CSV', exact: true }).waitFor()
  release.resolve()
  await finished.promise
  assert.ok(await run.isDisabled())
  assert.equal(await page.getByText('Approximate whole-workflow estimate').count(), 0)
  assert.ok(await page.getByRole('button', { name: 'Priority Cheapest', exact: true }).isVisible())
  assert.equal(requests.length, 0)
  for (const width of [320, 390, 689, 690, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `Launch overflow at ${width}px`)
    assert.ok(await run.isDisabled())
  }
})

test('REV-03 · lost accepted response survives navigation, reload and account switch', { timeout: 45_000 }, async (t) => {
  const { page, version, fileInput, run } = await openLaunch(t)
  const launchUrl = page.url()
  const workflowPath = apiPath('/workflows/' + version.workflow_id)
  const versionPath = apiPath('/workflow-versions/' + version.id)
  const workflowFixture = await (await page.request.get(workflowPath)).json()
  const versionFixture = await (await page.request.get(versionPath)).json()
  const submissions = []
  const lookups = []
  let acceptedId
  let lookupAvailable = false
  await page.route('**/api/v1/runs', async route => {
    submissions.push(route.request().postDataJSON())
    const response = await route.fetch()
    assert.equal(response.status(), 201)
    acceptedId = (await response.json()).run_id
    if (submissions.length === 1) await route.abort()
    else await route.fulfill({ response })
  })
  await page.route('**/api/v1/workflow-versions/*/runs/by-request/*', async route => {
    lookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    if (lookupAvailable) await route.continue()
    else await route.fulfill({ status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE',
      message: 'Unavailable', field_errors: [], retryable: true } } })
  })

  await fileInput.setInputFiles(valid)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  await run.click()
  await page.getByRole('button', { name: 'Check run status' }).waitFor()
  assert.equal(submissions.length, 1)
  const first = submissions[0]
  const receipt = await page.evaluate(() => Object.entries(localStorage).find(([key]) => key.includes(':run-start:')))
  assert.ok(receipt)
  assert.deepEqual(JSON.parse(receipt[1]), first)
  assert.ok(await run.isDisabled())

  await page.getByRole('button', { name: 'Workflows', exact: true }).click()
  await page.waitForURL(/\/workflows$/)
  await page.goBack()
  await page.getByRole('button', { name: 'Check run status' }).waitFor()
  await page.reload()
  await page.getByRole('button', { name: 'Check run status' }).waitFor()
  assert.ok(await run.isDisabled())
  assert.equal(submissions.length, 1)

  // Switch real mock account cookies. Expose the same version fixture only to
  // isolate owner-scoping; in real API ownership checks deny the foreign version.
  const second = await page.request.post(apiPath('/auth/login'), {
    headers: { origin }, data: { email: 'second@example.test', password: 'demo-password' },
  })
  assert.equal(second.status(), 200)
  await page.route(workflowPath, route => route.fulfill({ json: workflowFixture }))
  await page.route(versionPath, route => route.fulfill({ json: versionFixture }))
  await page.reload()
  await page.getByRole('button', { name: 'Choose CSV' }).waitFor()
  assert.ok(await page.getByRole('button', { name: 'Choose CSV' }).isEnabled())
  assert.equal(await page.getByRole('button', { name: 'Check run status' }).count(), 0)
  assert.equal(submissions.length, 1)
  assert.equal(await page.evaluate(key => localStorage.getItem(key), receipt[0]), receipt[1])

  await page.unroute(workflowPath)
  await page.unroute(versionPath)
  const login = await page.request.post(apiPath('/auth/login'), {
    headers: { origin }, data: { email: 'demo@example.test', password: 'demo-password' },
  })
  assert.equal(login.status(), 200)
  await page.reload()
  await page.getByRole('button', { name: 'Check run status' }).waitFor()
  lookupAvailable = true
  const firstAcceptedId = acceptedId
  await page.getByRole('button', { name: 'Check run status' }).click()
  await page.waitForURL('**/runs/' + firstAcceptedId)
  assert.equal(submissions.length, 1)
  assert.deepEqual(lookups, [first.request_key, first.request_key])
  assert.equal(await page.evaluate(key => localStorage.getItem(key), receipt[0]), null)

  // An intentional subsequent run is a new intent, not blocked forever.
  await page.goto(launchUrl)
  await fileInput.setInputFiles(valid)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  await run.click()
  await page.waitForURL(/\/runs\/[a-f\d-]+$/)
  assert.equal(submissions.length, 2)
  assert.notEqual(submissions[1].request_key, first.request_key)
})

test('REV-03 · missing receipt lookup retries the immutable payload with the same key', { timeout: 35_000 }, async (t) => {
  const { page, fileInput, run } = await openLaunch(t)
  const submissions = []
  const lookups = []
  const order = []
  await page.route('**/api/v1/runs', async route => {
    submissions.push(route.request().postDataJSON())
    order.push('post')
    if (submissions.length === 1) await route.abort()
    else await route.continue()
  })
  await page.route('**/api/v1/workflow-versions/*/runs/by-request/*', async route => {
    lookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    order.push('lookup')
    await route.continue()
  })
  await fileInput.setInputFiles(valid)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  await page.getByRole('button', { name: /Priority Balanced/ }).click()
  await page.getByRole('menuitemradio', { name: /Cheapest/ }).click()
  await run.click()
  await page.getByRole('button', { name: 'Retry the same request' }).waitFor()
  await page.reload()
  await page.getByRole('button', { name: 'Check run status' }).click()
  await page.getByRole('button', { name: 'Retry the same request' }).waitFor()
  assert.ok(await run.isDisabled())
  await page.getByRole('button', { name: 'Retry the same request' }).click()
  await page.waitForURL(/\/runs\/[a-f\d-]+$/)
  assert.equal(submissions.length, 2)
  assert.deepEqual(submissions[0], submissions[1])
  assert.equal(submissions[0].priority, 'CHEAPEST')
  assert.deepEqual(lookups, Array(3).fill(submissions[0].request_key))
  assert.deepEqual(order, ['post', 'lookup', 'lookup', 'lookup', 'post'])
})

test('REV-03 · corrupt or unwritable journal fails closed before any run POST', { timeout: 35_000 }, async t => {
  const { page, fileInput, run, version } = await openLaunch(t)
  let posts = 0
  await page.route('**/api/v1/runs', route => { posts++; return route.abort() })
  const { user } = await (await page.request.get(apiPath('/auth/session'))).json()
  const key = ['vcp', 'mutation-recovery', 'v1', user.id, 'run-start', version.id].map(encodeURIComponent).join(':')
  await page.evaluate(key => localStorage.setItem(key, 'not JSON'), key)
  await page.reload()
  await page.getByRole('alert').filter({ hasText: 'Run recovery storage is unavailable or invalid' }).waitFor()
  assert.ok(await run.isDisabled())
  assert.equal(posts, 0)
  assert.equal(await page.evaluate(key => localStorage.getItem(key), key), 'not JSON')

  // Remove only test corruption. Fail storage writes after a forecast is ready.
  await page.evaluate(key => localStorage.removeItem(key), key)
  await page.reload()
  await fileInput.setInputFiles(valid)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function(key, value) {
      if (key.includes(':run-start:')) throw new DOMException('Storage unavailable', 'QuotaExceededError')
      return original.call(this, key, value)
    }
  })
  await run.click()
  await page.getByRole('alert').filter({ hasText: 'Run recovery storage is unavailable or invalid' }).waitFor()
  assert.ok(await run.isDisabled())
  assert.equal(posts, 0)
})

test('REV-03 · authentication failure after POST retains owner receipt through sign-in', { timeout: 35_000 }, async t => {
  const { page, fileInput, run } = await openLaunch(t)
  const submissions = []
  const lookups = []
  const authError = { status: 401, json: { error: { code: 'AUTH_REQUIRED',
    message: 'Sign in to continue.', field_errors: [], retryable: false } } }
  let acceptedId, signedIn = false
  await page.route('**/api/v1/runs', async route => {
    submissions.push(route.request().postDataJSON())
    const response = await route.fetch()
    assert.equal(response.status(), 201)
    acceptedId = (await response.json()).run_id
    await route.fulfill(authError)
  })
  await page.route('**/api/v1/workflow-versions/*/runs/by-request/*', async route => {
    lookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    if (signedIn) await route.continue()
    else await route.fulfill(authError)
  })
  const launchUrl = page.url()
  await fileInput.setInputFiles(valid)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  await run.click()
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(page.url(), launchUrl)
  assert.equal(submissions.length, 1)
  const receipt = await page.evaluate(() => Object.entries(localStorage).find(([key]) => key.includes(':run-start:')))
  assert.ok(receipt)
  assert.deepEqual(JSON.parse(receipt[1]), submissions[0])
  signedIn = true
  await page.getByLabel('Email').fill('demo@example.test')
  await page.getByLabel('Password').fill('demo-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('button', { name: 'Check run status' }).waitFor()
  assert.ok(await run.isDisabled())
  await page.getByRole('button', { name: 'Check run status' }).click()
  await page.waitForURL('**/runs/' + acceptedId)
  assert.equal(submissions.length, 1)
  assert.ok(lookups.length >= 1)
  assert.ok(lookups.every(key => key === submissions[0].request_key))
  assert.equal(await page.evaluate(key => localStorage.getItem(key), receipt[0]), null)
})

for (const rejection of [
  { status: 410, code: 'UPLOAD_EXPIRED', message: 'Upload expired' },
  { status: 409, code: 'FORECAST_STALE', message: 'Forecast expired' },
]) {
  test(`REV-03 · recovery ${rejection.status} cannot retire an original uncommitted request`, { timeout: 35_000 }, async t => {
    const { page, fileInput, run } = await openLaunch(t)
    const submissions = [], lookups = []
    let acceptedId, originalCommitted = false
    const responseError = (status, code, message) => ({ status, json: {
      error: { code, message, field_errors: [], retryable: false },
    } })
    await page.route('**/api/v1/runs', async route => {
      submissions.push(route.request().postDataJSON())
      if (submissions.length === 1) {
        // Simulate a lost original receipt with its accepted record temporarily
        // invisible to lookup while validation on the retry independently fails.
        const response = await route.fetch()
        assert.equal(response.status(), 201)
        acceptedId = (await response.json()).run_id
        await route.abort()
      } else {
        await route.fulfill(responseError(rejection.status, rejection.code, rejection.message))
      }
    })
    await page.route('**/api/v1/workflow-versions/*/runs/by-request/*', async route => {
      lookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
      if (originalCommitted) await route.continue()
      else await route.fulfill(responseError(404, 'RESOURCE_UNAVAILABLE', 'Run not found'))
    })
    await fileInput.setInputFiles(valid)
    await page.getByText('Approximate whole-workflow estimate').waitFor()
    await run.click()
    await page.getByRole('button', { name: 'Retry the same request' }).click()
    await page.getByRole('alert').filter({ hasText: 'The retry was rejected, but the original request may still succeed.' }).waitFor()
    assert.ok(await run.isDisabled())
    assert.equal(await page.getByRole('button', { name: 'Retry the same request' }).count(), 0)
    assert.equal(submissions.length, 2)
    assert.deepEqual(submissions[1], submissions[0])
    const receipt = await page.evaluate(() => Object.entries(localStorage).find(([key]) => key.includes(':run-start:')))
    assert.ok(receipt)
    assert.deepEqual(JSON.parse(receipt[1]), submissions[0])
    // Even another 404 after clicking Check must not create another POST.
    await page.getByRole('button', { name: 'Check run status' }).click()
    await page.getByRole('alert').filter({ hasText: 'The retry was rejected, but the original request may still succeed.' }).waitFor()
    assert.equal(submissions.length, 2)
    assert.ok(await run.isDisabled())
    originalCommitted = true
    await page.reload()
    await page.getByRole('button', { name: 'Check run status' }).click()
    await page.waitForURL('**/runs/' + acceptedId)
    assert.equal(submissions.length, 2)
    assert.deepEqual(lookups, Array(5).fill(submissions[0].request_key))
    assert.equal(await page.evaluate(key => localStorage.getItem(key), receipt[0]), null)
  })
}

for (const staleMirror of [false, true]) test(`REV-03 · competing tabs cannot claim distinct keys for one unresolved run${staleMirror ? ' with stale renderer storage' : ''}`, { timeout: 35_000 }, async t => {
  const { page, version, fileInput, run } = await openLaunch(t)
  const other = await page.context().newPage()
  other.setDefaultTimeout(8000)
  await other.goto(page.url())
  const otherInput = other.getByRole('region', { name: 'Input file' }).locator('input[type=file]')
  const otherRun = other.getByRole('button', { name: 'Run workflow' })
  await fileInput.setInputFiles(valid)
  await otherInput.setInputFiles(empty)
  await Promise.all([page, other].map(tab => tab.getByText('Approximate whole-workflow estimate').waitFor()))
  const { user } = await (await page.request.get(apiPath('/auth/session'))).json()
  const key = ['vcp', 'mutation-recovery', 'v1', user.id, 'run-start', version.id].map(encodeURIComponent).join(':')

  if (staleMirror) {
    // Simulate renderer-local snapshots that stay stale through lock handoff.
    // Both tabs see an empty mirror until their own mirror write succeeds.
    await Promise.all([page, other].map(tab => tab.evaluate(key => {
      const get = Storage.prototype.getItem
      const set = Storage.prototype.setItem
      let stale = true
      Storage.prototype.getItem = function(name) {
        return stale && name === key ? null : get.call(this, name)
      }
      Storage.prototype.setItem = function(name, value) {
        set.call(this, name, value)
        if (name === key) stale = false
      }
    }, key)))
  }

  // Queue both UI confirmations behind a real same-origin Web Lock, so both
  // have read the empty receipt before either lock-protected write can occur.
  await page.evaluate(key => {
    window.releaseClaimGate = null
    const gate = new Promise(resolve => { window.releaseClaimGate = resolve })
    void navigator.locks.request(key, async () => {
      window.claimGateHeld = true
      await gate
    })
  }, key)
  await page.waitForFunction(() => window.claimGateHeld === true)
  t.after(() => page.evaluate(() => window.releaseClaimGate?.()).catch(() => {}))
  const submitted = deferred(), release = deferred()
  t.after(() => release.resolve())
  const submissions = []
  await page.context().route('**/api/v1/runs', async route => {
    submissions.push(route.request().postDataJSON())
    submitted.resolve()
    await release.promise
    await route.continue()
  })
  await Promise.all([run.click(), otherRun.click()])
  await page.waitForFunction(async key =>
    (await navigator.locks.query()).pending.filter(lock => lock.name === key).length === 2, key)
  assert.equal(submissions.length, 0)
  // Confirmation freezes mode and Run while the journal claim is queued.
  for (const tab of [page, other]) {
    await tab.getByRole('status').filter({ hasText: 'Preparing run submission' }).waitFor()
    assert.ok(await tab.getByRole('button', { name: /Priority Balanced/ }).isDisabled())
    assert.ok(await tab.getByRole('button', { name: 'Run workflow' }).isDisabled())
  }
  await page.evaluate(() => window.releaseClaimGate())
  await submitted.promise
  await Promise.race([page, other].map(tab => tab.getByRole('button', { name: 'Check run status' }).waitFor()))
  const loser = await page.getByRole('button', { name: 'Check run status' }).count() ? page : other
  const winner = loser === page ? other : page
  assert.ok(await loser.getByRole('button', { name: 'Run workflow' }).isDisabled())
  assert.equal(submissions.length, 1)
  assert.equal(submissions[0].priority, 'BALANCED')
  assert.deepEqual(JSON.parse(await page.evaluate(key => localStorage.getItem(key), key)), submissions[0])
  release.resolve()
  await winner.waitForURL(/\/runs\/[a-f\d-]+$/)
  assert.equal(await winner.evaluate(key => localStorage.getItem(key), key), null)
  // Already-reconciled controls in another tab must not resurrect the receipt.
  await loser.getByRole('button', { name: 'Check run status' }).click()
  await loser.getByText('The previous run is no longer pending.', { exact: false }).waitFor()
  assert.equal(submissions.length, 1)
})

test('REV-03 · leaving launch while a receipt claim waits never sends after unmount', { timeout: 35_000 }, async t => {
  const { page, version, fileInput, run } = await openLaunch(t)
  const { user } = await (await page.request.get(apiPath('/auth/session'))).json()
  const key = ['vcp', 'mutation-recovery', 'v1', user.id, 'run-start', version.id].map(encodeURIComponent).join(':')
  let posts = 0
  await page.route('**/api/v1/runs', route => { posts++; return route.abort() })
  await fileInput.setInputFiles(valid)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  await page.evaluate(key => {
    const gate = new Promise(resolve => { window.releaseClaimGate = resolve })
    void navigator.locks.request(key, async () => {
      window.claimGateHeld = true
      await gate
    })
  }, key)
  await page.waitForFunction(() => window.claimGateHeld === true)
  t.after(() => page.evaluate(() => window.releaseClaimGate?.()).catch(() => {}))
  await run.click()
  await page.waitForFunction(async key =>
    (await navigator.locks.query()).pending.some(lock => lock.name === key), key)
  await page.getByRole('button', { name: 'Workflows', exact: true }).click()
  await page.waitForURL(/\/workflows$/)
  await page.getByRole('heading', { name: 'Input file' }).waitFor({ state: 'detached' })
  await page.evaluate(() => window.releaseClaimGate())
  await page.waitForFunction(key => localStorage.getItem(key) !== null, key)
  await page.goBack()
  await page.getByRole('button', { name: 'Check run status' }).waitFor()
  assert.ok(await run.isDisabled())
  assert.equal(posts, 0)
})


test('REV-03 · stale recovery control requires explicit reconciliation of a replacement receipt', { timeout: 45_000 }, async t => {
  const { page, version, fileInput, run } = await openLaunch(t)
  const launchUrl = page.url()
  const submissions = [], lookups = [], otherSubmissions = []
  let firstAcceptedId
  let allowLookups = false

  await page.route('**/api/v1/runs', async route => {
    const intent = route.request().postDataJSON()
    submissions.push(intent)
    if (submissions.length === 1) {
      // The original run commits, but the client loses the response.
      const response = await route.fetch()
      assert.equal(response.status(), 201)
      firstAcceptedId = (await response.json()).run_id
      await route.abort()
    } else if (submissions.length === 2) {
      // The client's retry is rejected before resolving that accepted intent.
      await route.fulfill({ status: 410, json: { error: {
        code: 'UPLOAD_EXPIRED', message: 'Expired input', field_errors: [], retryable: false,
      } } })
    } else {
      await route.continue()
    }
  })
  await page.route('**/api/v1/workflow-versions/*/runs/by-request/*', async route => {
    lookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    if (allowLookups) await route.continue()
    else await route.fulfill({ status: 404, json: { error: {
      code: 'RESOURCE_UNAVAILABLE', message: 'Unavailable', field_errors: [], retryable: false,
    } } })
  })

  await fileInput.setInputFiles(valid)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  await run.click()
  await page.getByRole('button', { name: 'Retry the same request' }).click()
  await page.getByText('The retry was rejected, but the original request may still succeed.', { exact: false }).waitFor()
  const staleControl = page.getByRole('button', { name: 'Check run status' })
  await staleControl.waitFor()
  const oldIntent = submissions[0]
  assert.deepEqual(submissions[1], oldIntent)

  // A second tab reconciles the old receipt, then starts a different intent.
  const other = await page.context().newPage()
  other.setDefaultTimeout(8000)
  await other.goto(launchUrl)
  await other.getByRole('button', { name: 'Check run status' }).click()
  await other.waitForURL('**/runs/' + firstAcceptedId)
  await other.goto(launchUrl)
  await other.route('**/api/v1/runs', async route => {
    otherSubmissions.push(route.request().postDataJSON())
    // This second intent has not committed; it must remain retryable.
    await route.abort()
  })
  await other.getByRole('region', { name: 'Input file' }).locator('input[type=file]').setInputFiles(empty)
  await other.getByText('Approximate whole-workflow estimate').waitFor()
  await other.getByRole('button', { name: /Priority Balanced/ }).click()
  await other.getByRole('menuitemradio', { name: /Cheapest/ }).click()
  await other.getByRole('button', { name: 'Run workflow' }).click()
  await other.getByRole('button', { name: 'Retry the same request' }).waitFor()
  const replacement = otherSubmissions[0]
  assert.notEqual(replacement.request_key, oldIntent.request_key)
  assert.notEqual(replacement.input_upload_id, oldIntent.input_upload_id)
  assert.equal(replacement.priority, 'CHEAPEST')
  assert.equal(replacement.workflow_version_id, version.id)

  // Clicking the stale control for A must not lookup or submit B implicitly.
  const previousLookups = [...lookups]
  allowLookups = true
  await staleControl.click()
  await page.getByText('A different run request is now pending.', { exact: false }).waitFor()
  assert.deepEqual(lookups, previousLookups)
  assert.equal(submissions.length, 2)
  assert.equal(page.url(), launchUrl)
  assert.ok(await run.isDisabled())

  // The explicitly confirmed replacement is not subject to A's check-only state.
  await page.getByRole('button', { name: 'Check run status' }).click()
  await page.getByRole('button', { name: 'Retry the same request' }).waitFor()
  assert.equal(lookups.at(-1), replacement.request_key)
  await page.getByRole('button', { name: 'Retry the same request' }).click()
  await page.waitForURL(/\/runs\/[a-f\d-]+$/)
  assert.equal(submissions.length, 3)
  assert.deepEqual(submissions[2], replacement)
  assert.equal(otherSubmissions.length, 1)
})


const recommendationFixture = name => JSON.parse(readFileSync(fixture(
  'forecast-recommendation/' + name + '.json',
), 'utf8'))

async function respondWithRecommendation(route, sample) {
  // Retain the real mock forecast ID and input/workflow identifiers so launch
  // still exercises the same backend receipt, not a fictional run request.
  const response = await route.fetch()
  assert.ok([200, 201].includes(response.status()))
  const real = await response.json()
  const data = {
    ...real, alternatives: sample.alternatives, accounting_scope: sample.accounting_scope,
    generated_at: sample.generated_at, expires_at: sample.expires_at,
  }
  delete data.recommended_priority
  delete data.recommendation_reason
  if ('recommended_priority' in sample) data.recommended_priority = sample.recommended_priority
  if ('recommendation_reason' in sample) data.recommendation_reason = sample.recommendation_reason
  await route.fulfill({ response, json: data })
}

test('FE-2.6b · server recommendation examples, nine-digit costs, explicit selection and responsive UI', { timeout: 45_000 }, async t => {
  const { page, fileInput, run } = await openLaunch(t)
  let sample
  await page.route('**/api/v1/workflow-versions/*/forecasts', route => respondWithRecommendation(route, sample))
  const summary = page.locator('.launch-recommendation-summary')
  const priorityButton = page.getByRole('button', { name: /^Priority / })
  for (const [name, recommended] of [
    ['sameTime', true], ['tradeOff', false], ['missingCost', false],
    ['blocked', true], ['tied', false], ['legacy', false],
  ]) {
    sample = recommendationFixture(name)
    await page.clock.setFixedTime(new Date(Date.parse(sample.generated_at) + 1000))
    const finished = page.waitForResponse(response => response.url().endsWith('/forecasts') && [200, 201].includes(response.status()))
    await fileInput.setInputFiles(valid)
    await finished
    await page.getByText('Approximate whole-workflow estimate').waitFor()
    assert.match(await priorityButton.getAttribute('aria-label'), /^Priority Balanced/)
    if (recommended) {
      await summary.getByText('Recommended: Cheapest', { exact: true }).waitFor()
      await summary.getByText(sample.recommendation_reason, { exact: true }).waitFor()
    } else {
      await summary.waitFor({ state: 'detached' })
      assert.equal(await summary.count(), 0, name)
    }
    await priorityButton.click()
    const menu = page.getByRole('menu', { name: 'Run mode' })
    const cheapest = menu.getByRole('menuitemradio', { name: /Cheapest/ })
    await cheapest.waitFor()
    assert.equal(await cheapest.getByText('Recommended', { exact: true }).count(), Number(recommended))
    assert.equal(await menu.getByText('Recommended', { exact: true }).count(), Number(recommended))
    if (name === 'sameTime') await cheapest.getByText('≈ USD 0.000049458', { exact: true }).waitFor()
    if (name === 'blocked') assert.ok(await menu.getByRole('menuitemradio', { name: /Fastest/ }).isDisabled())
    assert.equal(await menu.getByRole('menuitemradio', { name: /Balanced/ }).getAttribute('aria-checked'), 'true')
    await page.keyboard.press('Escape')
  }
  sample = recommendationFixture('sameTime')
  await page.clock.setFixedTime(new Date(Date.parse(sample.generated_at) + 1000))
  await fileInput.setInputFiles(valid)
  await summary.waitFor()
  await page.setViewportSize({ width: 320, height: 900 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  await priorityButton.click()
  await page.getByRole('menuitemradio', { name: /Cheapest/ }).click()
  assert.match(await priorityButton.getAttribute('aria-label'), /^Priority Cheapest · Recommended/)
  await priorityButton.click()
  await page.getByRole('menuitemradio', { name: /Balanced/ }).click()
  let submitted
  await page.route('**/api/v1/runs', route => {
    submitted = route.request().postDataJSON()
    return route.continue()
  })
  await run.click()
  await page.waitForURL(/\/runs\/[a-f\d-]+$/)
  assert.equal(submitted.priority, 'BALANCED')
})

test('FE-2.6b · old advisory clears on replacement, late response, stale forecast and expiry', { timeout: 45_000 }, async t => {
  const { page, fileInput, run } = await openLaunch(t)
  const sample = recommendationFixture('sameTime')
  await page.clock.install({ time: new Date(Date.parse(sample.generated_at) + 1000) })
  const summary = page.locator('.launch-recommendation-summary')
  const releaseLate = deferred(), lateStarted = deferred()
  const releaseStale = deferred(), staleStarted = deferred()
  t.after(() => { releaseLate.resolve(); releaseStale.resolve() })
  let forecastRequests = 0

  await page.route('**/api/v1/workflow-versions/*/forecasts', async route => {
    const number = ++forecastRequests
    if (number === 2) {
      lateStarted.resolve()
      await releaseLate.promise
    } else if (number === 5) {
      staleStarted.resolve()
      await releaseStale.promise
    }
    const result = number === 3 ? recommendationFixture('tradeOff') : sample
    await respondWithRecommendation(route, result).catch(error => {
      if (number !== 2) throw error
      // The old request was deliberately aborted by the replacement.
    })
  })

  await fileInput.setInputFiles(valid)
  await summary.waitFor()
  await fileInput.setInputFiles(empty)
  await lateStarted.promise
  assert.equal(await summary.count(), 0)
  assert.ok(await run.isDisabled())
  await fileInput.setInputFiles(valid)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  assert.equal(await summary.count(), 0)
  releaseLate.resolve()
  await fileInput.setInputFiles(empty)
  await summary.waitFor()

  // Stale errors clear the advisory before the refresh returns.
  await page.route('**/api/v1/runs', route => route.fulfill({ status: 409, json: {
    error: { code: 'FORECAST_STALE', message: 'Forecast expired', field_errors: [], retryable: false },
  } }))
  await run.click()
  await staleStarted.promise
  assert.equal(await summary.count(), 0)
  assert.ok(await run.isDisabled())
  releaseStale.resolve()
  await summary.waitFor()
  assert.match(await page.getByRole('button', { name: /^Priority / }).getAttribute('aria-label'), /^Priority Balanced/)

  await page.clock.fastForward(Date.parse(sample.expires_at) - Date.parse(sample.generated_at))
  await page.getByText('Forecast expired. Refresh estimates before running.').waitFor()
  assert.equal(await summary.count(), 0)
  assert.ok(await run.isDisabled())
})


test('FVA launch sample uses existing checked-file flow; phone controls match source geometry',async t=>{
  const {page,run}=await openLaunch(t)
  await page.setViewportSize({width:390,height:844})
  const sample=page.getByRole('button',{name:'Use sample CSV',exact:true})
  await sample.waitFor()
  const drop=page.getByRole('button',{name:'Choose CSV',exact:true})
  const box=await drop.boundingBox()
  assert.ok(Math.abs(box.x-16)<2 && Math.abs(box.width-358)<2 && Math.abs(box.height-181)<3,JSON.stringify(box))
  assert.ok(await run.isDisabled())
  assert.equal(await page.getByRole('button',{name:/^Priority Balanced/}).getAttribute('aria-label'),'Priority Balanced')
  assert.equal(await page.locator('.sidebar').count(),0,'Focused launch has no duplicate rail or dock')
  assert.equal(await page.getByRole('button',{name:'Workspace menu',exact:true}).count(),0)
  assert.ok(await page.getByRole('button',{name:'Workflows',exact:true}).isEnabled())
  const upload=page.waitForResponse(response=>response.url()===apiPath('/uploads')&&response.request().method()==='POST')
  const forecast=page.waitForResponse(response=>response.url().endsWith('/forecasts')&&response.request().method()==='POST')
  await sample.click()
  assert.equal((await upload).status(),201)
  const dto=await (await upload).json()
  assert.equal(dto.original_name,'sample.csv')
  assert.equal(dto.size_bytes,readFileSync(valid).length)
  assert.equal((await forecast).status(),200)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  assert.ok(await run.isEnabled())
  const card=await page.locator('.launch-file').boundingBox()
  assert.ok(card.height>=76&&card.height<=90,JSON.stringify(card))
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
})

test('FVA priority matrix reserves indicator and aligns all columns before and after upload', { timeout: 45_000 }, async t => {
  const { page, fileInput } = await openLaunch(t)
  const priority = page.getByRole('button', { name: /^Priority / })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  async function measure() {
    await priority.click()
    const menu = page.getByRole('menu', { name: 'Run mode' })
    await menu.waitFor()
    return menu.evaluate(async element => {
      await Promise.all(element.parentElement.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})))
      const base = element.getBoundingClientRect()
      const column = cell => { const r = cell.getBoundingClientRect(); return { x: r.x - base.x, width: r.width } }
      const header = [...element.querySelector('.launch-priority-heading').children].map(column)
      const rows = [...element.querySelectorAll('[role=menuitemradio]')].map(row => {
        const cells = [...row.querySelectorAll('.launch-option-heading,.launch-option-estimate,.launch-option-indicator')]
        return { columns: cells.map(column), height: row.getBoundingClientRect().height,
          indicator: cells.at(-1).querySelector('svg') !== null, selected: row.getAttribute('aria-checked') === 'true' }
      })
      return { header, rows, width: base.width, withinViewport: base.x >= -1 && base.right <= innerWidth + 1 }
    })
  }
  function aligned(measurement) {
    assert.ok(measurement.withinViewport)
    assert.equal(measurement.rows.length, 3)
    assert.equal(measurement.header.length, 4)
    for (const row of measurement.rows) {
      assert.equal(row.columns.length, 4)
      assert.equal(row.indicator, row.selected)
      for (let i = 0; i < 4; i++) {
        assert.ok(Math.abs(row.columns[i].x - measurement.header[i].x) < .75, JSON.stringify(measurement))
        assert.ok(Math.abs(row.columns[i].width - measurement.header[i].width) < .75, JSON.stringify(measurement))
      }
      assert.equal(row.columns[3].width, 16)
    }
  }
  for (const uploaded of [false, true]) {
    if (uploaded) {
      await fileInput.setInputFiles(valid)
      await page.getByText('Approximate whole-workflow estimate').waitFor()
    }
    for (const width of [938, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      const before = await measure()
      aligned(before)
      const menu = page.getByRole('menu', { name: 'Run mode' })
      if (!uploaded) {
        assert.equal(await menu.getByText('Cost unavailable', { exact: true }).count(), 3)
        assert.equal(await menu.getByText('Time unavailable', { exact: true }).count(), 3)
      }
      const next = before.rows[0].selected ? /Fastest/ : /Balanced/
      await menu.getByRole('menuitemradio', { name: next }).click()
      const after = await measure()
      aligned(after)
      assert.notDeepEqual(before.rows.map(row => row.selected), after.rows.map(row => row.selected))
      for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(before.rows[i].height - after.rows[i].height) < .75, JSON.stringify({ width, before, after }))
        for (let j = 0; j < 4; j++) {
          assert.ok(Math.abs(before.rows[i].columns[j].x - after.rows[i].columns[j].x) < .75)
          assert.ok(Math.abs(before.rows[i].columns[j].width - after.rows[i].columns[j].width) < .75)
        }
      }
      await page.keyboard.press('Escape')
    }
  }
})

test('retention · skewed local clock cannot disable a valid input before service deadline, then requires a new file', {timeout:25_000},async t=>{
  const {page,version,fileInput,run}=await openLaunch(t)
  await page.setViewportSize({width:1440,height:900})
  await page.emulateMedia({colorScheme:'light'})
  await page.evaluate(()=>{const original=Date.now.bind(Date);Date.now=()=>original()+90*86400000})
  const fixtures=JSON.parse(readFileSync(fixture('ui-scenarios.json'),'utf8'))
  const template=fixtures.scenarios.find(s=>s.id==='forecast-limited').response
  let uploads=0, posts=0, firstId, selected
  await page.route('**/api/v1/uploads',route=>{
    uploads++
    const id=randomUUID()
    if(uploads===1)firstId=id
    selected={id,original_name:uploads===1?'input-valid.csv':'input-empty-result.csv',media_kind:'CSV',size_bytes:25,
      state:'COMPLETE',validation:{state:'PASSED',safe_message:null},availability:{can_download:true,reason:null},
      expires_at:new Date(Date.now()+(uploads===1?4500:60_000)).toISOString()}
    return route.fulfill({status:201,json:selected,headers:{'X-Server-Time-Ms':String(Date.now())}})
  })
  await page.route('**/api/v1/workflow-versions/*/forecasts',route=>route.fulfill({status:200,json:{...template,
    id:randomUUID(),workflow_version_id:version.id,input_upload_id:selected.id, generated_at:new Date().toISOString(),
    expires_at:new Date(Date.now()+60_000).toISOString()},headers:{'X-Server-Time-Ms':String(Date.now())}}))
  await page.route(/\/api\/v1\/uploads\/[^/]+$/,route=>{
    if(new URL(route.request().url()).pathname.endsWith('/'+firstId))return route.fulfill({status:410,json:{error:{code:'UPLOAD_EXPIRED',message:'File expired.',field_errors:[]}},headers:{'X-Server-Time-Ms':String(Date.now())}})
    return route.fulfill({json:selected,headers:{'X-Server-Time-Ms':String(Date.now())}})
  })
  page.on('request',req=>{if(req.url().endsWith('/api/v1/runs')&&req.method()==='POST')posts++})
  await fileInput.setInputFiles(valid)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  assert.ok(await run.isEnabled())
  const deadline=page.locator('.launch-expiry time')
  assert.match(await deadline.textContent(),/ UTC$/)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  await page.getByText(/Choose another file to run/).waitFor()
  assert.ok(await run.isDisabled())
  assert.equal(posts,0)
  await fileInput.setInputFiles(empty)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  assert.ok(await run.isEnabled())
  assert.equal(uploads,2)
  assert.equal(posts,0)
})

test('retention · expired request-key upload recovery requires replacement rather than replaying expired key', {timeout:20_000},async t=>{
  const {page,fileInput,run}=await openLaunch(t)
  let originalKey
  let checks=0
  await page.route('**/api/v1/uploads',route=>{
    originalKey=uploadKey(route.request())
    return route.abort()
  })
  await page.route('**/api/v1/uploads/by-request/*',route=>{
    checks++
    assert.ok(route.request().url().endsWith('/'+originalKey))
    return route.fulfill({status:410,json:{error:{code:'UPLOAD_EXPIRED',message:'Expired',field_errors:[]}}})
  })
  await fileInput.setInputFiles(valid)
  await page.getByText('This upload has expired. Choose another file to run.').waitFor()
  assert.equal(checks,1)
  assert.equal(await page.getByRole('button',{name:'Check upload'}).count(),0)
  assert.equal(await page.getByRole('button',{name:'Retry upload'}).count(),0)
  assert.ok(await run.isDisabled())
})

test('Launch confirmation preserves geometry and centers its pending indicator', { timeout: 45_000 }, async (t) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 700 }]) {
    const { page, fileInput, run } = await openLaunch(t)
    await page.setViewportSize(viewport)
    const reducedMotion = viewport.width < 400 ? 'reduce' : 'no-preference'
    await page.emulateMedia({ reducedMotion })
    const submitted = deferred(), release = deferred()
    t.after(() => release.resolve())
    await page.route('**/api/v1/runs', async route => {
      if (route.request().method() !== 'POST') return route.continue()
      submitted.resolve()
      await release.promise
      await route.continue()
    })
    await fileInput.setInputFiles(valid)
    await page.getByText('Approximate whole-workflow estimate').waitFor()
    const geometry = () => page.evaluate(() => {
      const button = document.querySelector('.launch-play')
      const settings = document.querySelector('.launch-settings')
      const marker = button.querySelector('svg, .shared-pending-indicator')
      const b = button.getBoundingClientRect(), m = marker.getBoundingClientRect(), s = settings.getBoundingClientRect()
      return { button: [b.width, b.height, b.x, b.y + window.scrollY], settings: s.height,
        center: [m.x + m.width/2 - b.x - b.width/2, m.y + m.height/2 - b.y - b.height/2],
        animation: getComputedStyle(marker).animationName, scrollWidth: document.documentElement.scrollWidth }
    })
    const idle = await geometry()
    await run.click()
    await submitted.promise
    await page.getByRole('status').filter({ hasText: 'Submitting the run' }).waitFor()
    const pending = await geometry()
    assert.deepEqual(pending.button, idle.button, 'Run button must stay fixed ' + JSON.stringify({idle,pending}))
    assert.equal(pending.settings, idle.settings, 'Feedback must not move surrounding content ' + JSON.stringify({idle,pending}))
    assert.ok(pending.center.every(value => Math.abs(value) <= 1), 'Spinner is centered ' + JSON.stringify(pending))
    assert.equal(pending.animation, reducedMotion === 'reduce' ? 'none' : 'shared-pending-turn')
    assert.ok(pending.scrollWidth <= viewport.width)
    release.resolve()
    await page.waitForURL(/\/runs\/[a-f\d-]+$/)
  }
})
