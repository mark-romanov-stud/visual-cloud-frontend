import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5173'
const httpOrigin = process.env.VCP_HTTP_TEST_URL
const api = path => origin + '/api/v1' + path
const fixtures = JSON.parse(await readFile(new URL(
  '../fixtures/ui-scenarios.json', import.meta.url,
), 'utf8'))
const scenario = id => fixtures.scenarios.find(item => item.id === id).response
let browser

before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

async function signedInPage(t) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  t.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  const login = await page.request.post(api('/auth/login'), {
    headers: { origin }, data: { email: 'demo@example.test', password: 'demo-password' },
  })
  assert.equal(login.status(), 200)
  return page
}

test('VCP-07-01 · mock history filters and opens the exact run', async t => {
  const page = await signedInPage(t)
  const list = scenario('history-list')
  const completed = scenario('run-completed')
  const historical = scenario('historical-version-preserved')
  const failed = scenario('run-failed-input')
  const exactId = list.items[0].run_id
  assert.equal(completed.run.id, exactId)
  assert.equal(historical.run.workflow_version_id, list.items[0].workflow_version.id)
  const requested = []
  await page.route(url => url.origin === origin && url.pathname.startsWith('/api/v1/'), async route => {
    const path = new URL(route.request().url()).pathname
    requested.push(path)
    return route.continue()
  })
  await page.goto(origin + '/history')
  await page.getByRole('heading', { name: 'Run history' }).waitFor()
  // The heading is rendered while the mock history is still loading.
  const initialRun = page.getByRole('link', { name: new RegExp(exactId) })
  await initialRun.waitFor()
  assert.equal(await initialRun.count(), 1)
  const status = page.getByRole('combobox', { name: 'Status' })
  const priority = page.getByRole('combobox', { name: 'Priority' })
  await status.selectOption('FAILED')
  const failedLink = page.getByRole('link', { name: new RegExp(failed.run.id) })
  await failedLink.waitFor()
  await initialRun.waitFor({ state: 'hidden' })
  assert.equal(await failedLink.count(), 1)
  assert.equal(await initialRun.count(), 0)
  await status.selectOption('SUCCEEDED')
  await priority.selectOption('BALANCED')
  const runLink = page.getByRole('link', { name: new RegExp(exactId) })
  await runLink.waitFor()
  await runLink.click()
  await page.waitForURL(origin + '/runs/' + exactId)
  await page.getByText('CSV price processing', { exact: true }).waitFor()
  await page.locator('.run-summary-details > summary').click()
  await page.locator('.run-summary-details').getByText('v' + historical.workflow.version.version + ' · ', {exact:false}).waitFor()
  assert.equal(new URL(page.url()).pathname, '/runs/' + exactId)
  assert.ok(requested.includes('/api/v1/runs/' + exactId))
  assert.equal(historical.workflow.version.id, list.items[0].workflow_version.id)
})

test('VCP-07-01 · mock history error retries, empty state and page controls', async t => {
  const page = await signedInPage(t)
  const [first, second] = scenario('history-list').items
  await page.goto(origin + '/history?historyScenario=error')
  await page.getByRole('alert').getByText('Could not load run history.').waitFor()
  await page.getByRole('button', { name: 'Retry' }).click()
  await page.getByRole('table', { name: 'Run history' }).waitFor()

  await page.goto(origin + '/history?historyScenario=empty')
  await page.getByRole('status').getByText('No runs yet.').waitFor()
  assert.equal(await page.getByRole('table', { name: 'Run history' }).count(), 0)

  await page.goto(origin + '/history?historyScenario=paged')
  await page.getByRole('link', { name: new RegExp(first.run_id) }).waitFor()
  assert.equal(await page.getByRole('link', { name: new RegExp(second.run_id) }).count(), 0)
  await page.getByRole('button', { name: 'Next page' }).click()
  await page.getByRole('link', { name: new RegExp(second.run_id) }).waitFor()
  assert.equal(await page.getByRole('link', { name: new RegExp(first.run_id) }).count(), 0)
  await page.getByRole('button', { name: 'Previous page' }).click()
  await page.getByRole('link', { name: new RegExp(first.run_id) }).waitFor()
})

test('VCP-07-01 · HTTP mode hides History and makes its direct route unavailable', { skip: !httpOrigin }, async t => {
  const context = await browser.newContext()
  t.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  await page.route('**/api/v1/auth/session', route => route.fulfill({
    json: scenario('session-active'),
    headers: { 'Access-Control-Allow-Origin': httpOrigin, 'Access-Control-Allow-Credentials': 'true' },
  }))
  const historyRequests = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/v1/runs')) {
      historyRequests.push(request.url())
    }
  })
  await page.goto(httpOrigin + '/history')
  await page.getByRole('heading', { name: 'Resource unavailable' }).waitFor()
  assert.equal(await page.getByRole('link', { name: 'History', exact: true }).count(), 0)
  assert.deepEqual(historyRequests, [])
})
