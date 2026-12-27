import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'

const read = name => readFile(new URL(`../fixtures/${name}`, import.meta.url))
const digest = value => createHash('sha256').update(value).digest('hex')

// Pin the handoff so changed evidence cannot silently be called the verified result.
test('Research published exports match the handoff, with separate phase counts and unrounded B1 outcomes', async () => {
  const observedBytes = await read('research-observed.json')
  const b1Bytes = await read('research-b1-full-cost.json')
  assert.equal(digest(observedBytes), 'f3de248b0d389ab392f2e1bd15f15e94238cc891c2d006b11443cadbd2981282')
  assert.equal(digest(b1Bytes), '0f8ef535fbc3d5e4370bf07889a3d94318b9a60e54377c73d1c37a8d5b4f77ce')
  const observed = JSON.parse(observedBytes)
  const b1 = JSON.parse(b1Bytes)
  assert.equal(observed.dataOrigin, 'REAL_MEASUREMENT')
  assert.deepEqual(observed.datasets.map(dataset => dataset.scenario), ['CSV', 'IMAGE'])
  for (const dataset of observed.datasets) {
    const counts = phase => {
      const rows = dataset.rows.filter(row => row.split === phase)
      return [rows.length, rows.reduce((total, row) => total + row.trials, 0)]
    }
    assert.deepEqual(counts('EVALUATION'), [24, 240])
    assert.deepEqual(counts('CALIBRATION'), [6, 30])
    assert.ok(dataset.rows.every(row => row.timeSampleCount <= row.trials && row.costSampleCount <= row.trials))
  }
  assert.equal(b1.dataOrigin, 'REAL_MEASUREMENT')
  assert.equal(b1.threshold, 1.2)
  assert.deepEqual([b1.confirmed, b1.required, b1.workloads, b1.passed], [6, 6, 8, true])
  assert.equal(b1.rows.filter(row => row.status === 'CONFIRMED' && row.timeRatio <= b1.threshold && typeof row.costRatioUpper === 'number' && row.costRatioUpper <= b1.threshold).length, b1.confirmed)
  assert.equal(b1.rows.filter(row => row.status === 'COST_UNCONFIRMED' && row.costRatioUpper === null).length, 1)
  assert.equal(b1.rows.filter(row => row.status === 'TIME_FAILED' && row.timeRatio > b1.threshold).length, 1)
})

const origin = process.env.VCP_HTTP_TEST_URL

test('HTTP Research: final full-cost and historical CSV/IMAGE phases are separate, no synthetic detail or Research API', { skip: !origin }, async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const fixtures = JSON.parse(await read('ui-scenarios.json'))
  const session = fixtures.scenarios.find(item => item.id === 'session-active').response
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: session,
    headers: { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' } }))
  const requests = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/v1/research')) requests.push(request.url())
  })
  await page.goto(origin + '/research')
  await page.getByRole('heading', { name: 'Research comparison' }).waitFor()
  await page.getByText('Target met', { exact: true }).waitFor()
  const b1 = page.getByRole('table', { name: 'Final full-cost B1 by workload' })
  assert.equal(await b1.getByRole('row').count(), 9)
  assert.equal(await b1.getByText('Confirmed', { exact: true }).count(), 6)
  assert.equal(await b1.getByText('Cost unconfirmed', { exact: true }).count(), 1)
  assert.equal(await b1.getByText('Time threshold missed', { exact: true }).count(), 1)
  assert.equal(await b1.getByText('Not confirmed', { exact: true }).count(), 2)
  assert.ok(await b1.getByText('1.1997×', { exact: true }).count())
  await page.getByLabel('Filter B1 by format').selectOption('IMAGE')
  assert.equal(await b1.getByRole('row').count(), 5)
  await b1.getByRole('button', { name: /^Review IMAGE/ }).first().click()
  await page.getByRole('dialog').getByText('Published workload-level evidence. Individual runs are not available in this export.').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const b1Download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export B1 results' }).click()
  const b1Export = JSON.parse(await readFile(await (await b1Download).path(), 'utf8'))
  assert.equal(b1Export.confirmed, 6)
  assert.equal(b1Export.selection.inputKind, 'IMAGE')
  assert.equal(b1Export.rows.length, 4)
  assert.ok(b1Export.rows.every(row => row.scenario === 'IMAGE'))
  await page.getByLabel('Filter B1 by format').selectOption('ALL')
  await page.getByText('Methodology', {exact:true}).click()
  await page.getByText('Full accounting includes compute, paid Worker idle, network, monitoring and storage.', {exact:false}).waitFor()

  const historical = page.getByRole('table', { name: 'Historical comparison by execution mode' })
  const mode = name => historical.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) })
  await page.getByText('Evaluation · 24 conditions · 240 runs · 240 verified correct', { exact: true }).waitFor()
  await page.getByRole('combobox', { name: /^Workload/ }).selectOption('LARGE / GROUPED')
  assert.deepEqual(await mode('Worker only').getByRole('cell').allTextContents(), ['15', '15', '15', '0 / 0', '18352', '15', '0.004828385', '15'])
  await page.getByLabel('Input kind').selectOption('IMAGE')
  await page.getByText('BE-12 IMAGE v2 observed', { exact: true }).waitFor()
  await page.getByRole('combobox', { name: /^Workload/ }).selectOption('LARGE / GROUPED')
  assert.deepEqual(await mode('Auto balanced').getByRole('cell').allTextContents(), ['15', '15', '15', '0 / 0', '0 / 0', '4789', '15', '0.000113033', '15'])
  await page.getByLabel('Include Fargate').uncheck()
  assert.equal(await mode('Fargate only').count(), 0)
  const historicalDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export comparison' }).click()
  const historicalExport = JSON.parse(await readFile(await (await historicalDownload).path(), 'utf8'))
  assert.deepEqual(historicalExport.selection, {scenario:'IMAGE',phase:'EVALUATION',workload:'LARGE / GROUPED',includeFargate:false})
  assert.equal(historicalExport.rows.length, 5)
  assert.ok(historicalExport.rows.every(row => row.mode !== 'FARGATE_ONLY' && row.split === 'EVALUATION'))
  await page.getByLabel('Include Fargate').check()

  await page.getByLabel('Phase').selectOption('CALIBRATION')
  await page.getByText('Calibration · 6 conditions · 30 runs · 30 verified correct', { exact: true }).waitFor()
  assert.equal(await page.getByRole('combobox', { name: /^Workload/ }).locator('option').count(), 2)
  assert.equal(await historical.getByText('No records in this workload and phase', { exact: true }).count(), 3)
  assert.equal(await page.getByRole('button', { name: 'Trial details' }).count(), 0)
  assert.equal(await page.getByText('Synthetic examples · illustrative values', { exact: true }).count(), 0)
  assert.deepEqual(requests, [])
  for (const viewport of [{ width: 390, height: 844 }, { width: 834, height: 1194 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `Page overflow at ${viewport.width}px`)
    assert.ok(await page.getByLabel('Phase').isVisible())
    assert.ok(await page.getByRole('link', { name: 'Research', exact: true }).isVisible())
  }
})
