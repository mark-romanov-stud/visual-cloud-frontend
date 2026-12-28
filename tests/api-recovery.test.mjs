import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
const session = JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json', import.meta.url), 'utf8')).scenarios.find(item => item.id === 'session-active').response
const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Expose-Headers': 'Retry-After' }
const body = code => ({ error: { code, message: 'Backend response', field_errors: [] } })
let browser
before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

async function open(t, handlers = {}) {
  const page = await browser.newPage(); t.after(() => page.close())
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const answer = handlers[path] ?? (path.endsWith('/auth/session') ? { status: 401, json: body('AUTH_REQUIRED') }
      : path.endsWith('/auth/registration') ? { json: { enabled: true } }
      : path.endsWith('/auth/login') ? { json: session }
      : path.endsWith('/workflows') ? { json: { items: [], next_cursor: null } }
      : { status: 404, json: body('RESOURCE_UNAVAILABLE') })
    if (typeof answer === 'function') return answer(route)
    return route.fulfill({ ...answer, headers: { ...cors, ...answer.headers } })
  })
  await page.goto(origin + '/login')
  return page
}

for (const [label, raw] of [['SPA HTML', '<html>Not an API response</html>'], ['empty body', '']]) {
  test(`Registration rejects HTTP 200 ${label}`, async t => {
    const page = await open(t, { '/api/v1/auth/register': { status: 200, body: raw, contentType: 'text/html' } })
    await page.getByRole('link', { name: 'Sign up', exact: true }).click()
    await page.getByLabel('Email', { exact: true }).fill('test@example.invalid')
    await page.getByLabel('Username', { exact: true }).fill('test_user')
    await page.getByLabel('Password', { exact: true }).fill('example-password-15')
    await page.getByLabel('Confirm password', { exact: true }).fill('example-password-15')
    await page.getByRole('button', { name: 'Create account', exact: true }).click()
    await page.getByRole('alert').getByText(/Could not create an account/).waitFor()
    assert.match(page.url(), /\/register$/)
    assert.equal(await page.getByText('Account created.', { exact: false }).count(), 0)
  })

  test(`Logout rejects HTTP 200 ${label}`, async t => {
    const page = await open(t, { '/api/v1/auth/session': { json: session }, '/api/v1/auth/logout': { status: 200, body: raw, contentType: 'text/html' } })
    await page.getByRole('heading', { name: 'My workflows' }).waitFor()
    await page.getByRole('button', { name: 'Profile' }).click()
    await page.getByRole('menuitem', { name: 'Log out' }).click()
    await page.getByRole('alert').getByText('The service returned an unexpected response.').waitFor()
    assert.match(page.url(), /\/workflows$/)
  })
}

test('Delayed sign-in keeps registration available and abandons stale result after navigation', async t => {
  let release, loginStarted
  const started = new Promise(resolve => { loginStarted = resolve })
  const gate = new Promise(resolve => { release = resolve }); t.after(release)
  const page = await open(t, { '/api/v1/auth/login': async route => {
    loginStarted(); await gate
    await route.fulfill({ status: 200, json: session, headers: cors }).catch(() => {})
  } })
  // Registration -> back-to-login populates browser history with both guest routes.
  await page.getByRole('link', { name: 'Sign up', exact: true }).click()
  await page.getByRole('link', { name: 'Sign in', exact: true }).click()
  await page.getByLabel('Email', { exact: true }).fill('test@example.invalid')
  await page.getByLabel('Password', { exact: true }).fill('example-password-15')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await started
  assert.equal(await page.getByRole('link', { name: 'Sign up', exact: true }).isVisible(), true)
  assert.equal(await page.getByRole('link', { name: 'Sign up', exact: true }).isEnabled(), true)
  await page.goBack()
  await page.getByRole('heading', { name: 'Create your account' }).waitFor()
  release()
  await page.waitForTimeout(100)
  assert.match(page.url(), /\/register$/)
  assert.equal(await page.getByRole('heading', { name: 'Create your account' }).count(), 1)
})

test('API facade rejects invalid JSON, classifies bounded hang and keeps XHR Retry-After', async t => {
  const page = await open(t, {
    '/api/v1/invalid-json': { status: 200, body: '<html>fallback</html>' },
    '/api/v1/hang': async route => { await new Promise(resolve => setTimeout(resolve, 600)); await route.abort().catch(() => {}) },
    '/api/v1/upload-error': { status: 429, json: body('RATE_LIMITED'), headers: { 'Retry-After': '37' } },
  })
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  const report = await page.evaluate(async () => {
    const { api } = await import('/src/api.ts')
    const capture = async call => {
      try { await call(); return { success: true } }
      catch (error) { return { code: error.code, status: error.status, retryable: error.retryable, retryAfter: error.retryAfter } }
    }
    const invalid = await capture(() => api.request('auth', '/invalid-json', () => null))
    const start = performance.now()
    const hang = await capture(() => api.request('auth', '/hang', value => value, { timeoutMs: 100 }))
    const elapsed = performance.now() - start
    const upload = await capture(() => api.upload('auth', '/upload-error', value => value, new FormData()))
    return { invalid, hang, elapsed, upload }
  })
  assert.deepEqual(report.invalid, { code: 'UNEXPECTED_RESPONSE', status: 502, retryable: false, retryAfter: undefined })
  assert.deepEqual(report.hang, { code: 'NETWORK_ERROR', status: 0, retryable: true, retryAfter: undefined })
  assert.ok(report.elapsed < 500, `deadline took ${report.elapsed}ms`)
  assert.equal(report.upload.status, 429)
  assert.equal(report.upload.retryAfter, '37')
})

