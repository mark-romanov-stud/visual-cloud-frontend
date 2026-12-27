import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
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
  const page = await browser.newPage()
  t.after(() => page.close())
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
