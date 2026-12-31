import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const origin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
const fixture = name => new URL('../fixtures/' + name, import.meta.url)
const { scenarios } = JSON.parse(await readFile(fixture('ui-scenarios.json'), 'utf8'))
const session = scenarios.find(({ id }) => id === 'session-active').response
const raw = await readFile(fixture('run-cancel-replay.sse'), 'utf8')
const [active, pending, cancelled] = raw.split(/\r?\n/).filter(line => line.startsWith('data:'))
  .map(line => JSON.parse(line.slice(5)))
const id = active.run.id
const path = '/api/v1/runs/' + id
const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' }
const acknowledgement = { run_id: id, status: 'RUNNING', cancel_requested_at: pending.run.cancel_requested_at }
const error = (code, message = 'Request unavailable.') => ({ error: { code, message, field_errors: [] } })
const reply = (route, status, json) => route.fulfill({ status, json, headers })

let browser
before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

// GET and POST use actual HTTP fetch with fixture routes; the controlled
// browser EventSource drives deterministic race order without backend timing.
async function setup(t, initial = active, viewport, entryPath = '/runs/' + id) {
  const page = await browser.newPage({ viewport })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  let current = initial
  let reads = 0
  const posts = []
  let post = route => reply(route, 202, acknowledgement)
  await page.addInitScript(() => {
    window.cancelStreams = []
    window.EventSource = class extends EventTarget {
      constructor(url) {
        super()
        this.url = String(url)
        this.readyState = 1
        window.cancelStreams.push(this)
      }
      close() { this.readyState = 2 }
      interrupt() { this.readyState = 0; this.onerror?.(new Event('error')) }
      open() { this.readyState = 1; this.onopen?.(new Event('open')) }
      frame(type, snapshot) {
        this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(snapshot), lastEventId: String(snapshot.revision) }))
      }
    }
  })
  await page.route('**/api/v1/auth/session', route => reply(route, 200, session))
  await page.route('**/api/v1/auth/registration', route => reply(route, 200, { enabled: false }))
  await page.route('**/api/v1/auth/password-reset', route => reply(route, 200, { enabled: false }))
  await page.route('**' + path, route => {
    reads++
    if (typeof current === 'number') return reply(route, current, error('RESOURCE_UNAVAILABLE'))
    return reply(route, 200, current)
  })
  await page.route('**' + path + '/cancel', route => {
    posts.push({ method: route.request().method(), body: route.request().postData() })
    return post(route)
  })
  await page.route('**/api/v1/mock/runs/**/cancel', route => {
    posts.push({ method: 'unexpected mock route' })
    return route.abort()
  })
  const status = label => page.getByRole('status', { name: 'Run status' }).getByText(label === 'Succeeded' ? 'Completed' : label, { exact: true })
  const waitRevision = revision => page.waitForFunction(value =>
    document.querySelector('.run-page[data-revision]')?.dataset.revision === String(value), revision)
  const frame = (snapshot, event = 'run_snapshot') => page.evaluate(({ snapshot, event }) =>
    window.cancelStreams.at(-1).frame(event, snapshot), { snapshot, event })
  async function confirm() {
    await page.getByRole('button', { name: 'Cancel run', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Cancel this run?' })
    await dialog.getByRole('button', { name: 'Confirm cancellation' }).click()
    return dialog
  }
  await page.goto(origin + entryPath)
  await waitRevision(initial.revision)
  if (['ACCEPTED', 'RUNNING'].includes(initial.run.status)) {
    await page.waitForFunction(() => window.cancelStreams.length === 1)
  }
  return { page, posts, status, waitRevision, frame, confirm, get reads() { return reads },
    current: value => { current = value }, onPost: handler => { post = handler } }
}

test('FE-2.7b · active 202 prevents duplicate requests, keeps finished work and waits for real terminal SSE', async t => {
  const h = await setup(t)
  const gate = Promise.withResolvers()
  t.after(() => gate.resolve())
  h.onPost(async route => { await gate.promise; return reply(route, 202, acknowledgement) })
  const dialog = await h.confirm()
  const confirmButton = dialog.getByRole('button', { name: 'Confirm cancellation' })
  await h.page.waitForFunction(() => Array.from(document.querySelectorAll('[role="dialog"] button'))
    .some(button => button.textContent === 'Confirm cancellation' && button.disabled))
  assert.equal(await confirmButton.isDisabled(), true)
  // MUI hides the background from the accessibility tree while this modal is open.
  // Inspect the status in the DOM to prove the pending POST has not changed it.
  assert.equal(await h.page.locator('[role="status"][aria-label="Run status"]').getByText('Running', { exact: true }).count(), 1)
  gate.resolve()
  await h.status('Cancelling').waitFor()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(await h.page.getByRole('button', { name: 'Cancel run', exact: true }).count(), 0)
  assert.deepEqual(h.posts, [{ method: 'POST', body: null }])
  await h.frame(pending)
  await h.waitRevision(pending.revision)
  await h.status('Cancelling').waitFor()
  await h.frame(cancelled)
  await h.status('Cancelled').waitFor()
  for (const [title, status] of [['validate', 'Succeeded'], ['filter', 'Cancelled'], ['transform', 'Skipped'], ['export', 'Skipped']]) {
    await h.page.getByRole('button', { name: title + ' · ' + status, exact: true }).waitFor()
  }
  assert.ok(await h.page.getByText('RUN_CANCELLED', { exact: true }).count() >= 1)
  await h.page.getByText('The run was cancelled. RUN_CANCELLED', { exact: true }).first().waitFor()
  assert.equal(await h.page.evaluate(() => window.cancelStreams[0].readyState), 2)
  h.current(cancelled)
  await h.page.reload()
  await h.status('Cancelled').waitFor()
  assert.equal(await h.page.evaluate(() => window.cancelStreams.length), 0)
  assert.equal(h.posts.length, 1)
})

test('FE-2.7b · queued cancellation can return terminal 200 on phone; no block starts', async t => {
  const queued = { ...active, run: { ...active.run, status: 'ACCEPTED', started_at: null },
    nodes: active.nodes.map(node => ({ ...node, status: 'PENDING', current_attempt: null })),
    intermediate_files: [] }
  const stopped = { ...cancelled, run: { ...cancelled.run, started_at: null },
    nodes: queued.nodes.map(node => ({ ...node, status: 'SKIPPED', status_reason: 'RUN_CANCELLED' })),
    intermediate_files: [] }
  const h = await setup(t, queued, { width: 390, height: 844 })
  await h.status('Accepted').waitFor()
  h.onPost(route => reply(route, 200, stopped))
  await h.confirm()
  await h.status('Cancelled').waitFor()
  assert.equal(await h.page.locator('[data-node-status="SKIPPED"]').count(), 4)
  assert.equal(await h.page.locator('[data-node-status="RUNNING"],[data-node-status="SUCCEEDED"]').count(), 0)
  assert.equal(await h.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
  assert.equal(h.posts.length, 1)
})

test('FE-2.7b · reload pending cancellation and resume from the actual revision', async t => {
  const h = await setup(t, pending)
  await h.status('Cancelling').waitFor()
  assert.equal(await h.page.getByRole('button', { name: 'Cancel run', exact: true }).count(), 0)
  assert.ok(await h.page.evaluate(() => window.cancelStreams[0].url.endsWith('after_revision=4')))
  await h.page.reload()
  await h.status('Cancelling').waitFor()
  await h.page.waitForFunction(() => window.cancelStreams.length === 1)
  await h.page.evaluate(() => window.cancelStreams[0].interrupt())
  await h.page.getByText(/Connection interrupted/).waitFor()
  await h.page.evaluate(() => window.cancelStreams[0].open())
  await h.frame(cancelled)
  await h.status('Cancelled').waitFor()
  assert.equal(await h.page.getByText(/Connection interrupted/).count(), 0)
  assert.deepEqual(h.posts, [])
})

test('FE-2.7b · delayed acknowledgement or older terminal reply cannot override newer succeeded SSE', async t => {
  for (const lateStatus of [202, 200]) {
    const h = await setup(t)
    const gate = Promise.withResolvers()
    const posted = Promise.withResolvers()
    t.after(() => gate.resolve())
    h.onPost(async route => {
      posted.resolve()
      await gate.promise
      return reply(route, lateStatus, lateStatus === 202 ? acknowledgement : cancelled)
    })
    await h.confirm()
    await posted.promise
    const succeeded = { ...cancelled, revision: cancelled.revision + 1,
      run: { ...cancelled.run, status: 'SUCCEEDED' },
      nodes: cancelled.nodes.map(node => ({ ...node, status: 'SUCCEEDED', status_reason: null })) }
    await h.frame(succeeded)
    await h.status('Succeeded').waitFor()
    const response = h.page.waitForResponse(response => response.url().endsWith(path + '/cancel') && response.status() === lateStatus)
    gate.resolve()
    await (await response).finished()
    await h.page.waitForTimeout(100) // Allow the POST body decoder/handler to settle after terminal paint.
    await h.waitRevision(succeeded.revision)
    assert.equal(await h.status('Succeeded').count(), 1)
    assert.equal(await h.status('Cancelling').count(), 0)
    assert.equal(await h.status('Cancelled').count(), 0)
    assert.equal(h.posts.length, 1)
  }
})

test('FE-2.7b · ambiguous failure reconciles GET; retry sends only the same cancel command', async t => {
  const h = await setup(t)
  h.onPost(route => h.posts.length === 1
    ? reply(route, 503, error('SERVICE_UNAVAILABLE'))
    : reply(route, 200, cancelled))
  const dialog = await h.confirm()
  await dialog.getByText(/Could not confirm cancellation/).waitFor()
  assert.ok(h.reads >= 2)
  assert.equal(h.posts.length, 1)
  await dialog.getByRole('button', { name: 'Confirm cancellation' }).click()
  await h.status('Cancelled').waitFor()
  assert.deepEqual(h.posts, [{ method: 'POST', body: null }, { method: 'POST', body: null }])
})

test('FE-2.7b · lost acknowledgement discovered in GET hides command without duplicate POST', async t => {
  const h = await setup(t)
  h.onPost(route => { h.current(pending); return route.abort() })
  await h.confirm()
  await h.status('Cancelling').waitFor()
  assert.equal(h.posts.length, 1)
  assert.ok(h.reads >= 2)
  assert.equal(await h.page.getByRole('button', { name: 'Cancel run', exact: true }).count(), 0)
  await h.frame(cancelled)
  await h.status('Cancelled').waitFor()
})

test('FE-2.7b · unsupported cancellation 404 refreshes and hides action; lost access hides data', async t => {
  for (const unavailableRun of [false, true]) {
    const h = await setup(t)
    h.onPost(route => {
      h.current(unavailableRun ? 404 : { ...active, revision: active.revision + 1,
        capabilities: { ...active.capabilities, can_cancel: false } })
      return reply(route, 404, error('RESOURCE_UNAVAILABLE'))
    })
    await h.confirm()
    if (unavailableRun) {
      await h.page.getByText('This run is unavailable.').waitFor()
      assert.equal(await h.page.getByRole('heading', { name: active.workflow.name }).count(), 0)
    } else {
      await h.waitRevision(active.revision + 1)
      await h.status('Running').waitFor()
      await h.page.getByText('Cancellation is unavailable for this run.').waitFor()
    }
    assert.equal(await h.page.getByRole('button', { name: 'Cancel run', exact: true }).count(), 0)
    assert.equal(h.posts.length, 1)
    assert.ok(h.reads >= 2)
  }
})

test('FE-2.7b · cancellation 401 returns to sign in and clears protected run', async t => {
  const h = await setup(t)
  h.onPost(route => reply(route, 401, error('AUTH_REQUIRED', 'Sign in to continue.')))
  await h.confirm()
  await h.page.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
  assert.equal(await h.page.getByRole('heading', { name: active.workflow.name }).count(), 0)
  assert.equal(h.posts.length, 1)
})


test('FE-2.7b review · late POST 404 rechecks ownership even after terminal SSE', async t => {
  const h = await setup(t)
  const gate = Promise.withResolvers()
  const posted = Promise.withResolvers()
  t.after(() => gate.resolve())
  h.onPost(async route => {
    posted.resolve()
    await gate.promise
    h.current(404)
    return reply(route, 404, error('RESOURCE_UNAVAILABLE'))
  })
  await h.confirm()
  await posted.promise
  await h.frame(cancelled)
  await h.status('Cancelled').waitFor()
  gate.resolve()
  await h.page.getByText('This run is unavailable.').waitFor()
  assert.equal(await h.page.getByRole('heading', { name: active.workflow.name }).count(), 0)
  assert.equal(await h.status('Cancelled').count(), 0)
  assert.ok(h.reads >= 2)
  assert.equal(h.posts.length, 1)
})

test('FE-2.7b review · stale refresh callback coalesces behind pending POST, preserving event stream', async t => {
  const harness = '/tests/component-harness/run-cancel-race.html?runId=' + id
  const h = await setup(t, active, undefined, harness)
  const gate = Promise.withResolvers()
  const posted = Promise.withResolvers()
  t.after(() => gate.resolve())
  h.onPost(async route => {
    posted.resolve()
    await gate.promise
    h.current(pending)
    return reply(route, 202, acknowledgement)
  })
  await h.page.getByRole('button', { name: 'Cancel directly' }).click()
  await posted.promise
  const refresh = h.page.getByRole('button', { name: 'Refresh captured callback' })
  await refresh.click()
  await refresh.click()
  assert.equal(h.reads, 1, 'stale refresh must not restart GET/SSE while POST is pending')
  assert.equal(await h.page.evaluate(() => window.cancelStreams.length), 1)
  assert.equal(await h.page.locator('.run-page').getAttribute('data-cancel-requesting'), 'true')
  gate.resolve()
  await h.page.waitForFunction(() => {
    const run = document.querySelector('.run-page')
    return run?.dataset.cancelRequesting === 'false' && run.dataset.refreshVersion === '1'
  })
  await h.status('CANCELLING').waitFor()
  assert.equal(h.reads, 2, 'coalesced refresh uses one authoritative read')
  assert.equal(await h.page.evaluate(() => window.cancelStreams.length), 1)
  await h.frame(cancelled)
  await h.status('CANCELLED').waitFor()
  assert.equal(h.posts.length, 1)
})
