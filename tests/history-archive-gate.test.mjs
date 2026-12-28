import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

// This suite uses the real local dev:mock HTTP boundary, never staging or a
// browser-fulfilled response. Each seed is restored and rearchived through UI.
const origin = new URL(process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5207').origin
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname)) {
  throw new Error('Archive history tests require a loopback dev:mock URL.')
}
const api = path => origin + '/api/v1' + path
const button = (page, name) => page.getByRole('button', { name, exact: true })
const section = (page, name) => page.getByRole('navigation', { name: 'Workflow library sections', exact: true })
  .getByRole('button', { name, exact: true })
const action = async (page, title, name) => {
  await button(page, 'Actions for ' + title).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}
let browser
before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

async function read(page, path) {
  const response = await page.request.get(api(path))
  assert.equal(response.status(), 200, 'Owner-scoped local resource is readable: ' + path)
  return response.json()
}

for (const { name, viewport, seed } of [
  { name: 'desktop', viewport: { width: 1440, height: 900 }, seed: 'Archived workflow' },
  { name: 'phone', viewport: { width: 390, height: 844 }, seed: 'Archived price analysis' },
]) {
  test(`Archive history · ${name}: hidden Duplicate, unchanged source, Restore and active Duplicate`, { timeout: 45_000 }, async t => {
    const context = await browser.newContext({ viewport, serviceWorkers: 'block' })
    t.after(() => context.close())
    const external = [], errors = [], mutations = []
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) { external.push(url.origin); return route.abort() }
      return route.continue()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    page.on('pageerror', error => errors.push(String(error)))
    page.on('request', request => {
      const url = new URL(request.url())
      if (url.origin === origin && url.pathname.startsWith('/api/v1/') && request.method() !== 'GET') {
        mutations.push({ method: request.method(), path: url.pathname })
      }
    })
    const login = await page.request.post(api('/auth/login'), {
      headers: { origin }, data: { email: 'demo@example.test', password: 'demo-password' },
    })
    assert.equal(login.status(), 200)
    const archivedPage = await read(page, '/workflows?archived_only=true')
    const source = archivedPage.items.find(item => item.name === seed)
    assert.ok(source?.latest_version, 'A noncanonical archived seed has a saved version')
    const sourcePath = '/workflows/' + encodeURIComponent(source.id)
    const versionPath = '/workflow-versions/' + encodeURIComponent(source.latest_version.id)
    const before = await read(page, sourcePath)
    const originalVersion = await read(page, versionPath)
    assert.notEqual(before.archived_at, null)
    assert.equal(before.is_pinned, false)

    // Enter through the workflow library and its real archive section/menu.
    await page.goto(origin + '/workflows')
    await section(page, 'Archived').click()
    await page.getByRole('heading', { name: 'Archived workflows', exact: true }).waitFor()
    await button(page, 'Actions for ' + seed).click()
    assert.equal(await page.getByRole('menuitem', { name: /^(Duplicate|Copy)$/ }).count(), 0)
    assert.ok(await page.getByRole('menuitem', { name: 'Restore', exact: true }).isVisible())
    await page.getByRole('menuitem', { name: 'Run history', exact: true }).click()
    await page.getByRole('heading', { name: 'Run history', exact: true }).waitFor()
    await page.getByText('No runs yet.', { exact: true }).waitFor()
    assert.deepEqual(mutations, [], 'Viewing archive history never copies, restores or otherwise mutates')
    assert.deepEqual(await read(page, sourcePath), before, 'Archived owner metadata and pin are unchanged')
    assert.deepEqual(await read(page, versionPath), originalVersion, 'Original immutable version and graph are unchanged')

    await button(page, 'Workflows').click()
    await page.getByRole('navigation', { name: 'Workflow library sections', exact: true }).waitFor()
    await section(page, 'Archived').click()
    await action(page, seed, 'Restore')
    await page.getByRole('dialog', { name: 'Restore workflow', exact: true }).waitFor()
    assert.deepEqual(mutations, [], 'Opening Restore confirmation does not submit')
    await button(page, 'Restore workflow').click()
    await button(page, 'Actions for ' + seed).waitFor({ state: 'hidden' })
    await section(page, 'Active').click()
    await button(page, 'Open ' + seed).waitFor()
    const restored = await read(page, sourcePath)
    assert.equal(restored.archived_at, null)
    assert.equal(restored.is_pinned, false)
    assert.deepEqual(restored.latest_version, before.latest_version)
    await button(page, 'Actions for ' + seed).click()
    assert.ok(await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).isVisible())
    assert.equal(await page.getByRole('menuitem', { name: 'Restore', exact: true }).count(), 0)
    assert.deepEqual(mutations, [{ method: 'POST', path: '/api/v1/workflows/' + source.id + '/restore' }])

    // Return the local reusable fixture to archive without invoking Duplicate.
    await page.getByRole('menuitem', { name: 'Archive', exact: true }).click()
    await page.getByRole('dialog', { name: 'Archive workflow', exact: true }).waitFor()
    await button(page, 'Archive workflow').click()
    await button(page, 'Open ' + seed).waitFor({ state: 'hidden' })
    await section(page, 'Archived').click()
    await button(page, 'Actions for ' + seed).waitFor()
    const archivedAgain = await read(page, sourcePath)
    assert.notEqual(archivedAgain.archived_at, null)
    assert.equal(archivedAgain.is_pinned, false)
    assert.deepEqual(archivedAgain.latest_version, before.latest_version)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
    assert.deepEqual(external, [], 'No external browser requests')
    assert.deepEqual(errors, [], 'No browser JavaScript errors')
  })
}
