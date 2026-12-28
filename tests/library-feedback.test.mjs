import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_MOCK_PARITY_URL ?? process.env.VCP_HTTP_TEST_URL ?? process.env.VCP_TEST_URL
if (origin && !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname)) throw Error('A loopback mock-parity URL is required')
const button = (page, name) => page.getByRole('button', { name, exact: true })
const failure = { error: { code: 'SERVICE_UNAVAILABLE', message: 'The service is temporarily unavailable.', field_errors: [] } }

async function open(t, options = {}) {
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 390, height: 480 }, colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block', ...options })
  const external = [], errors = []
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) { external.push(url.origin); return route.abort() }
    return route.continue()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  page.on('pageerror', error => errors.push(String(error)))
  t.after(() => { assert.deepEqual(external, [], 'No external browser requests'); assert.deepEqual(errors, [], 'No browser exceptions') })
  await page.goto(origin + '/login')
  await button(page, 'Fill demo data').click()
  await button(page, 'Sign in').click()
  await button(page, 'Open CSV price processing').waitFor()
  return page
}

test('Library refresh failure retains confirmed rows, exact scroll and usable row actions', { skip: !origin, timeout: 60_000 }, async t => {
  const page = await open(t)
  const rowNames = await page.locator('.wf-title-button').allTextContents()
  assert.ok(rowNames.length >= 4, 'Use the existing synthetic library, without inventing records')
  await page.evaluate(() => window.scrollTo(0, Math.min(140, document.documentElement.scrollHeight - innerHeight)))
  const before = await page.evaluate(() => ({ scroll: scrollY, names: Array.from(document.querySelectorAll('.wf-title-button'), element => element.textContent) }))
  assert.ok(before.scroll > 0, 'Fixture must exercise an actually scrolled list')
  let calls = 0
  await page.route('**/api/v1/workflows**', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname !== '/api/v1/workflows' || url.searchParams.has('pinned_only')) return route.fallback()
    calls++
    return route.fulfill({ status: 503, json: failure })
  })
  const response = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/workflows' && response.status() === 503)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await response
  await page.getByRole('alert').getByText(/Showing previously loaded workflows/).waitFor()
  const after = await page.evaluate(() => ({ scroll: scrollY, names: Array.from(document.querySelectorAll('.wf-title-button'), element => element.textContent) }))
  assert.deepEqual(after, before, 'A failed same-query refresh must retain rows and exact scroll')
  assert.equal(calls, 1)
  assert.equal(await page.getByText('No workflows yet', { exact: true }).count(), 0)
  assert.equal(await page.getByText('No matching workflows.', { exact: true }).count(), 0)
  assert.equal(await button(page, 'Open CSV price processing').isEnabled(), true)
  await button(page, 'Actions for CSV price processing').click()
  assert.equal(await page.getByRole('menuitem', { name: 'Rename', exact: true }).isEnabled(), true)
  assert.equal(await page.getByRole('menuitem', { name: 'Unpin workflow', exact: true }).isEnabled(), true)
})

test('Pinned all-pages refresh commits atomically when a later page fails', { skip: !origin, timeout: 60_000 }, async t => {
  const page = await open(t, { viewport: { width: 1440, height: 900 }, colorScheme: 'light' })
  const response = await page.request.get(origin + '/api/v1/workflows?pinned_only=true')
  assert.equal(response.status(), 200)
  const published = await response.json()
  assert.ok(published.items.length >= 2, 'Use two existing pinned synthetic records')
  const cards = published.items.slice(0, 2)
  let failRefresh = false, pages = 0
  await page.route('**/api/v1/workflows**', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname !== '/api/v1/workflows' || !url.searchParams.has('pinned_only')) return route.fallback()
    pages++
    if (url.searchParams.has('cursor')) return failRefresh
      ? route.fulfill({ status: 503, json: failure })
      : route.fulfill({ json: { items: [cards[1]], next_cursor: null } })
    return route.fulfill({ json: { items: [cards[0]], next_cursor: 'feedback-next-page' } })
  })
  await page.reload()
  const pins = page.getByRole('list', { name: 'Pinned workflows', exact: true })
  for (const card of cards) await pins.getByRole('link', { name: card.name, exact: true }).waitFor()
  const before = await pins.getByRole('link').allTextContents()
  assert.deepEqual(before, cards.map(card => card.name))
  failRefresh = true
  const failed = page.waitForResponse(response => new URL(response.url()).searchParams.get('cursor') === 'feedback-next-page' && response.status() === 503)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await failed
  await button(page, 'Retry pins').waitFor()
  assert.deepEqual(await pins.getByRole('link').allTextContents(), before, 'A later-page error must not truncate the confirmed pin collection')
  assert.equal(await page.getByText('No pinned workflows', { exact: true }).count(), 0)
  assert.equal(pages, 4, 'Two complete cursor chains; no arbitrary automatic replay')
})
