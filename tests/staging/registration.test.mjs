import assert from 'node:assert/strict'
import { readFile, realpath } from 'node:fs/promises'
import { isAbsolute, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { chromium } from 'playwright'

const origin = 'http://127.0.0.1:5173'
const endpoint = path => origin + '/api/v1' + path

async function existingAccount() {
  const path = process.env.VCP_REGISTRATION_EXISTING_ACCOUNT_FILE
  assert.ok(path && isAbsolute(path), 'Specify a private confirmed account JSON file outside the repository.')
  const resolved = await realpath(path)
  assert.ok(relative(fileURLToPath(new URL('../../', import.meta.url)), resolved).startsWith('../'))
  const account = JSON.parse(await readFile(resolved, 'utf8'))
  assert.ok(typeof account.email === 'string' && typeof account.password === 'string')
  return account
}

// The BE-14.8/9 handoff makes email verification mandatory. Do not create
// example.invalid users or submit real email/reset requests in this smoke.
test('Staging auth smoke: connected feature flags, public routes, and existing confirmed account login/logout', {
  timeout: 120_000, skip: process.env.VCP_STAGING_REGISTRATION !== '1',
}, async () => {
  const existing = await existingAccount()
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  try {
    const page = await browser.newPage()
    const mailMutations = []
    await page.route('**/api/v1/auth/**', route => {
      const req = route.request()
      const pathname = new URL(req.url()).pathname
      if (req.method() === 'POST' && /(?:\/register|\/email-verification\/|\/password-reset\/)/.test(pathname)) {
        mailMutations.push(pathname)
        return route.abort()
      }
      return route.continue()
    })
    await page.goto(origin + '/login')
    await page.getByRole('link', { name: 'Create an account', exact: true }).waitFor()
    await page.getByRole('link', { name: 'Forgot your password?', exact: true }).waitFor()
    await page.goto(origin + '/verify-email')
    await page.getByRole('heading', { name: 'Verify your email' }).waitFor()
    await page.reload()
    await page.getByRole('heading', { name: 'Verify your email' }).waitFor()
    await page.goto(origin + '/reset-password')
    await page.getByRole('heading', { name: 'Reset your password' }).waitFor()
    await page.reload()
    await page.getByRole('link', { name: 'Request a new link' }).waitFor()
    await page.getByRole('link', { name: 'Back to sign in' }).click()
    await page.getByLabel('Email', { exact: true }).fill(existing.email)
    await page.getByLabel('Password', { exact: true }).fill(existing.password)
    const pending = page.waitForResponse(r => r.url() === endpoint('/auth/login') && r.request().method() === 'POST')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    assert.equal((await pending).status(), 200)
    await page.getByRole('heading', { name: 'My workflows' }).waitFor()
    await page.getByRole('button', { name: 'Profile' }).click()
    await page.getByRole('menuitem', { name: 'Log out' }).click()
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
    assert.deepEqual(mailMutations, [])
    console.log('Verified existing confirmed account and public route availability only. Real mail delivery, verification and reset remain pending a dedicated SES-approved address and published frontend bundle.')
  } finally { await browser.close() }
})
