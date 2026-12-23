import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { test } from 'node:test'
import { chromium } from 'playwright'

const fixture = name => new URL('../fixtures/' + name, import.meta.url)
const expected = name => readFile(fixture(name))

async function getPort() {
  const net = createServer()
  net.listen(0, '127.0.0.1')
  await once(net, 'listening')
  const port = net.address().port
  await new Promise(resolve => net.close(resolve))
  return port
}

test('Built demo: isolated sessions, reusable CSV workflow, live SSE, exact downloads and history', { timeout: 100_000 }, async t => {
  let origin = process.env.VCP_DEMO_URL
  if (!origin) {
    const port = await getPort()
    origin = `http://127.0.0.1:${port}`
    const child = spawn(process.execPath, ['demo/server.mjs'], {
      env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DEMO_PUBLIC_ORIGIN: origin },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let logs = ''
    child.stdout.on('data', data => { logs += data })
    child.stderr.on('data', data => { logs += data })
    t.after(() => child.kill('SIGTERM'))
    for (let i = 0; i < 80; i++) {
      if (child.exitCode !== null) assert.fail('Demo server stopped: ' + logs)
      try { if ((await fetch(origin + '/healthz')).ok) break } catch {}
      if (i === 79) assert.fail('Demo server did not start: ' + logs)
      await new Promise(resolve => setTimeout(resolve, 200))
    }
  }
  origin = new URL(origin).origin
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE || undefined })
  t.after(() => browser.close())
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } })
  const other = await browser.newContext()
  t.after(() => Promise.all([context.close(), other.close()]))
  const page = await context.newPage()
  const second = await other.newPage()
  const externalRequests = []
  const pageErrors = []
  let sse = 0
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('request', request => {
    const url = new URL(request.url())
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== origin) externalRequests.push(request.url())
  })
  page.on('response', response => {
    if (new URL(response.url()).pathname.endsWith('/events') && response.status() === 200) sse++
  })
  await page.goto(origin + '/login')
  await page.getByRole('button', { name: 'Enter demo' }).click()
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
  const account = await (await page.request.get(origin + '/api/v1/auth/session')).json()
  await page.getByRole('button', { name: 'Open CSV price processing' }).click()
  const savedLaunch = page.url()
  assert.match(savedLaunch, /\/versions\/[a-f0-9-]+\/launch$/)

  async function run(sample, file) {
    await page.getByRole('button', { name: 'Use sample CSV ' + sample }).click()
    await page.getByRole('button', { name: 'Run workflow' }).click()
    await page.waitForURL(/\/runs\/[a-f0-9-]+$/)
    await page.getByRole('status', { name: 'Run status' }).getByText('Succeeded', { exact: true }).waitFor({ timeout: 25_000 })
    const runId = new URL(page.url()).pathname.split('/').at(-1)
    const snapshot = await (await page.request.get(origin + '/api/v1/runs/' + runId)).json()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('region', { name: 'Results' }).getByRole('button', { name: 'Download result.csv' }).click()
    const download = await downloadPromise
    const bytes = await readFile(await download.path())
    assert.deepEqual(bytes, await expected(file))
    return snapshot
  }

  const a = await run('A', 'expected-output.csv')
  await page.getByRole('button', { name: 'New run' }).click()
  await page.waitForURL(savedLaunch)
  const b = await run('B', 'expected-repeat.csv')
  assert.notEqual(a.run.id, b.run.id)
  assert.notEqual(a.run.input_upload_id, b.run.input_upload_id)
  assert.equal(a.run.workflow_version_id, b.run.workflow_version_id)
  assert.equal(a.workflow.version.id, b.workflow.version.id)
  assert.ok(sse >= 2, 'expected a successful event stream for each run')
  await page.reload()
  await page.getByRole('status', { name: 'Run status' }).getByText('Succeeded', { exact: true }).waitFor()
  await page.getByRole('link', { name: 'History' }).click()
  await page.getByRole('heading', { name: 'Run history' }).waitFor()
  const history = await (await page.request.get(origin + '/api/v1/mock/history')).json()
  for (const id of [a.run.id, b.run.id]) {
    assert.ok(history.items.some(item => item.run_id === id), 'own run missing from history')
    await page.locator(`a[href="/runs/${id}"]`).first().waitFor({ state: 'attached' })
  }
  await page.getByRole('link', { name: 'Research' }).click()
  await page.getByRole('heading', { name: /Research comparison/i }).waitFor()
  assert.equal((await page.request.get(origin + '/demo-files/input-valid.csv')).status(), 200)

  // A second visitor uses identical demo credentials but has different ownership and seed data.
  await second.goto(origin + '/login')
  await second.getByRole('button', { name: 'Enter demo' }).click()
  await second.getByRole('heading', { name: 'My workflows' }).waitFor()
  const otherAccount = await (await second.request.get(origin + '/api/v1/auth/session')).json()
  assert.notEqual(otherAccount.user.id, account.user.id)
  assert.equal((await second.request.get(origin + '/api/v1/runs/' + a.run.id)).status(), 404)
  const otherHistory = await (await second.request.get(origin + '/api/v1/mock/history')).json()
  assert.ok(!otherHistory.items.some(item => item.run_id === a.run.id || item.run_id === b.run.id))
  const foreign = await second.request.post(origin + '/api/v1/auth/login', {
    headers: { Origin: 'https://unrelated.example.test' },
    data: { email: 'demo@example.test', password: 'demo-password' },
  })
  assert.equal(foreign.status(), 403)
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
  assert.deepEqual(externalRequests, [], 'demo made external HTTP requests')
  assert.deepEqual(pageErrors, [], 'browser produced JavaScript errors')
})
