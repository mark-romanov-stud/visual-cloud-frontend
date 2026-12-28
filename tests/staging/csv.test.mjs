import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { isAbsolute, relative } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright'

const origin = 'http://127.0.0.1:5173'
const endpoint = path => `${origin}/api/v1${path}`
const fixture = name => fileURLToPath(new URL(`../../fixtures/${name}`, import.meta.url))
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const seededName = process.env.VCP_STAGING_WORKFLOW ?? 'Local smoke CSV'

async function credentials() {
  const path = process.env.VCP_SMOKE_ACCOUNTS_FILE
  assert.ok(path && isAbsolute(path), 'Specify an absolute VCP_SMOKE_ACCOUNTS_FILE outside the worktree.')
  const resolved = await realpath(path)
  const repo = fileURLToPath(new URL('../../', import.meta.url))
  const rel = relative(repo, resolved)
  assert.ok(rel.startsWith('..' + '/') || isAbsolute(rel), 'Keep real account credentials outside the repository.')
  // Read only the provided file; never print its contents or include it in reports.
  const { accounts } = JSON.parse(await readFile(resolved, 'utf8'))
  assert.ok(Array.isArray(accounts) && accounts.length === 2, 'Provide owner then viewer test accounts.')
  assert.ok(accounts.every(a => typeof a.email === 'string' && typeof a.password === 'string' && a.password.length > 0), 'Both test accounts need email and password.')
  assert.ok(accounts[0].email !== accounts[1].email, 'Owner and viewer must be distinct.')
  return accounts
}

