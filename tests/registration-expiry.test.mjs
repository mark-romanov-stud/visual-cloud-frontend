import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5174'
const httpOrigin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
const fixtureUrl = new URL('../fixtures/ui-scenarios.json', import.meta.url)
const scenarios = JSON.parse(await readFile(fixtureUrl, 'utf8')).scenarios
const expired = scenarios.find(({ id }) => id === 'run-output-expired').response
let browser

before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

test('S08 registration demo · mock layout, validation and isolated empty preview', { timeout: 20_000 }, async t => {
  const page = await browser.newPage()
  t.after(() => page.close())
  const requests = []
  page.on('request', request => { if (request.resourceType() !== 'document') requests.push(request.url()) })
  await page.goto(origin + '/login')
  await page.getByRole('link', { name: 'Create demo account' }).waitFor()
  requests.length = 0
  await page.getByRole('link', { name: 'Create demo account' }).click()
  assert.match(page.url(), /\/register$/)
  await page.getByRole('heading', { name: 'Registration demo' }).waitFor()

  const fields = ['Email', 'Username', 'Password', 'Confirm password']
  for (const label of fields) await page.getByLabel(label, { exact: true }).waitFor()
  const submit = page.getByRole('button', { name: 'Preview empty workspace' })
  await submit.click()
  assert.equal(await page.getByLabel('Email').evaluate(el => el.validity.valueMissing), true)
  await page.getByLabel('Email').fill('demo@example.test')
  await page.getByLabel('Username').fill('demo-user')
  await page.getByLabel('Password', { exact: true }).fill('example-password')
  await page.getByLabel('Confirm password', { exact: true }).fill('different-password')
  await submit.click()
  await page.getByRole('alert').getByText('Passwords do not match.', { exact: true }).waitFor()
  await page.getByLabel('Confirm password', { exact: true }).fill('example-password')
  await submit.click()
  await page.getByRole('heading', { name: 'Demo workspace' }).waitFor()
  await page.getByText('No workflows yet.', { exact: true }).waitFor()
  await page.getByRole('link', { name: 'Back to sign in' }).waitFor()
  assert.deepEqual(requests.filter(url => /\/api\/v1\/(?:auth|users|register)/.test(new URL(url).pathname)), [])
})

test('S08 registration · unavailable on HTTP and no registration request', { timeout: 15_000 }, async t => {
  const page = await browser.newPage()
  t.after(() => page.close())
  const requests = []
  await page.route('**/api/v1/auth/session', route => route.fulfill({
    status: 401,
    json: { error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.', field_errors: [] } },
    headers: { 'Access-Control-Allow-Origin': httpOrigin, 'Access-Control-Allow-Credentials': 'true' },
  }))
  await page.route('**/api/v1/auth/registration', route => route.fulfill({ status: 404, json: {},
    headers: { 'Access-Control-Allow-Origin': httpOrigin, 'Access-Control-Allow-Credentials': 'true' } }))
  await page.route('**/api/v1/auth/password-reset', route => route.fulfill({ status: 404, json: {},
    headers: { 'Access-Control-Allow-Origin': httpOrigin, 'Access-Control-Allow-Credentials': 'true' } }))
  page.on('request', request => { if (request.resourceType() !== 'document') requests.push(request.url()) })
  await page.goto(httpOrigin + '/login')
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Create an account' }).count(), 0)
  await page.goto(httpOrigin + '/register')
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(await page.getByRole('heading', { name: 'Registration demo' }).count(), 0)
  assert.deepEqual(requests.filter(url => /\/api\/v1\/register|\/api\/v1\/auth\/register/.test(new URL(url).pathname)), [])
})

test('A10 expired artifact · terminal run stays visible and download is unavailable', { timeout: 20_000 }, async t => {
  const page = await browser.newPage()
  t.after(() => page.close())
  const sessionActive = scenarios.find(({ id }) => id === 'session-active').response
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: sessionActive }))
  await page.route('**/api/v1/auth/login', route => route.fulfill({ status: 200, json: sessionActive }))
  await page.route('**/api/v1/runs/' + expired.run.id, route => route.fulfill({ json: expired }))
  await page.route('**/api/v1/runs/' + expired.run.id + '/events*', route => route.abort())
  const downloadRequests = []
  page.on('request', request => {
    if (/\/api\/v1\/uploads\/.*\/download/.test(request.url())) downloadRequests.push(request.url())
  })
  await page.goto(origin + '/runs/' + expired.run.id)
  await page.getByRole('status', { name: 'Run status' }).getByText('Succeeded', { exact: true }).waitFor({ timeout: 6_000 })
  const results = page.getByRole('region', { name: 'Results' })
  const download = results.getByRole('button', { name: 'Download result.csv' })
  await results.getByText('File expired.', { exact: true }).waitFor()
  assert.equal(await download.count(), 0)
  assert.deepEqual(downloadRequests, [])
})