test('App provides a recovery screen when lazy route import fails', async t => {
  const page = await open(t, { '/api/v1/auth/session': { json: session } })
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
  await page.route('**/src/workflows/WorkflowEditor.tsx*', route => route.abort())
  // Navigate without reloading: emulate a deployed bundle whose lazy editor chunk disappeared.
  await page.evaluate(() => {
    history.pushState({}, '', '/workflows/new')
    window.dispatchEvent(new Event('visual-cloud:location'))
  })
  await page.getByRole('heading', { name: 'Something went wrong' }).waitFor()
  await page.getByRole('button', { name: 'Reload application' }).waitFor()
})


test('API deadline includes response body and distinguishes explicit aborts', async t => {
  const page = await open(t)
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' })
    response.write('{"partial":') // Headers have arrived; the body never completes.
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  t.after(() => { server.closeAllConnections(); server.close() })
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  const report = await page.evaluate(async port => {
    const { api } = await import('/src/api.ts')
    const original = window.fetch
    window.fetch = (url, init) => typeof url === 'string' && url.endsWith('/slow-body')
      ? original(`http://127.0.0.1:${port}/`, init) : original(url, init)
    const capture = async call => {
      try { await call(); return { success: true } }
      catch (error) { return { code: error.code, name: error.name, retryable: error.retryable } }
    }
    try {
      const started = performance.now()
      const timed = await capture(() => api.request('auth', '/slow-body', value => value, { timeoutMs: 200 }))
      const elapsed = performance.now() - started
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 50)
      const aborted = await capture(() => api.request('auth', '/slow-body', value => value, { signal: controller.signal }))
      clearTimeout(timer)
      const resetTimer = setTimeout(() => api.reset(), 50)
      const reset = await capture(() => api.request('auth', '/slow-body', value => value))
      clearTimeout(resetTimer)
      return { timed, elapsed, aborted, reset }
    } finally { window.fetch = original }
  }, server.address().port)
  assert.deepEqual(report.timed, { code: 'NETWORK_ERROR', name: 'ApiError', retryable: true })
  assert.ok(report.elapsed >= 150 && report.elapsed < 1500, `body deadline took ${report.elapsed}ms`)
  assert.equal(report.aborted.name, 'AbortError')
  assert.equal(report.reset.name, 'AbortError')
})

test('Authentication changes revalidate other tabs and abort stale API work', async t => {
  const context = await browser.newContext(); t.after(() => context.close())
  const alice = { ...session, user: { ...session.user, id: 'alice', username: 'Alice' } }
  const bob = { ...session, user: { ...session.user, id: 'bob', username: 'Bob' } }
  let active = null
  const checks = new Map()
  let pendingStarted
  const started = new Promise(resolve => { pendingStarted = resolve })
  let release
  const gate = new Promise(resolve => { release = resolve }); t.after(release)
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    let answer
    if (path === '/api/v1/auth/session') {
      const page = request.frame().page()
      checks.set(page, (checks.get(page) ?? 0) + 1)
      answer = active ? { json: active } : { status: 401, json: body('AUTH_REQUIRED') }
    } else if (path === '/api/v1/auth/login') {
      active = bob; answer = { json: active }
    } else if (path === '/api/v1/auth/logout') {
      active = null; answer = { status: 204 }
    } else if (path === '/api/v1/auth/registration') answer = { json: { enabled: true } }
    else if (path === '/api/v1/auth/password-reset') answer = { json: { enabled: false } }
    else if (path === '/api/v1/workflows') answer = { json: { items: [], next_cursor: null } }
    else if (path === '/api/v1/pending-request') {
      pendingStarted(); await gate
      return route.fulfill({ json: {}, headers: cors }).catch(() => {})
    } else throw new Error('Unexpected request: ' + path)
    return route.fulfill({ ...answer, headers: cors })
  })
  const login = await context.newPage()
  await login.goto(origin + '/login')
  await login.getByRole('heading', { name: 'Welcome back' }).waitFor()
  // The shared session is restored as Alice in another tab; the first tab still
  // has its earlier guest UI. Logging in there as Bob rotates the shared cookie.
  active = alice
  const workspace = await context.newPage()
  await workspace.goto(origin + '/workflows')
  await workspace.getByText('Alice', { exact: true }).waitFor()
  const outcome = workspace.evaluate(async () => {
    const { api } = await import('/src/api.ts')
    try { await api.request('auth', '/pending-request', value => value); return 'completed' }
    catch (error) { return error.name }
  })
  await started
  await login.getByLabel('Email', { exact: true }).fill('bob@example.invalid')
  await login.getByLabel('Password', { exact: true }).fill('example-password-15')
  await login.getByRole('button', { name: 'Sign in', exact: true }).click()
  await workspace.getByText('Bob', { exact: true }).waitFor()
  assert.equal(await workspace.getByText('Alice', { exact: true }).count(), 0)
  assert.equal(await outcome, 'AbortError')
  release()
  await login.getByRole('button', { name: 'Profile' }).click()
  await login.getByRole('menuitem', { name: 'Log out' }).click()
  await workspace.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(await workspace.getByText('Bob', { exact: true }).count(), 0)
  assert.equal(checks.get(workspace), 3) // initial restore + the two external changes
  assert.equal(checks.get(login), 1) // no broadcast loop or self-revalidation
})
