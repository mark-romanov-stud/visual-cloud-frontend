import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { fixture, installVisualFixtures } from './visual/fixtures.mjs'

const origin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'

test('Run activity explains skipped steps and missing AWS cost without changing diagnostic codes', { timeout: 30_000 }, async t => {
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  t.after(() => browser.close())
  for (const [width, colorScheme] of [[1440, 'light'], [390, 'dark']]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, colorScheme, hasTouch: width < 690 })
    try {
      page.setDefaultTimeout(5000)
      const { snapshot, unexpected } = await installVisualFixtures(page, origin, { run: 'run-no-eligible' })
      await page.goto(origin + '/runs/' + snapshot.run.id)
      const activity = page.getByRole('region', { name: 'Run activity' })
      await activity.getByText('PREVIOUS_BLOCK_FAILED', { exact: true }).first().waitFor()
      assert.equal(await activity.locator('.run-reasons li').filter({ hasText: 'An earlier block failed, so this block did not run.' }).count(), 3)
      const skipped = snapshot.nodes[1]
      const detail = fixture('node-selection-fallback')
      await page.route('**/api/v1/runs/' + snapshot.run.id + '/nodes/' + skipped.node_id, route => route.fulfill({ json: {
        ...detail, run_id: snapshot.run.id, node_id: skipped.node_id, execution_id: skipped.execution_id,
        status: skipped.status, status_reason: skipped.status_reason, decisions: [], attempts: [],
        operation: { code: 'filter', version: 1, parameters: {} },
      } }))
      await page.getByRole('button', { name: /filter · Skipped/i }).click()
      const inspector = page.getByRole('region', { name: 'Inspect block' })
      await inspector.locator('.run-inspector-primary').getByText('An earlier block failed, so this block did not run. PREVIOUS_BLOCK_FAILED', { exact: true }).waitFor()
      await inspector.getByRole('button', { name: 'Back to run' }).click()
      const local = fixture('run-metrics-late')
      local.measurements = { ...local.measurements, modeled_cost: null, cost_model: null, allocated_idle_cost: null, unavailable_reason: 'LOCAL_EXECUTION' }
      await page.route('**/api/v1/runs/' + local.run.id, route => route.fulfill({ json: local }))
      await page.goto(origin + '/runs/' + local.run.id)
      await activity.getByText('Local execution; modeled AWS cost is unavailable. LOCAL_EXECUTION', { exact: true }).waitFor()
      await activity.getByText('Run details', { exact: true }).click()
      const modeledCost = activity.getByText('Modeled cost', { exact: true }).locator('..').locator('dd')
      assert.equal(await modeledCost.textContent(), 'No data')
      assert.deepEqual(unexpected, [])
    } finally { await page.close() }
  }
})