async function login(page, account) {
  await page.goto(origin)
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('Password').fill(account.password)
  const response = page.waitForResponse(r => r.url() === endpoint('/auth/login') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  assert.equal((await response).status(), 200, 'Staging login must succeed.')
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
}

async function verifyResult(page, launchPath, id, input, expected, requireSse) {
  await page.getByRole('status', { name: 'Run status' }).getByText('Completed', { exact: true }).waitFor({ timeout: 120_000 })
  const count = await page.evaluate(runId => window.__vcpStagingEvents.filter(event => event.url.includes(`/runs/${runId}/events`) && event.type === 'run_snapshot').length, id)
  if (requireSse) assert.ok(count > 0, 'At least one actual run_snapshot SSE event must arrive.')
  // Use browser fetch rather than the separate Playwright APIRequestContext:
  // browsers accept Secure cookies on trustworthy loopback HTTP.
  const snapshot = await page.evaluate(async path => {
    const response = await fetch(path, { credentials: 'include' })
    const body = await response.json()
    return { status: response.status, versionId: body.run?.workflow_version_id, results: body.results?.map(v => ({ id: v.upload.id, name: v.upload.original_name, available: v.upload.availability.can_download })) }
  }, `/api/v1/runs/${id}`)
  assert.equal(snapshot.status, 200)
  assert.equal(snapshot.versionId, launchPath.split('/')[4])
  assert.equal(snapshot.results.length, 1)
  const file = snapshot.results[0]
  assert.ok(file.available && file.name.endsWith('.csv'), 'Expected a downloadable CSV result.')
  const button = page.getByRole('region', { name: 'Results' }).getByRole('button', { name: `Download ${file.name}`, exact: true })
  await button.waitFor()
  const outcome = Promise.all([
    page.waitForEvent('download', { timeout: 20_000 }),
    page.waitForResponse(r => r.url() === endpoint(`/uploads/${file.id}/download`) && r.request().method() === 'GET', { timeout: 20_000 }),
  ])
  const [[artifact, downloadResponse]] = await Promise.all([outcome, button.click()])
  assert.equal(downloadResponse.status(), 200)
  assert.equal(artifact.suggestedFilename(), file.name)
  const bytes = await readFile(await artifact.path())
  assert.deepEqual(bytes, await readFile(fixture(expected)))
  console.log(`${input}: ${file.name}, ${bytes.length} bytes; SHA256=${hash(bytes)}; ${requireSse ? `SSE snapshots=${count}` : 'resumed completed run (SSE not re-tested)'}.`)
  return { id, fileId: file.id }
}

async function acceptRun(page, launchPath, input, expected) {
  await page.goto(origin + launchPath)
  await page.getByRole('heading', { name: 'Input file' }).waitFor()
  await page.getByRole('region', { name: 'Input file' }).locator('input[type=file]').setInputFiles(fixture(input))
  const accepted = page.waitForResponse(r => r.url() === endpoint('/runs') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Run workflow' }).click({ timeout: 45_000 })
  const response = await accepted
  assert.equal(response.status(), 201)
  const { run_id: id } = await response.json()
  console.log(`${input}: accepted run ${id}.`)
  assert.equal(response.request().postDataJSON().workflow_version_id, launchPath.split('/')[4])
  return verifyResult(page, launchPath, id, input, expected, true)
}

test('Staging CSV A/B, exact bytes, SSE, session, and owner isolation', { timeout: 360_000 }, async () => {
  const [owner, viewer] = await credentials()
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  try {
    const first = await browser.newContext({ acceptDownloads: true })
    const page = await first.newPage()
    page.setDefaultTimeout(30_000)
    const unexpected = []
    page.on('request', request => {
      if (request.url().includes('/api/v1/') && !request.url().startsWith(origin + '/')) unexpected.push(new URL(request.url()).origin)
    })
    await page.addInitScript(() => {
      window.__vcpStagingEvents = []
      const NativeEventSource = window.EventSource
      window.EventSource = class extends NativeEventSource {
        constructor(url, options) {
          super(url, options)
          this.addEventListener('run_snapshot', () => window.__vcpStagingEvents.push({ url: String(url), type: 'run_snapshot' }))
        }
      }
    })
    await login(page, owner)
    await page.reload()
    await page.getByRole('heading', { name: 'My workflows' }).waitFor()
    const open = page.getByRole('button', { name: `Open ${seededName}`, exact: true })
    await open.waitFor()
    assert.equal(await open.count(), 1, 'Expected exactly one seeded CSV workflow.')
    await open.click()
    await page.getByRole('heading', { name: 'Prepare a new run' }).waitFor()
    const launchPath = new URL(page.url()).pathname
    assert.match(launchPath, /^\/workflows\/[^/]+\/versions\/[^/]+\/launch$/)
    let a
    const existing = process.env.VCP_STAGING_EXISTING_RUN_A
    if (existing) {
      assert.match(existing, /^[0-9a-f-]{36}$/i)
      await page.goto(origin + `/runs/${existing}`)
      a = await verifyResult(page, launchPath, existing, 'input-valid.csv', 'expected-output.csv', false)
    } else {
      a = await acceptRun(page, launchPath, 'input-valid.csv', 'expected-output.csv')
    }
    const b = await acceptRun(page, launchPath, 'input-repeat.csv', 'expected-repeat.csv')
    assert.notEqual(a.id, b.id)
    assert.deepEqual(unexpected, [], 'Browser requests must use the local proxy.')
    const second = await browser.newContext()
    const other = await second.newPage()
    other.setDefaultTimeout(30_000)
    await login(other, viewer)
    for (const run of [a, b]) {
      const denied = other.waitForResponse(r => r.url() === endpoint(`/runs/${run.id}`) && r.request().method() === 'GET')
      await other.goto(origin + `/runs/${run.id}`)
      assert.equal((await denied).status(), 404)
      await other.getByRole('alert').getByText('This run is unavailable.').waitFor()
      const fileStatus = await other.evaluate(async path => {
        const response = await fetch(path, { credentials: 'include' })
        return response.status
      }, `/api/v1/uploads/${run.fileId}/download`)
      assert.equal(fileStatus, 404)
    }
    await page.getByRole('button', { name: 'Profile' }).click()
    await page.getByRole('menuitem', { name: 'Log out' }).click()
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
    assert.equal(await page.evaluate(async () => (await fetch('/api/v1/auth/session', { credentials: 'include' })).status), 401)
    console.log('Both cross-account run/file pairs returned HTTP 404; logout returned HTTP 401.')
  } finally {
    await browser.close()
  }
})
