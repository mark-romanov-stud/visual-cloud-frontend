import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { chromium } from 'playwright'

const root = path.resolve(fileURLToPath(new URL('../dist-static-demo/', import.meta.url)))
const fixture = name => readFile(new URL('../fixtures/' + name, import.meta.url))
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
  '.csv': 'text/csv', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }

// Deliberately only serves files and SPA navigation. API calls cannot succeed.
async function staticHost(t) {
  const requests = []
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname
    requests.push(pathname)
    if (req.method !== 'GET' || pathname.startsWith('/api/')) {
      res.writeHead(404).end(); return
    }
    const candidate = path.resolve(root, '.' + pathname)
    if (candidate !== root && !candidate.startsWith(root + path.sep)) {
      res.writeHead(404).end(); return
    }
    let file = candidate
    let bytes
    try { bytes = await readFile(file) } catch {
      if (path.extname(pathname) || !req.headers.accept?.includes('text/html')) {
        res.writeHead(404).end(); return
      }
      file = path.join(root, 'index.html')
      bytes = await readFile(file)
    }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store' }).end(bytes)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  return { origin: 'http://127.0.0.1:' + server.address().port, requests }
}

test('Static production demo: browser-only workflow, reuse, exact downloads, persistence, history and isolation', { timeout: 100_000 }, async t => {
  const local = process.env.VCP_STATIC_DEMO_URL ? undefined : await staticHost(t)
  const origin = new URL(process.env.VCP_STATIC_DEMO_URL ?? local.origin).origin
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE || undefined })
  t.after(() => browser.close())
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } })
  const other = await browser.newContext()
  t.after(() => Promise.all([context.close(), other.close()]))
  const page = await context.newPage()
  const second = await other.newPage()
  const network = [], errors = []
  for (const p of [page, second]) {
    p.setDefaultTimeout(10_000)
    p.on('request', request => {
      const url = new URL(request.url())
      if (['http:', 'https:'].includes(url.protocol) && (url.origin !== origin || url.pathname.startsWith('/api/'))) network.push(request.url())
    })
    p.on('pageerror', e => errors.push(e.message))
  }
  await page.goto(origin + '/login')
  await page.getByRole('button', { name: 'Enter demo' }).click()
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
  await page.getByRole('button', { name: 'Open CSV price processing' }).click()
  await page.waitForURL(/\/versions\/[a-f0-9-]+\/launch$/)
  const savedLaunch = page.url()
  assert.deepEqual(Buffer.from(await (await page.request.get(origin + '/demo-files/input-valid.csv')).body()), await fixture('input-valid.csv'))

  async function run(sample, file) {
    await page.getByRole('button', { name: 'Use sample CSV ' + sample }).click()
    await page.getByRole('button', { name: 'Run workflow' }).click()
    await page.waitForURL(/\/runs\/[a-f0-9-]+$/)
    const status = page.getByRole('status', { name: 'Run status' })
    await status.getByText('Running', { exact: true }).waitFor()
    await status.getByText('Succeeded', { exact: true }).waitFor({ timeout: 25_000 })
    const runUrl = page.url()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('region', { name: 'Results' }).getByRole('button', { name: 'Download result.csv' }).click()
    assert.deepEqual(await readFile(await (await downloadPromise).path()), await fixture(file))
    return runUrl
  }
  const a = await run('A', 'expected-output.csv')
  await page.getByRole('button', { name: 'New run' }).click()
  await page.waitForURL(savedLaunch)
  const b = await run('B', 'expected-repeat.csv')
  assert.notEqual(a, b)
  await page.reload()
  await page.getByRole('status', { name: 'Run status' }).getByText('Succeeded', { exact: true }).waitFor()
  const persistedDownload = page.waitForEvent('download')
  await page.getByRole('region', { name: 'Results' }).getByRole('button', { name: 'Download result.csv' }).click()
  assert.deepEqual(await readFile(await (await persistedDownload).path()), await fixture('expected-repeat.csv'))
  // Closing/reloading a browser cannot continue background execution: restore a recoverable failure.
  await page.getByRole('button', { name: 'New run' }).click()
  await page.waitForURL(savedLaunch)
  await page.getByRole('button', { name: 'Use sample CSV A' }).click()
  await page.getByRole('button', { name: 'Run workflow' }).click()
  await page.waitForURL(/\/runs\/[a-f0-9-]+$/)
  await page.getByRole('status', { name: 'Run status' }).getByText('Running', { exact: true }).waitFor()
  const interrupted = page.url()
  await page.reload()
  await page.getByRole('status', { name: 'Run status' }).getByText('Failed', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'New run' }).waitFor()
  await page.getByRole('link', { name: 'History' }).click()
  await page.getByRole('heading', { name: 'Run history' }).waitFor()
  for (const url of [a, b, interrupted]) await page.locator('a[href="' + new URL(url).pathname + '"]').first().waitFor({ state: 'attached' })
  // The explicitly synthetic retry/cancel example remains interactive in static mode.
  const scenarios = JSON.parse((await fixture('ui-scenarios.json')).toString('utf8'))
  const control = scenarios.scenarios.find(s => s.id === 'run-cancelling').response.run.id
  await page.locator('a[href="/runs/' + control + '"]:visible').first().click()
  const controlStatus = page.getByRole('status', { name: 'Run status' })
  await controlStatus.getByText('Running', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Cancel run' }).click()
  await page.getByRole('dialog', { name: 'Cancel this run?' }).getByRole('button', { name: 'Confirm cancellation' }).click()
  await controlStatus.getByText('Cancelling', { exact: true }).waitFor()
  await controlStatus.getByText('Cancelled', { exact: true }).waitFor()
  await page.reload()
  await controlStatus.getByText('Cancelled', { exact: true }).waitFor()
  await page.getByRole('link', { name: 'Research' }).click()
  await page.getByRole('heading', { name: /Research comparison/i }).waitFor()

  // UI-created workflows are also persistent, not only pre-seeded fixture data.
  await page.goto(origin + '/workflows/new')
  await page.getByLabel('Workflow name').fill('Browser-only workflow')
  await page.getByRole('button', { name: 'Add Validate block' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.waitForURL(/\/versions\/[a-f0-9-]+\/launch$/)
  const created = page.url()
  await page.goto(origin + '/workflows')
  await page.getByRole('button', { name: 'Open Browser-only workflow' }).click()
  await page.waitForURL(created)
  await page.goto(origin + '/workflows')
  await page.getByRole('button', { name: 'Rename Browser-only workflow' }).click()
  await page.getByRole('textbox', { name: 'Workflow name' }).fill('Browser-only renamed')
  await page.getByRole('button', { name: 'Save name', exact: true }).click()
  await page.getByRole('button', { name: 'Open Browser-only renamed' }).waitFor()
  await page.reload()
  await page.getByRole('button', { name: 'Open Browser-only renamed' }).waitFor()

  await second.goto(origin + '/login')
  await second.getByRole('button', { name: 'Enter demo' }).click()
  await second.getByRole('heading', { name: 'My workflows' }).waitFor()
  assert.equal(await second.getByRole('button', { name: 'Open Browser-only renamed' }).count(), 0)
  await second.getByRole('link', { name: 'History' }).click()
  await second.getByRole('table', { name: 'Run history' }).waitFor()
  for (const url of [a, b]) assert.equal(await second.locator('a[href="' + new URL(url).pathname + '"]').count(), 0)
  await second.getByRole('button', { name: 'Sign out' }).click()
  await second.getByRole('heading', { name: 'Sign in' }).waitFor()
  await second.getByRole('link', { name: 'Create demo account' }).click()
  await second.getByRole('heading', { name: 'Registration demo' }).waitFor()
  await second.getByLabel('Email', { exact: true }).fill('preview@example.test')
  await second.getByLabel('Username', { exact: true }).fill('preview')
  await second.getByLabel('Password', { exact: true }).fill('fictional-pass')
  await second.getByLabel('Confirm password', { exact: true }).fill('fictional-pass')
  await second.getByRole('button', { name: 'Preview empty workspace' }).click()
  await second.getByText('Preview of a new workspace. No account was created.').waitFor()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('button', { name: 'Enter demo' }).click()
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Open Browser-only renamed' }).count(), 0)
  assert.deepEqual(network, [], 'Static demo must not contact an API or external service')
  assert.deepEqual(errors, [], 'Browser produced JavaScript errors')
  if (local) assert.ok(!local.requests.some(p => p.startsWith('/api/')))
})
