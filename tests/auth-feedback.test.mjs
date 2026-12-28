import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_HTTP_TEST_URL
if (origin && !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname)) {
  throw new Error('Auth feedback fixtures require a loopback application URL')
}
const failure = (code, message = code) => ({ error: { code, message, field_errors: [] } })
let browser
before(async () => {
  if (origin) browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
})
after(async () => { await browser?.close() })

async function open(t, login) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', serviceWorkers: 'block' })
  t.after(() => context.close())
  const external = [], errors = []
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url())
    if (url.origin !== origin) { external.push(url.origin); return route.abort() }
    if (!url.pathname.startsWith('/api/v1/')) return route.continue()
    if (url.pathname === '/api/v1/auth/session') return route.fulfill({ status: 401, json: failure('AUTH_REQUIRED') })
    if (url.pathname === '/api/v1/auth/registration' || url.pathname === '/api/v1/auth/password-reset') {
      return route.fulfill({ json: { enabled: true } })
    }
    if (url.pathname === '/api/v1/auth/login') return login(route)
    return route.fulfill({ status: 404, json: failure('RESOURCE_UNAVAILABLE') })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => errors.push(String(error)))
  t.after(() => {
    assert.deepEqual(external, [], 'Browser requests stay on the loopback mock application')
    assert.deepEqual(errors, [], 'No browser JavaScript errors')
  })
  await page.goto(origin + '/login')
  await page.getByRole('heading', { name: 'Welcome back', exact: true }).waitFor()
  await page.getByRole('link', { name: 'Sign up', exact: true }).waitFor()
  await page.getByRole('link', { name: 'Forgot your password?', exact: true }).waitFor()
  await page.waitForFunction(() => document.fonts.status === 'loaded')
  return page
}
async function fill(page) {
  await page.getByLabel('Email', { exact: true }).fill('retained@example.invalid')
  await page.getByLabel('Password', { exact: true }).fill('retained-password')
}
const submit = page => page.getByRole('button', { name: 'Sign in', exact: true })

test('Auth feedback · pending sign-in keeps form geometry and unrelated navigation', { skip: !origin }, async t => {
  let release, started
  const gate = new Promise(resolve => { release = resolve })
  const requestStarted = new Promise(resolve => { started = resolve })
  t.after(() => release())
  const page = await open(t, async route => {
    started(); await gate
    await route.fulfill({ status: 503, json: failure('SERVICE_UNAVAILABLE', 'Sign-in is temporarily unavailable.') }).catch(() => {})
  })
  await fill(page)
  const controls = [
    page.locator('.login-form'), page.getByLabel('Email', { exact: true }), page.getByLabel('Password', { exact: true }),
    page.getByRole('link', { name: 'Forgot your password?', exact: true }), page.getByRole('link', { name: 'Sign up', exact: true }),
    page.locator('.login-form button[type="submit"]'),
  ]
  const before = await Promise.all(controls.map(control => control.boundingBox()))
  await submit(page).click(); await requestStarted
  const pending = page.getByRole('button', { name: 'Signing in…', exact: true })
  assert.equal(await pending.isDisabled(), true)
  assert.equal(await pending.getAttribute('aria-busy'), 'true')
  assert.ok(await pending.locator('[aria-hidden="true"]').count(), 'Spinner stays inside the submitting button')
  for (const link of [controls[3], controls[4]]) assert.equal(await link.isEnabled(), true)
  const during = await Promise.all(controls.map(control => control.boundingBox()))
  before.forEach((rect, index) => {
    assert.ok(rect && during[index])
    for (const dimension of ['x', 'y', 'width', 'height']) {
      assert.ok(Math.abs(rect[dimension] - during[index][dimension]) <= 1, `Control ${index} keeps ${dimension} while pending`)
    }
  })
  release()
  await page.getByRole('alert').getByText('The service is temporarily unavailable.', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('Email', { exact: true }).inputValue(), 'retained@example.invalid')
  assert.equal(await page.getByLabel('Password', { exact: true }).inputValue(), 'retained-password')
})

test('Auth feedback · inline validation focuses the field and retains input without a request', { skip: !origin }, async t => {
  let writes = 0
  const page = await open(t, route => { writes++; return route.fulfill({ status: 401, json: failure('INVALID_CREDENTIALS') }) })
  await submit(page).click()
  const email = page.getByLabel('Email', { exact: true }), password = page.getByLabel('Password', { exact: true })
  await page.getByRole('alert').getByText('Enter a valid email address.', { exact: true }).waitFor()
  assert.equal(await email.getAttribute('aria-invalid'), 'true')
  assert.equal(await email.getAttribute('aria-describedby'), 'login-email-error')
  assert.equal(await email.evaluate(node => node === document.activeElement), true)
  await email.fill('retained@example.invalid')
  await submit(page).click()
  await page.getByRole('alert').getByText('Enter your password.', { exact: true }).waitFor()
  assert.equal(await password.getAttribute('aria-invalid'), 'true')
  assert.equal(await password.getAttribute('aria-describedby'), 'login-password-error')
  assert.equal(await password.evaluate(node => node === document.activeElement), true)
  assert.equal(await email.inputValue(), 'retained@example.invalid')
  assert.equal(writes, 0)
  await password.fill('retained-password')
  await submit(page).click()
  await page.getByRole('alert').getByText('Email or password is incorrect.', { exact: true }).waitFor()
  assert.equal(await email.inputValue(), 'retained@example.invalid')
  assert.equal(await password.inputValue(), 'retained-password')
  assert.equal(writes, 1)
})

test('Auth feedback · exposed Retry-After limits submission while links remain available', { skip: !origin }, async t => {
  let writes = 0
  const page = await open(t, route => {
    writes++
    return route.fulfill({ status: 429, headers: { 'Retry-After': '37', 'Access-Control-Expose-Headers': 'Retry-After' }, json: failure('RATE_LIMITED') })
  })
  await fill(page); await submit(page).click()
  await page.getByRole('alert').getByText('Too many sign-in attempts. Please wait before trying again.', { exact: true }).waitFor()
  const retry = page.getByRole('button', { name: /^Try again in \d+s$/ })
  assert.equal(await retry.isDisabled(), true)
  assert.match(await retry.innerText(), /^Try again in 3[67]s$/)
  assert.equal(await page.getByRole('link', { name: 'Forgot your password?', exact: true }).isEnabled(), true)
  const signup = page.getByRole('link', { name: 'Sign up', exact: true })
  assert.equal(await signup.isEnabled(), true)
  assert.equal(await page.getByLabel('Email', { exact: true }).inputValue(), 'retained@example.invalid')
  assert.equal(await page.getByLabel('Password', { exact: true }).inputValue(), 'retained-password')
  // Even programmatic form submission cannot bypass the local server deadline.
  await page.locator('.login-form').evaluate(form => form.requestSubmit())
  assert.equal(writes, 1)
  await signup.click()
  await page.getByRole('heading', { name: 'Create your account', exact: true }).waitFor()
})
