import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
const session = JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json', import.meta.url), 'utf8')).scenarios.find(item => item.id === 'session-active').response
const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Expose-Headers': 'Retry-After' }
const error = (code, status, headers = {}) => ({ status, json: { error: { code, message: 'Backend response', field_errors: [] } }, headers })
const token = 'A'.repeat(43) // synthetic fixture, never a live credential
let browser
before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

async function fixtures(context, options = {}) {
  const calls = []
  await context.route('**/api/v1/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    calls.push({ path, method: req.method(), ...(req.method() === 'POST' ? { body: req.postDataJSON() } : {}) })
    let reply
    if (options[path]) reply = await options[path](req)
    else if (path === '/api/v1/auth/session') reply = error('AUTH_REQUIRED', 401)
    else if (path === '/api/v1/auth/login') reply = { json: session }
    else if (path === '/api/v1/auth/registration') reply = { json: { enabled: false } }
    else if (path === '/api/v1/auth/password-reset') reply = { json: { enabled: false } }
    else if (path === '/api/v1/workflows') reply = { json: { items: [], next_cursor: null } }
    else throw new Error('Unmocked API path: ' + path)
    return route.fulfill({ ...reply, headers: { ...cors, ...reply.headers } })
  })
  return calls
}
const posts = (calls, suffix) => calls.filter(({ method, path }) => method === 'POST' && path.endsWith(suffix))
async function open(t, options, contextOptions = {}) {
  const context = await browser.newContext(contextOptions)
  t.after(() => context.close())
  const calls = await fixtures(context, options)
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  return { page, context, calls }
}
async function signIn(page) {
  await page.getByLabel('Email', { exact: true }).fill('example@example.invalid')
  await page.getByLabel('Password', { exact: true }).fill('old-password') // no new-password minimum on login
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

test('FE-2.3c · unverified existing account with registration disabled, neutral resend and Retry-After', async t => {
  let tries = 0
  const { page, calls } = await open(t, {
    '/api/v1/auth/login': () => error('EMAIL_VERIFICATION_REQUIRED', 403),
    '/api/v1/auth/email-verification/resend': () => ++tries === 1 ? error('EMAIL_VERIFICATION_RATE_LIMITED', 429, { 'Retry-After': '1' }) : { status: 204 },
  })
  await page.goto(origin + '/login')
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Sign up' }).count(), 0)
  await signIn(page)
  await page.getByRole('heading', { name: 'Check your email' }).waitFor()
  assert.equal(await page.getByLabel('Email').inputValue(), 'example@example.invalid')
  assert.equal(await page.locator('input[type=password]').count(), 0)
  assert.equal(posts(calls, '/resend').length, 0)
  const send = page.getByRole('button', { name: 'Send email' })
  await send.click()
  await page.getByRole('alert').getByText(/Too many attempts/).waitFor()
  assert.equal(await page.getByRole('button', { name: /Send again in/ }).isDisabled(), true)
  await page.getByRole('button', { name: 'Send email' }).click()
  await page.getByRole('status').getByText('If this address is awaiting verification, an email will be sent.').waitFor()
  assert.ok(await page.getByRole('button', { name: /Send again in/ }).isDisabled())
  assert.deepEqual(posts(calls, '/resend').map(call => call.body), [{ email: 'example@example.invalid' }, { email: 'example@example.invalid' }])
})

test('login 403 ORIGIN_FORBIDDEN never enters email verification', async t => {
  const { page, calls } = await open(t, { '/api/v1/auth/login': () => error('ORIGIN_FORBIDDEN', 403) })
  await page.goto(origin + '/login')
  await signIn(page)
  await page.getByRole('alert').getByText('Sign-in is not available from this address. Open the official application and try again.', { exact: true }).waitFor()
  assert.equal(await page.getByRole('heading', { name: 'Welcome back' }).count(), 1)
  assert.equal(posts(calls, '/resend').length, 0)
})

test('mobile direct email confirmation: fragment removed, explicit 204, used link falls back and reload has no token', async t => {
  let confirmations = 0
  const { page, calls } = await open(t, {
    '/api/v1/auth/email-verification/confirm': () => ++confirmations === 1 ? { status: 204 } : error('EMAIL_VERIFICATION_INVALID', 410),
  }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const link = origin + '/verify-email#token=' + token
  await page.goto(link)
  const confirm = page.getByRole('button', { name: 'Confirm email' })
  await confirm.waitFor()
  assert.equal(page.url(), origin + '/verify-email')
  assert.deepEqual(calls, [], 'No session or POST before confirmation')
  assert.equal(await page.evaluate(token => JSON.stringify([localStorage, sessionStorage, history.state]).includes(token), token), false)
  const target = await confirm.boundingBox(); assert.ok(target.height >= 44 && target.width >= 44)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await confirm.click()
  await page.getByRole('heading', { name: 'Email confirmed' }).waitFor()
  assert.deepEqual(posts(calls, '/confirm').map(call => call.body), [{ token }])
  await page.reload()
  await page.getByRole('heading', { name: 'Verify your email' }).waitFor()
  assert.equal(posts(calls, '/confirm').length, 1)
  // Reopen the original synthetic link with a fresh document.
  await page.goto(origin + '/login')
  await page.goto(link)
  await confirm.click()
  await page.getByRole('alert').getByText(/no longer valid/).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Send email' }).count(), 1)
  assert.equal(posts(calls, '/confirm').length, 2)
})

test('reset request independent flag, neutral response and retry cooldown', async t => {
  const { page, calls } = await open(t, {
    '/api/v1/auth/password-reset': () => ({ json: { enabled: true } }),
    '/api/v1/auth/password-reset/request': () => ({ status: 204 }),
  })
  await page.goto(origin + '/login')
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Sign up' }).count(), 0)
  await page.getByRole('link', { name: 'Forgot your password?' }).click()
  await page.getByLabel('Email').fill('Missing@Example.Invalid')
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await page.getByRole('status').getByText('If recovery is available for this address, an email will be sent.').waitFor()
  assert.equal(await page.getByRole('button', { name: /Send again in/ }).isDisabled(), true)
  assert.deepEqual(posts(calls, '/password-reset/request').map(call => call.body), [{ email: 'missing@example.invalid' }])
})

test('direct reset is independent of request flag; mismatch and Unicode validation precede explicit POST', async t => {
  const { page, calls } = await open(t, {
    '/api/v1/auth/password-reset/confirm': () => ({ status: 204 }),
  })
  await page.goto(origin + '/reset-password#token=' + token)
  await page.getByRole('heading', { name: 'Set a new password' }).waitFor()
  assert.equal(page.url(), origin + '/reset-password')
  assert.equal(calls.length, 0)
  const save = page.getByRole('button', { name: 'Save password' })
  const password = page.getByLabel('New password', { exact: true })
  const repeat = page.getByLabel('Confirm password', { exact: true })
  await password.fill('😀'.repeat(14)); await repeat.fill('wrong')
  await save.click()
  await page.getByRole('alert').getByText('Use at least 15 characters.').waitFor()
  await page.getByRole('alert').getByText('Passwords do not match.').waitFor()
  assert.equal(posts(calls, '/confirm').length, 0)
  const valid = ' ' + '😀'.repeat(15) + ' '
  await password.fill(valid); await repeat.fill(valid)
  await save.click()
  await page.getByRole('heading', { name: 'Password changed' }).waitFor()
  assert.deepEqual(posts(calls, '/confirm').map(call => call.body), [{ token, new_password: valid }])
  assert.equal(await page.locator('input[type=password]').count(), 0)
  await page.reload()
  await page.getByRole('alert').getByText(/missing or invalid/).waitFor()
  assert.equal(posts(calls, '/confirm').length, 1)
})

test('reset 410 discards the token and offers a new request; disabled request page leaves sign-in available', async t => {
  const { page, calls } = await open(t, {
    '/api/v1/auth/password-reset/confirm': () => error('PASSWORD_RESET_INVALID', 410),
  })
  await page.goto(origin + '/reset-password#token=' + token)
  await page.getByLabel('New password').fill('example-password-15')
  await page.getByLabel('Confirm password').fill('example-password-15')
  await page.getByRole('button', { name: 'Save password' }).click()
  await page.getByRole('alert').getByText(/no longer valid/).waitFor()
  assert.equal(await page.locator('input[type=password]').count(), 0)
  await page.getByRole('link', { name: 'Request a new link' }).click()
  await page.getByRole('status').getByText(/currently unavailable/).waitFor()
  await page.getByRole('link', { name: 'Back to sign in' }).click()
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(posts(calls, '/password-reset/request').length, 0)
})

test('reset revalidates same-origin tabs without signing out an independent account', async t => {
  let active = true
  const owner = await browser.newContext()
  const other = await browser.newContext()
  t.after(() => Promise.all([owner.close(), other.close()]))
  const ownerCalls = await fixtures(owner, {
    '/api/v1/auth/session': () => active ? { json: session } : error('AUTH_REQUIRED', 401),
    '/api/v1/auth/password-reset/confirm': () => { active = false; return { status: 204 } },
  })
  const otherCalls = await fixtures(other, { '/api/v1/auth/session': () => ({ json: { ...session, user: { ...session.user, id: 'Other', username: 'Other' } } }) })
  const first = await owner.newPage()
  const unrelated = await other.newPage()
  await first.goto(origin + '/workflows')
  await unrelated.goto(origin + '/workflows')
  await first.getByRole('heading', { name: 'My workflows' }).waitFor()
  await unrelated.getByRole('heading', { name: 'My workflows' }).waitFor()
  const reset = await owner.newPage()
  await reset.goto(origin + '/reset-password#token=' + token)
  await reset.getByLabel('New password').fill('example-password-15')
  await reset.getByLabel('Confirm password').fill('example-password-15')
  await reset.getByRole('button', { name: 'Save password' }).click()
  await reset.getByRole('heading', { name: 'Password changed' }).waitFor()
  await first.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.ok(ownerCalls.filter(call => call.path.endsWith('/auth/session')).length >= 2)
  assert.equal(await unrelated.getByRole('heading', { name: 'My workflows' }).count(), 1)
  assert.equal(otherCalls.filter(call => call.path.endsWith('/auth/session')).length, 1)
  assert.equal(posts(ownerCalls, '/auth/logout').length, 0)
})

test('reset confirmation 429 and ambiguous server error do not trigger automatic retries', async t => {
  let tries = 0
  const { page, calls } = await open(t, {
    '/api/v1/auth/password-reset/confirm': () => ++tries === 1
      ? error('PASSWORD_RESET_RATE_LIMITED', 429, { 'Retry-After': '1' })
      : error('SERVICE_UNAVAILABLE', 503),
  })
  await page.goto(origin + '/reset-password#token=' + token)
  await page.getByLabel('New password').fill('example-password-15')
  await page.getByLabel('Confirm password').fill('example-password-15')
  await page.getByRole('button', { name: 'Save password' }).click()
  await page.getByRole('alert').getByText(/Too many attempts/).waitFor()
  assert.equal(await page.getByRole('button', { name: /Try again in/ }).isDisabled(), true)
  assert.equal(posts(calls, '/confirm').length, 1)
  await page.getByRole('button', { name: 'Save password' }).click()
  await page.getByRole('alert').getByText(/Try signing in with your new password before retrying/).waitFor()
  assert.equal(posts(calls, '/confirm').length, 2)
  await page.getByRole('link', { name: 'Back to sign in' }).click()
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(posts(calls, '/confirm').length, 2)
})

test('reset availability 404 is fail-closed but verification link remains public', async t => {
  const { page, calls } = await open(t, { '/api/v1/auth/password-reset': () => error('RESOURCE_UNAVAILABLE', 404) })
  await page.goto(origin + '/login')
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Forgot your password?' }).count(), 0)
  await page.goto(origin + '/verify-email#token=' + token)
  await page.getByRole('button', { name: 'Confirm email' }).waitFor()
  assert.equal(page.url(), origin + '/verify-email')
  assert.equal(posts(calls, '/confirm').length, 0)
})

test('late public flag 401 cannot abort a concurrent valid sign-in', async t => {
  let release
  const unavailable = new Promise(resolve => { release = resolve }); t.after(release)
  const { page } = await open(t, {
    '/api/v1/auth/password-reset': async () => { await unavailable; return error('AUTH_REQUIRED', 401) },
    '/api/v1/auth/login': async () => { release(); return { json: session } },
  })
  await page.goto(origin + '/login')
  await signIn(page)
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
})

test('FVA auth · connected sign-in never offers local sample credentials', async t => {
  const { page, calls } = await open(t, {
    '/api/v1/auth/registration': () => ({ json: { enabled: true } }),
    '/api/v1/auth/password-reset': () => ({ json: { enabled: true } }),
  }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await page.goto(origin + '/login')
  await page.getByRole('link', { name: 'Sign up' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Fill demo data' }).count(), 0)
  assert.equal(await page.getByText('Interactive demo · Use sample credentials only').count(), 0)
  assert.equal(posts(calls, '/login').length, 0)
  const toggle = await page.getByRole('button', { name: /Switch to .*theme/ }).boundingBox()
  assert.ok(toggle && toggle.width >= 44 && toggle.height >= 44)
  const input = await page.getByLabel('Email', { exact: true }).boundingBox()
  assert.ok(input && Math.abs(input.width - 346) < 1 && input.height >= 48)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
})

test('Registration and password reset announce one password hint or error at each viewport', { timeout: 45_000 }, async t => {
  for (const viewport of [{ width: 320, height: 740 }, { width: 1440, height: 900 }]) for (const colorScheme of ['dark', 'light']) {
    const { page, context, calls } = await open(t, { '/api/v1/auth/registration': () => ({ json: { enabled: true } }) }, { viewport, colorScheme, hasTouch: viewport.width === 320 })
    try {
      for (const kind of ['register', 'reset']) {
        await page.goto(origin + (kind === 'register' ? '/register' : '/reset-password#token=' + token))
        const password = page.getByLabel(kind === 'register' ? 'Password' : 'New password', { exact: true })
        await password.waitFor()
        const repeat = page.getByLabel('Confirm password', { exact: true })
        const hint = page.getByText('Use at least 15 characters.', { exact: true })
        const describe = () => password.evaluate(input => document.getElementById(input.getAttribute('aria-describedby'))?.textContent?.trim())
        assert.equal(await hint.count(), 1)
        assert.equal(await describe(), 'Use at least 15 characters.')
        if (kind === 'register') {
          await page.getByLabel('Email',{exact:true}).fill('valid@example.invalid')
          await page.getByLabel('Username',{exact:true}).fill('valid_user')
        }
        await password.fill('short')
        await repeat.fill('different')
        await page.getByRole('button',{name:kind === 'register' ? 'Create account' : 'Save password',exact:true}).click()
        await page.getByRole('alert').getByText('Use at least 15 characters.', { exact:true }).waitFor()
        assert.equal(await hint.count(),1)
        assert.equal(await password.getAttribute('aria-invalid'),'true')
        assert.match(await password.getAttribute('aria-describedby'), /-error$/)
        assert.equal(await describe(), 'Use at least 15 characters.')
        assert.equal(posts(calls,kind === 'register' ? '/register' : '/confirm').length,0)
        await password.fill('valid-password-123')
        assert.equal(await password.getAttribute('aria-invalid'),'false')
        assert.match(await password.getAttribute('aria-describedby'), /-hint$/)
        assert.equal(await hint.count(),1)
        assert.equal(await describe(),'Use at least 15 characters.')
      }
    } finally { await context.close() }
  }
})
