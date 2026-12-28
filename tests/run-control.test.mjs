import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5174'
const httpOrigin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
const runId = 'a1278c49-6704-568a-8d2b-3d7f954bd19f'
const nodeId = 'd0fd52a7-685c-5ac2-a72a-f7f4f9d88c97'
const endpoint = (base, path) => base + '/api/v1' + path
const fixtureUrl = new URL('../fixtures/ui-scenarios.json', import.meta.url)
const fixtures = JSON.parse(await readFile(fixtureUrl, 'utf8'))
const scenario = id => fixtures.scenarios.find(item => item.id === id).response

let browser
before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

test('VCP-08 · mock cancellation confirms, streams terminal state, and keeps completed work', async t => {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.goto(origin + '/runs/' + runId)
  await page.getByLabel('Email').fill('demo@example.test')
  await page.getByLabel('Password').fill('demo-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()

  const status = page.getByRole('status', { name: 'Run status' })
  await status.getByText('Running', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Filter · Running' }).click()
  await page.locator('.run-inspector > .run-diagnostics > summary').click()
  await page.getByRole('heading', { name: 'Attempt 1', exact: true }).waitFor()
  await page.getByText('Failed', { exact: true }).waitFor()
  await page.keyboard.press('Escape')

  const cancellationRequests = []
  page.on('request', request => {
    if (request.url().includes('/api/v1/mock/runs/' + runId + '/cancel')) cancellationRequests.push(request.method())
  })
  const cancel = page.getByRole('button', { name: 'Cancel run' })
  await cancel.click()
  const dialog = page.getByRole('dialog', { name: 'Cancel this run?' })
  await dialog.waitFor()
  await dialog.getByRole('button', { name: 'Keep running' }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual(cancellationRequests, [])
  await status.getByText('Running', { exact: true }).waitFor()

  await cancel.click()
  await page.getByRole('dialog', { name: 'Cancel this run?' }).getByRole('button', { name: 'Confirm cancellation' }).click()
  await status.getByText('Cancelling', { exact: true }).waitFor()
  await status.getByText('Cancelled', { exact: true }).waitFor()
  assert.deepEqual(cancellationRequests, ['POST'])
  await page.getByRole('button', { name: 'Validate · Succeeded' }).waitFor()

  await page.reload()
  await status.getByText('Cancelled', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Validate · Succeeded' }).waitFor()
})

test('VCP-08 · HTTP mode exposes no cancellation command for a terminal run even if a stale capability says true', async t => {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(6000)
  const session = scenario('session-active')
  const cancelled = {
    ...scenario('run-cancelled'),
    capabilities: { ...scenario('run-cancelled').capabilities, can_cancel: true },
  }
  const commands = []
  const corsHeaders = { 'Access-Control-Allow-Origin': httpOrigin, 'Access-Control-Allow-Credentials': 'true' }
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: session, headers: corsHeaders }))
  await page.route('**/api/v1/runs/' + runId, route => route.fulfill({ json: cancelled, headers: corsHeaders }))
  await page.route('**/api/v1/**/cancel', route => {
    commands.push(route.request().method())
    return route.fulfill({ status: 204 })
  })
  await page.goto(httpOrigin + '/runs/' + runId)
  await page.getByRole('heading', { name: 'CSV price processing' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Cancel run' }).count(), 0)
  assert.deepEqual(commands, [])
})
