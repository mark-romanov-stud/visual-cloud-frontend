import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
const session = JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json', import.meta.url), 'utf8')).scenarios.find(item => item.id === 'session-active').response
const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Expose-Headers': 'Retry-After' }
const body = code => ({ error: { code, message: 'Backend response', field_errors: [] } })
let browser
before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

async function mockApi(page, { enabled = true, status = 200, register = () => ({ status: 204 }), login = () => ({ status: 200, json: session }) } = {}) {
  const requests = []
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    let answer
    if (path.endsWith('/auth/session')) answer = { status: 401, json: body('AUTH_REQUIRED') }
    else if (path.endsWith('/auth/registration')) answer = { status, json: { enabled } }
    else if (path.endsWith('/auth/password-reset')) answer = { status: 404, json: body('RESOURCE_UNAVAILABLE') }
    else if (path.endsWith('/auth/register')) { requests.push(request.postDataJSON()); answer = register() }
    else if (path.endsWith('/auth/login')) answer = login()
    else if (path.endsWith('/workflows')) answer = { json: { items: [], next_cursor: null } }
    else throw new Error('Unexpected API request: ' + path)
    await route.fulfill({ ...answer, headers: { ...cors, ...answer.headers } })
  })
  return requests
}
async function openForm(page) {
  await page.goto(origin + '/login')
  await page.getByRole('link', { name: 'Create an account', exact: true }).click()
  await page.getByRole('heading', { name: 'Create your account' }).waitFor()
  assert.match(page.url(), /\/register$/)
}
async function fill(page, password = 'example-password-15', confirm = password) {
  await page.getByLabel('Email', { exact: true }).fill('Tester@Example.Invalid')
  await page.getByLabel('Username', { exact: true }).fill('Test_User')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Confirm password', { exact: true }).fill(confirm)
}
const submit = page => page.getByRole('button', { name: 'Create account', exact: true }).click()

test('connected registration: validated payload, 204 check-email and separate existing-account sign-in', { timeout: 30_000 }, async t => {
  const page = await browser.newPage(); t.after(() => page.close())
  const requests = await mockApi(page)
  await openForm(page)
  await fill(page, 'short', 'different')
  await submit(page)
  await page.getByText('Passwords do not match.', { exact: true }).waitFor()
  await page.getByText('Use at least 15 characters.', { exact: true }).first().waitFor()
  assert.equal(await page.getByLabel('Password', { exact: true }).getAttribute('aria-invalid'), 'true')
  assert.equal(requests.length, 0)
  await fill(page)
  await page.getByLabel('Username').fill('!abc')
  await submit(page)
  assert.equal(await page.getByLabel('Username').getAttribute('aria-invalid'), 'true')
  assert.equal(requests.length, 0)
  await fill(page)
  await submit(page)
  await page.getByRole('heading', { name: 'Check your inbox' }).waitFor()
  assert.equal(await page.getByLabel('Email').inputValue(), 'tester@example.invalid')
  assert.equal(await page.getByRole('button', { name: /Send again in/ }).isDisabled(), true)
  assert.equal(await page.getByLabel('Password', { exact: true }).count(), 0)
  assert.match(page.url(), /\/login$/)
  assert.deepEqual(requests, [{ email: 'tester@example.invalid', username: 'test_user', password: 'example-password-15' }])
  await page.getByRole('button', { name: 'Back to sign in' }).click()
  await page.getByLabel('Email').fill('existing@example.invalid')
  await page.getByLabel('Password', { exact: true }).fill('example-password-15')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByText('No workflows yet', { exact: true }).waitFor()
})

for (const [status, code, message, headers] of [
  [400, 'INVALID_REQUEST', 'Check the information you entered and try again.', {}],
  [409, 'REGISTRATION_UNAVAILABLE', 'Account creation is unavailable. Change your email or username, or sign in if you already have an account.', {}],
  [429, 'REGISTRATION_RATE_LIMITED', 'Too many registration attempts. Please try again in 42 seconds.', { 'Retry-After': '42' }],
  [403, 'ORIGIN_FORBIDDEN', 'Registration is not available from this address. Open the official application and try again.', {}],
]) {
  test(`connected registration: ${status} stays on form`, { timeout: 20_000 }, async t => {
    const page = await browser.newPage(); t.after(() => page.close())
    const requests = await mockApi(page, { register: () => ({ status, json: body(code), headers }) })
    await openForm(page)
    await fill(page)
    await submit(page)
    await page.getByRole('alert').getByText(message, { exact: true }).waitFor()
    assert.match(page.url(), /\/register$/)
    assert.equal(requests.length, 1)
    assert.equal(await page.getByRole('button', { name: status === 429 ? /Try again in/ : 'Create account' }).isEnabled(), status !== 429)
  })
}

for (const [status, enabled] of [[200, false], [404, false], [503, false]]) {
  test(`connected registration: flag disabled or unavailable (${status}) keeps login usable`, { timeout: 20_000 }, async t => {
    const page = await browser.newPage(); t.after(() => page.close())
    const requests = await mockApi(page, { status, enabled })
    await page.goto(origin + '/register')
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
    assert.equal(await page.getByRole('link', { name: 'Create an account' }).count(), 0)
    assert.equal(await page.getByRole('heading', { name: 'Create your account' }).count(), 0)
    await page.getByLabel('Email').fill('existing@example.invalid')
    await page.getByLabel('Password', { exact: true }).fill('example-password-15')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.getByText('No workflows yet', { exact: true }).waitFor()
    assert.equal(requests.length, 0)
  })
}

test('FE-2.1 / FE-2.3a: light and dark auth, mobile touch targets, theme survives reload', { timeout: 30_000 }, async t => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', hasTouch: true, isMobile: true })
  t.after(() => page.close())
  await mockApi(page)
  await page.goto(origin + '/login')
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  const check = async mode => {
    assert.equal(await page.locator('html').getAttribute('data-theme'), mode)
    const result = await page.evaluate(() => {
      const button = document.querySelector('.login-form button[type=submit]')
      const rect = button.getBoundingClientRect()
      const style = getComputedStyle(button)
      function luminance(color) {
        const channels = color.match(/\d+/g).slice(0, 3).map(Number).map(v => {
          const n = v / 255
          return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
      }
      const colors = [luminance(style.color), luminance(style.backgroundColor)].sort((a,b) => b-a)
      return { width: rect.width, height: rect.height, overflow: document.documentElement.scrollWidth > innerWidth, contrast: (colors[0]+0.05)/(colors[1]+0.05) }
    })
    assert.ok(result.height >= 44 && result.width >= 44)
    assert.equal(result.overflow, false)
    assert.ok(result.contrast >= 4.5, 'Primary button contrast')
  }
  await check('dark')
  await page.getByRole('button', { name: 'Switch to light theme' }).click()
  await check('light')
  await page.getByRole('link', { name: 'Create an account', exact: true }).click()
  await page.getByRole('heading', { name: 'Create your account' }).waitFor()
  await check('light')
  await page.reload()
  await page.getByRole('heading', { name: 'Create your account' }).waitFor()
  await check('light')
  await page.getByRole('button', { name: 'Switch to dark theme' }).click()
  await check('dark')
})
