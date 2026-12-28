import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'

const rawURL = process.env.VCP_MOCK_PARITY_URL
const origin = rawURL ? new URL(rawURL).origin : null
if (origin && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname)) throw Error('A loopback mock-parity URL is required')

test('Mock-parity · exact sample has server-provided recommendation; other uploads do not', { skip: !origin, timeout: 45_000 }, async t => {
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' })
  const external = []
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin !== origin) { external.push(route.request().url()); return route.abort() }
    return route.continue()
  })
  const page = await context.newPage()
  const login = await page.request.post(origin + '/api/v1/auth/login', {
    headers: { origin }, data: { email: 'demo@example.test', password: 'demo-password' },
  })
  assert.equal(login.status(), 200)
  await page.goto(origin + '/workflows')
  await page.getByRole('button', { name: 'Open CSV price processing', exact: true }).click()
  const forecast = () => page.waitForResponse(response => response.url().endsWith('/forecasts') && response.request().method() === 'POST')
  const uploaded = forecast()
  await page.getByRole('button', { name: 'Use sample CSV', exact: true }).click()
  const sampleResponse = await uploaded
  assert.equal(sampleResponse.status(), 200)
  const sample = await sampleResponse.json()
  assert.equal(sample.recommended_priority, 'CHEAPEST')
  assert.equal(sample.recommendation_reason, 'Lowest modeled cost at the same estimated time.')
  assert.match(sample.accounting_scope, /Example only/)
  await page.getByText('Recommended: Cheapest', { exact: true }).waitFor()
  const priority = page.getByRole('button', { name: /^Priority / })
  assert.match(await priority.getAttribute('aria-label'), /^Priority Balanced/)
  await priority.click()
  const menu = page.getByRole('menu', { name: 'Run mode' })
  assert.ok(await menu.getByRole('menuitemradio', { name: /Balanced/ }).getAttribute('aria-checked') === 'true')
  await menu.getByRole('menuitemradio', { name: /Cheapest/ }).click()
  assert.match(await priority.getAttribute('aria-label'), /^Priority Cheapest · Recommended/)
  // Same filename without exact bundled bytes and same bytes without exact filename
  // are not the approved forecast teaching scenario.
  const input = page.getByRole('region', { name: 'Input file' }).locator('input[type=file]')
  for (const [name, fixture] of [['sample.csv', 'input-empty-result.csv'], ['other.csv', 'input-valid.csv']]) {
    const next = forecast()
    await input.setInputFiles({ name, mimeType: 'text/csv', buffer: await readFile(new URL('../../fixtures/' + fixture, import.meta.url)) })
    const response = await next
    assert.equal(response.status(), 200)
    const result = await response.json()
    assert.equal(result.recommended_priority, undefined)
    await page.getByText('Approximate whole-workflow estimate').waitFor()
    await page.locator('.launch-recommendation-summary').waitFor({ state: 'detached' })
    assert.equal(await page.locator('.launch-recommendation-summary').count(), 0)
  }
  assert.deepEqual(external, [])
})
