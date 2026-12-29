import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { fixture, installVisualFixtures } from './visual/fixtures.mjs'

const origin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname)) throw new Error('Loopback only')
const output = process.env.VCP_OBSERVATION_SCREENSHOTS
const labels = ['Persistent worker', 'AWS Lambda', 'ECS Fargate']
const observationIds = ['00000000-0000-4000-8000-000000000381', '00000000-0000-4000-8000-000000000382', null]
const snapshot = fixture('run-running')
const detail = fixture('node-selection-fallback')
// Synthetic IDs exercise the actual HTTP decoder. They do not refer to published observations.
detail.decisions[0].candidates.forEach((candidate, i) => {
  candidate.observation_id = observationIds[i]
  candidate.sample_count = i < 2 ? 15 : 0
})

let browser
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  if (output) await mkdir(output, { recursive: true })
})
after(async () => { await browser?.close() })

async function open(theme, width, hasTouch) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch, colorScheme: theme, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  const { unexpected } = await installVisualFixtures(page, origin, { run: 'run-running', healthyRun: true })
  await page.route(`**/api/v1/runs/${detail.run_id}/nodes/${detail.node_id}`, route => route.fulfill({ json: detail }))
  await page.goto(`${origin}/runs/${snapshot.run.id}`)
  await page.getByRole('button', { name: 'Filter · Running' }).click()
  await page.getByText('Execution details', { exact: true }).click()
  const table = page.locator('.run-table-wrap').filter({ has: page.getByRole('columnheader', { name: 'Evidence' }) })
  await table.waitFor()
  await table.scrollIntoViewIfNeeded()
  return { page, table, unexpected }
}

async function shot(page, name) {
  if (output) {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: `${output}/${name}.png`, animations: 'disabled' })
  }
}

async function scrollRight(table) {
  await table.evaluate(el => { el.scrollLeft = el.scrollWidth })
  const bounds = await table.evaluate(el => ({ position: el.scrollLeft, maximum: el.scrollWidth - el.clientWidth }))
  assert.ok(bounds.maximum > 0)
  assert.ok(Math.abs(bounds.position - bounds.maximum) < 2)
}

async function assertPinned(table, row) {
  const bounds = await table.boundingBox()
  const cell = row.getByRole('rowheader')
  const rect = await cell.boundingBox()
  assert.ok(Math.abs(rect.x - bounds.x) < 2, `Environment column must stay visible: ${rect.x}, ${bounds.x}`)
  assert.ok(rect.x + rect.width <= bounds.x + bounds.width)
  assert.ok(await cell.evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.left + Math.min(r.width / 2, 20), r.top + 10))
  }), 'Pinned environment must paint above scrolled cells')
}

for (const theme of ['light', 'dark']) {
  test(`US16.1 · exact observation disclosure and persistent row identity on touch (${theme})`, { timeout: 30_000 }, async () => {
    for (const width of [320, 390]) {
      const { page, table, unexpected } = await open(theme, width, true)
      try {
        const row = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /Persistent worker/ }) })
        await row.scrollIntoViewIfNeeded()
        await shot(page, `${width}-${theme}-table-start`)
        const scrollArea = await table.boundingBox()
        await page.mouse.move(scrollArea.x + scrollArea.width - 12, Math.max(scrollArea.y + 12, 12))
        await page.mouse.wheel(1200, 0)
        await page.waitForFunction(() => document.querySelector('.run-candidate-table')?.parentElement.scrollLeft > 0)
        await scrollRight(table)
        await row.getByRole('cell').last().scrollIntoViewIfNeeded()
        await scrollRight(table)
        await shot(page, `${width}-${theme}-table-evidence`)
        const observation = row.getByRole('button', { name: `Observation ID for ${labels[0]}`, exact: true })
        await observation.waitFor()
        assert.match(await row.getByRole('cell').last().textContent(), /LIMITED · n=15/)
        const target = await observation.boundingBox()
        assert.ok(target.width >= 44 && target.height >= 44, 'Touch control must be at least 44 px')
        const pinned = await row.getByRole('rowheader').boundingBox()
        const container = await table.boundingBox()
        assert.ok(target.x >= pinned.x + pinned.width && target.x + target.width <= container.x + container.width + 1, 'Entire touch control must remain unobscured at right edge')
        await observation.tap()
        const exact = row.getByText(observationIds[0], { exact: true })
        await exact.waitFor()
        const code = await exact.boundingBox()
        assert.ok(code.x >= pinned.x + pinned.width && code.x + code.width <= container.x + container.width + 1, 'Full untruncated ID fits in the visible evidence area')
        assert.equal(await observation.getAttribute('aria-expanded'), 'true')
        await assertPinned(table, row)
        await shot(page, `${width}-${theme}-id-open`)
        await observation.tap()
        await exact.waitFor({ state: 'hidden' })
        assert.equal(await observation.getAttribute('aria-expanded'), 'false')
        const second = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /AWS Lambda/ }) })
        const secondControl = second.getByRole('button', { name: `Observation ID for ${labels[1]}`, exact: true })
        await secondControl.tap()
        await second.getByText(observationIds[1], { exact: true }).waitFor()
        await assertPinned(table, second)
        const excluded = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /ECS Fargate/ }) })
        assert.equal(await excluded.getByRole('button').count(), 0)
        await excluded.getByText('Observation ID: No data', { exact: true }).waitFor()
        await excluded.getByText('INPUT_TOO_LARGE', { exact: true }).waitFor()
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        assert.deepEqual(unexpected, [])
      } finally { await page.close() }
    }
  })

  test(`US16.1 · sequential keyboard disclosure, focus retained and ID remains exact (${theme})`, { timeout: 20_000 }, async () => {
    const { page, table, unexpected } = await open(theme, 1440, false)
    try {
      await table.focus()
      await page.keyboard.press('Tab')
      const control = table.getByRole('button', { name: `Observation ID for ${labels[0]}`, exact: true })
      assert.equal(await control.evaluate(el => document.activeElement === el), true)
      assert.ok(await control.evaluate(el => {
        const r = el.getBoundingClientRect()
        const cell = el.closest('tr').querySelector('th').getBoundingClientRect()
        return r.left >= cell.right && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      }), 'Keyboard focus must reveal the control, not leave it behind the pinned column')
      await page.keyboard.press('Enter')
      await table.getByText(observationIds[0], { exact: true }).waitFor()
      assert.equal(await control.getAttribute('aria-expanded'), 'true')
      await page.keyboard.press('Space')
      await table.getByText(observationIds[0], { exact: true }).waitFor({ state: 'hidden' })
      assert.equal(await control.evaluate(el => document.activeElement === el), true)
      await page.keyboard.press('Tab')
      const next = table.getByRole('button', { name: `Observation ID for ${labels[1]}`, exact: true })
      assert.equal(await next.evaluate(el => document.activeElement === el), true)
      await page.keyboard.press('Enter')
      await table.getByText(observationIds[1], { exact: true }).waitFor()
      assert.deepEqual(unexpected, [])
    } finally { await page.close() }
  })
}
