import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5174'
const httpOrigin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
const fixture = (name) => fileURLToPath(new URL('../fixtures/' + name, import.meta.url))
const apiPath = (path) => origin + '/api/v1' + path
let browser

before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

async function openLaunch(t) {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(8000)
  const login = await page.request.post(apiPath('/auth/login'), {
    headers: { origin }, data: { email: 'demo@example.test', password: 'demo-password' },
  })
  assert.equal(login.status(), 200)
  const catalog = await page.request.get(apiPath('/operations'))
  const { items } = await catalog.json()
  const operation = items.find(({ code }) => code === 'export')
  assert.ok(operation)
  const saved = await page.request.post(apiPath('/workflows'), {
    headers: { origin }, data: {
      request_key: randomUUID(), name: 'S04 preview ' + randomUUID().slice(0, 8),
      graph: { nodes: [{ client_id: 'export', operation_version_id: operation.id, title: 'Export', parameters: { delimiter: ',' }, position_x: 0, position_y: 0 }], edges: [] },
    },
  })
  assert.equal(saved.status(), 201)
  const { workflow, version } = await saved.json()
  await page.goto(origin + `/workflows/${workflow.id}/versions/${version.id}/launch`)
  await page.getByRole('heading', { name: 'Input file' }).waitFor()
  return page
}

test('S04 · additional input previews stay local and do not submit a run', { timeout: 30_000 }, async (t) => {
  const page = await openLaunch(t)
  const apiRequests = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (/\/api\/v1\/(uploads|runs|workflow-versions\/.*forecasts)/.test(path)) apiRequests.push(path)
  })
  await page.getByText('Additional input preview', { exact: true }).click()
  await page.getByLabel('JSON file').setInputFiles({ name: 'valid.json', mimeType: 'application/json', buffer: Buffer.from('{"ok":true}') })
  await page.getByRole('status').getByText('Valid JSON syntax.', { exact: true }).waitFor()
  const exactLimitJson = Buffer.from('{}' + ' '.repeat(10 * 1024 * 1024 - 2))
  assert.equal(exactLimitJson.length, 10 * 1024 * 1024)
  await page.getByLabel('JSON file').setInputFiles({ name: 'exact-limit.json', mimeType: 'application/json', buffer: exactLimitJson })
  await page.getByRole('status').getByText('Valid JSON syntax.', { exact: true }).waitFor()
  const overLimitJson = Buffer.from('{}' + ' '.repeat(10 * 1024 * 1024 - 1))
  await page.getByLabel('JSON file').setInputFiles({ name: 'over-limit.json', mimeType: 'application/json', buffer: overLimitJson })
  await page.getByRole('alert').getByText('File exceeds 10 MiB.', { exact: true }).waitFor()
  await page.getByLabel('JSON file').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{oops') })
  await page.getByRole('alert').getByText('Invalid JSON syntax.', { exact: true }).waitFor()

  const pngDataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 5000
    canvas.height = 4000
    return canvas.toDataURL('image/png')
  })
  const png = Buffer.from(pngDataUrl.split(',')[1], 'base64')
  await page.getByLabel('Image file').setInputFiles({ name: 'exact-20m.png', mimeType: 'image/png', buffer: png })
  await page.getByRole('status').getByText('Image decoded locally · 5000 × 4000 pixels.', { exact: true }).waitFor()
  const aboveLimitDataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 5001
    canvas.height = 4000
    return canvas.toDataURL('image/png')
  })
  await page.getByLabel('Image file').setInputFiles({ name: 'over-20m.png', mimeType: 'image/png', buffer: Buffer.from(aboveLimitDataUrl.split(',')[1], 'base64') })
  await page.getByRole('alert').getByText('Image exceeds 20,000,000 decoded pixels.', { exact: true }).waitFor()
  await page.getByLabel('Image file').setInputFiles({ name: 'not-image.png', mimeType: 'image/png', buffer: Buffer.from('not an image') })
  await page.getByRole('alert').getByText('Invalid image or this browser could not decode it.', { exact: true }).waitFor()

  await page.getByLabel('HTTPS URL').fill('http://example.test')
  await page.getByRole('button', { name: 'Check HTTPS URL' }).click()
  await page.getByRole('alert').getByText('Enter a valid HTTPS URL.', { exact: true }).waitFor()
  await page.getByLabel('HTTPS URL').fill('https://example.test')
  await page.getByRole('button', { name: 'Check HTTPS URL' }).click()
  await page.getByRole('status').getByText('Valid HTTPS URL syntax.', { exact: true }).waitFor()
  assert.deepEqual(apiRequests, [])
})

test('S04 · HTTP capability gate keeps launch ready and hides additional input preview', { timeout: 20_000 }, async (t) => {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(8000)
  const { scenarios, operations } = JSON.parse(await readFile(fixture('ui-scenarios.json'), 'utf8'))
  const activeSession = scenarios.find(({ id }) => id === 'session-active').response
  const historical = scenarios.find(({ id }) => id === 'historical-version-preserved').response
  const workflow = {
    id: historical.workflow.id, name: historical.workflow.name,
    created_at: historical.run.accepted_at, archived_at: null,
    latest_version: { id: historical.workflow.version.id, version: historical.workflow.version.version, created_at: historical.run.accepted_at },
  }
  const version = {
    id: historical.workflow.version.id, version: historical.workflow.version.version,
    workflow_id: workflow.id, created_at: historical.run.accepted_at,
    published_at: historical.run.accepted_at,
    graph: historical.workflow.graph,
    operations: operations.items.filter(operation => historical.workflow.graph.nodes.some(node => node.operation_version_id === operation.id)),
  }
  const commonHeaders = { 'Access-Control-Allow-Origin': httpOrigin, 'Access-Control-Allow-Credentials': 'true' }
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: activeSession, headers: commonHeaders }))
  await page.route(`**/api/v1/workflows/${workflow.id}`, route => route.fulfill({ json: workflow, headers: commonHeaders }))
  await page.route(`**/api/v1/workflow-versions/${version.id}`, route => route.fulfill({ json: version, headers: commonHeaders }))
  const advancedRequests = []
  page.on('request', request => { if (/\/api\/v1\/(uploads|runs|workflow-versions\/.*forecasts)/.test(new URL(request.url()).pathname)) advancedRequests.push(request.url()) })
  await page.goto(httpOrigin + `/workflows/${workflow.id}/versions/${version.id}/launch`)
  await page.getByRole('heading', { name: 'Input file' }).waitFor()
  assert.equal(await page.getByText('Additional input preview', { exact: true }).count(), 0)
  assert.equal(await page.locator('.launch-page input[type=file]').count(), 1)
  assert.deepEqual(advancedRequests, [])
})
