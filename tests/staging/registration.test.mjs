import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import { isAbsolute, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { chromium } from 'playwright'

const origin = 'http://127.0.0.1:5173'
const endpoint = path => origin + '/api/v1' + path

async function fillRegistration(page, account, confirmation = account.password) {
  await page.getByLabel('Email', { exact: true }).fill(account.email)
  await page.getByLabel('Username', { exact: true }).fill(account.username)
  await page.getByLabel('Password', { exact: true }).fill(account.password)
  await page.getByLabel('Confirm password', { exact: true }).fill(confirmation)
}

async function login(page, account) {
  await page.getByLabel('Email', { exact: true }).fill(account.email)
  await page.getByLabel('Password', { exact: true }).fill(account.password)
  const pending = page.waitForResponse(r => r.url() === endpoint('/auth/login') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  assert.equal((await pending).status(), 200)
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
}

async function existingAccount() {
  const path = process.env.VCP_REGISTRATION_EXISTING_ACCOUNT_FILE
  assert.ok(path && isAbsolute(path), 'Specify a private existing account JSON file outside the repository.')
  const resolved = await realpath(path)
  assert.ok(relative(fileURLToPath(new URL('../../', import.meta.url)), resolved).startsWith('../'))
  const account = JSON.parse(await readFile(resolved, 'utf8'))
  assert.ok(typeof account.email === 'string' && typeof account.password === 'string')
  return account
}

test('Staging registration: one synthetic account, 204, empty workspace, duplicate 409 and existing login', {
  timeout: 120_000, skip: process.env.VCP_STAGING_REGISTRATION !== '1',
}, async () => {
  const existing = await existingAccount()
  const suffix = randomBytes(6).toString('hex')
  const account = { username: 'fe-reg-' + suffix, email: 'fe-reg-' + suffix + '@example.invalid', password: randomBytes(24).toString('base64url') }
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  try {
    const page = await browser.newPage()
    let posts = 0
    page.on('request', r => { if (r.url() === endpoint('/auth/register') && r.method() === 'POST') posts++ })
    await page.goto(origin + '/login')
    await page.getByRole('link', { name: 'Create an account', exact: true }).click()
    await page.getByRole('heading', { name: 'Create your account' }).waitFor()
    await fillRegistration(page, account, 'mismatch')
    await page.getByRole('button', { name: 'Create account' }).click()
    await page.getByText('Passwords do not match.', { exact: true }).waitFor()
    assert.equal(posts, 0)
    await fillRegistration(page, account)
    const created = page.waitForResponse(r => r.url() === endpoint('/auth/register') && r.request().method() === 'POST')
    await page.getByRole('button', { name: 'Create account' }).click()
    const response = await created
    assert.equal(response.status(), 204)
    const payload = response.request().postDataJSON()
    assert.ok(Object.keys(payload).sort().join(',') === 'email,password,username'
      && payload.email === account.email && payload.username === account.username && payload.password === account.password)
    await page.getByText('Account created. Sign in with your email and password.').waitFor()
    assert.match(page.url(), /\/login$/)
    assert.equal(await page.evaluate(async () => (await fetch('/api/v1/auth/session', { credentials: 'include' })).status), 401)
    await login(page, account)
    await page.getByText('No workflows yet', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Profile' }).click()
    await page.getByRole('menuitem', { name: 'Log out' }).click()
    await page.getByRole('link', { name: 'Create an account', exact: true }).click()
    await fillRegistration(page, account)
    const duplicate = page.waitForResponse(r => r.url() === endpoint('/auth/register') && r.request().method() === 'POST')
    await page.getByRole('button', { name: 'Create account' }).click()
    assert.equal((await duplicate).status(), 409)
    await page.getByRole('alert').getByText('Account creation is unavailable. Check your details or sign in if you already have an account.').waitFor()
    assert.equal(posts, 2)
    await page.getByRole('link', { name: 'Back to sign in' }).click()
    await login(page, existing)
    await page.getByRole('button', { name: 'Profile' }).click()
    await page.getByRole('menuitem', { name: 'Log out' }).click()
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
    console.log('Verified: flag, client validation, HTTP 204, guest session, empty workspace, HTTP 409, existing login/logout. One synthetic account created; no workflows or runs.')
  } finally { await browser.close() }
})
