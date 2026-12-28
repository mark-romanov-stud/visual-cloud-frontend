import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5173'
const httpOrigin = process.env.VCP_HTTP_TEST_URL
let browser

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
})
after(async () => { await browser?.close() })

test('A15 · synthetic details and BE-11 aggregate phases have separate samples', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const requests = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/v1/research')) requests.push(request.url())
  })
  await page.goto(origin + '/research')
  await page.getByLabel('Email').fill('demo@example.test')
  await page.getByLabel('Password').fill('demo-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('heading', { name: 'Research comparison' }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/research')
  const table = page.getByRole('table', { name: 'Comparison by execution mode' })
  const checkModes = async () => assert.deepEqual(
    (await table.getByRole('rowheader').allTextContents()).map(text => text.split(/Synthetic example|Trial details/)[0]),
    ['Worker only', 'Lambda only', 'Fargate only', 'Auto balanced', 'Auto fastest', 'Auto cheapest'],
  )
  const mode = name => table.getByRole('row').filter({ has: page.getByRole('rowheader', { name }) })
  await page.getByText('Synthetic examples · illustrative values', { exact: true }).waitFor()
  await checkModes()
  assert.deepEqual((await mode(/Auto balanced/).getByRole('cell').allTextContents()).slice(3),
    ['7000', '2', '0.0014000000', '1'])
  assert.deepEqual((await mode(/Fargate only/).getByRole('cell').allTextContents()).slice(3),
    ['No data', '0', 'No data', '0'])
  await mode(/Auto balanced/).getByRole('button', { name: 'Trial details' }).click()
  const trials = page.getByRole('table', { name: 'Synthetic Auto balanced trials' })
  await trials.waitFor()
  assert.equal(await trials.getByRole('row').count(), 3)

  await page.getByLabel('Data source').selectOption('export')
  await page.getByText('Observed CSV runs · synthetic tariffs', { exact: true }).waitFor()
  await page.getByText('Evaluation · 24 conditions · 240 runs', { exact: true }).waitFor()
  await checkModes()
  assert.equal(await page.getByLabel('Workload').locator('option').count(), 4)
  await page.getByLabel('Workload').selectOption('LARGE / GROUPED')
  assert.deepEqual(await mode('Worker only').getByRole('cell').allTextContents(),
    ['15', '15', '0 / 0', '18352', '15', '0.004828385', '15'])
  await page.getByLabel('Phase').selectOption('CALIBRATION')
  await page.getByText('Calibration · 6 conditions · 30 runs', { exact: true }).waitFor()
  await checkModes()
  assert.equal(await page.getByLabel('Workload').locator('option').count(), 2)
  assert.equal(await table.getByText('No records in this group', { exact: true }).count(), 3)
  assert.equal(await page.getByRole('button', { name: 'Trial details' }).count(), 0)
  assert.equal(await trials.count(), 0)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
  assert.deepEqual(requests, [])
})

test('A15 · synthetic trial loading, demo details, retry, and empty states', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.goto(origin + '/research')
  await page.getByLabel('Email').fill('demo@example.test')
  await page.getByLabel('Password').fill('demo-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('heading', { name: 'Research comparison' }).waitFor()

  const detailsButton = page.getByRole('button', { name: 'Trial details' }).first()
  await detailsButton.click()
  await page.getByRole('status').getByText('Loading synthetic trials…', { exact: true }).waitFor()
  await page.getByRole('table', { name: 'Synthetic Auto balanced trials' }).waitFor()
  const demoButton = page.getByRole('button', { name: 'Open demo run 1' })
  await demoButton.click()
  await page.getByRole('heading', { name: 'Synthetic demo run 1' }).waitFor()
  await page.getByRole('button', { name: 'Back to trials' }).click()
  await page.getByRole('table', { name: 'Synthetic Auto balanced trials' }).waitFor()
  assert.equal(await demoButton.evaluate(element => element === document.activeElement), true)
  await demoButton.click()
  await page.getByRole('heading', { name: 'Synthetic demo run 1' }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await demoButton.evaluate(element => element === document.activeElement), true)

  await page.goto(origin + '/research?researchScenario=error')
  await page.getByRole('button', { name: 'Trial details' }).first().click()
  await page.getByRole('alert').getByText('Could not load synthetic trials.', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Retry' }).click()
  await page.getByRole('table', { name: 'Synthetic Auto balanced trials' }).waitFor()

  await page.goto(origin + '/research?researchScenario=empty')
  await page.getByRole('button', { name: 'Trial details' }).first().click()
  await page.getByText('No synthetic trials for this condition.', { exact: true }).waitFor()
})

test('A15 · HTTP mode displays published research without requesting an unavailable API', { skip: !httpOrigin }, async (t) => {
  const page = await browser.newPage()
  t.after(() => page.close())
  const fixtures = JSON.parse(await readFile(new URL(
    '../fixtures/ui-scenarios.json', import.meta.url,
  ), 'utf8'))
  const session = fixtures.scenarios.find(item => item.id === 'session-active').response
  await page.route('**/api/v1/auth/session', route => route.fulfill({
    json: session,
    headers: { 'Access-Control-Allow-Origin': httpOrigin, 'Access-Control-Allow-Credentials': 'true' },
  }))
  const requests = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/v1/research')) requests.push(request.url())
  })
  await page.goto(httpOrigin + '/research')
  await page.getByRole('heading', { name: 'Research', exact: true }).waitFor()
  await page.getByRole('heading', { name: 'Final B1 result' }).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Research', exact: true }).count(), 1)
  assert.equal(await page.getByRole('button', { name: 'Trial details' }).count(), 0)
  assert.deepEqual(requests, [])
})
