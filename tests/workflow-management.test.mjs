import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5174'
const httpOrigin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
const api = (base, path) => base + '/api/v1' + path
const csvPath = fileURLToPath(new URL('../fixtures/input-valid.csv', import.meta.url))
const fixtures = JSON.parse(await readFile(new URL(
  '../fixtures/ui-scenarios.json', import.meta.url,
), 'utf8'))
let browser

before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

async function signedInPage(t) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  t.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(7000)
  const login = await page.request.post(api(origin, '/auth/login'), {
    headers: { origin }, data: { email: 'demo@example.test', password: 'demo-password' },
  })
  assert.equal(login.status(), 200)
  return page
}

async function saveWorkflow(page, name) {
  const operation = fixtures.operations.items.find(item => item.code === 'export')
  assert.ok(operation)
  const result = await page.request.post(api(origin, '/workflows'), {
    headers: { origin },
    data: {
      request_key: randomUUID(), name,
      graph: { nodes: [{
        client_id: 'export', operation_version_id: operation.id, title: 'Export',
        parameters: { delimiter: ',' }, position_x: 0, position_y: 0,
      }], edges: [] },
    },
  })
  assert.equal(result.status(), 201)
  return result.json()
}

async function startRun(page, versionId) {
  const upload = await page.request.post(api(origin, '/uploads'), {
    headers: { origin },
    multipart: {
      upload_request_key: randomUUID(),
      file: { name: 'input-valid.csv', mimeType: 'text/csv', buffer: await readFile(csvPath) },
    },
  })
  assert.equal(upload.status(), 201)
  const inputUploadId = (await upload.json()).id
  const forecast = await page.request.post(api(origin, `/workflow-versions/${versionId}/forecasts`), {
    headers: { origin }, data: { input_upload_id: inputUploadId },
  })
  assert.equal(forecast.status(), 200)
  const accepted = await page.request.post(api(origin, '/runs'), {
    headers: { origin },
    data: {
      workflow_version_id: versionId, input_upload_id: inputUploadId,
      priority: 'BALANCED', forecast_id: (await forecast.json()).id, request_key: randomUUID(),
    },
  })
  assert.equal(accepted.status(), 201)
  return (await accepted.json()).run_id
}

test('VCP-11-01 · mock search, sort, rename persists, and archive preserves saved version', async t => {
  const page = await signedInPage(t)
  const suffix = randomUUID().slice(0, 7)
  const firstName = 'History Alpha ' + suffix
  const secondName = 'History Zulu ' + suffix
  const first = await saveWorkflow(page, firstName)
  const second = await saveWorkflow(page, secondName)
  const runId = await startRun(page, first.version.id)
  await page.goto(origin + '/workflows')
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()

  const search = page.getByRole('searchbox', { name: 'Search loaded workflows' })
  await search.fill('History Alpha')
  await page.getByRole('button', { name: 'Open ' + firstName, exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Open ' + secondName, exact: true }).count(), 0)
  await search.fill('')

  await page.getByRole('button',{name:'List view',exact:true}).click()
  await page.getByRole('button',{name:'Sort loaded workflows',exact:true}).click()
  await page.getByRole('menuitemradio',{name:'Name A–Z',exact:true}).click()
  const rowsByName = await page.getByRole('table', { name: 'Saved workflows' }).locator('tbody tr').allTextContents()
  const alphaIndex = rowsByName.findIndex(text => text.includes(firstName))
  const zuluIndex = rowsByName.findIndex(text => text.includes(secondName))
  assert.ok(alphaIndex >= 0 && zuluIndex >= 0 && alphaIndex < zuluIndex)
  await page.getByRole('button',{name:'Sort loaded workflows',exact:true}).click()
  await page.getByRole('menuitemradio',{name:'Newest first',exact:true}).click()
  const rowsNewest = await page.getByRole('table', { name: 'Saved workflows' }).locator('tbody tr').allTextContents()
  assert.ok(rowsNewest.findIndex(text => text.includes(secondName)) < rowsNewest.findIndex(text => text.includes(firstName)))

  await page.getByRole('button', { name: 'Actions for ' + firstName, exact: true }).click()
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  await page.getByRole('heading', { name: 'Rename workflow' }).waitFor()
  const renamed = 'Renamed Alpha ' + suffix
  await page.getByRole('textbox', { name: 'Workflow name' }).fill(renamed)
  await page.getByRole('button', { name: 'Save name', exact: true }).click()
  await page.getByRole('button', { name: 'Open ' + renamed, exact: true }).waitFor()
  await page.reload()
  await page.getByRole('button', { name: 'Open ' + renamed, exact: true }).waitFor()

  await page.getByRole('button', { name: 'Actions for ' + renamed, exact: true }).click()
  await page.getByRole('menuitem', { name: 'Archive', exact: true }).click()
  await page.getByRole('heading', { name: 'Archive workflow' }).waitFor()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Open ' + renamed, exact: true }).waitFor()
  await page.getByRole('button', { name: 'Actions for ' + renamed, exact: true }).click()
  await page.getByRole('menuitem', { name: 'Archive', exact: true }).click()
  await page.getByRole('button', { name: 'Archive workflow', exact: true }).click()
  await page.getByRole('button', { name: 'Open ' + renamed, exact: true }).waitFor({ state: 'detached' })

  const stored = await (await page.request.get(api(origin, '/workflows/' + first.workflow.id))).json()
  const version = await (await page.request.get(api(origin, '/workflow-versions/' + first.version.id))).json()
  assert.ok(stored.archived_at)
  assert.equal(stored.id, first.workflow.id)
  assert.equal(version.id, first.version.id)
  assert.equal(version.workflow_id, first.workflow.id)
  assert.equal(version.graph.nodes[0].title, 'Export')
  assert.equal(second.workflow.id === first.workflow.id, false)
  await page.goto(origin + '/runs/' + runId)
  await page.locator('.run-summary-details > summary').click()
  await page.locator('.run-summary-details').getByText('v' + first.version.version + ' · ', {exact:false}).waitFor()
  await page.getByRole('status', { name: 'Run status' }).getByText('Completed', { exact: true }).waitFor()
})

test('VCP-11-01 · HTTP mode hides management controls and sends no mutation', async t => {
  const context = await browser.newContext()
  t.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(7000)
  const headers = {
    'Access-Control-Allow-Origin': httpOrigin,
    'Access-Control-Allow-Credentials': 'true',
  }
  await page.route('**/api/v1/auth/session', route => route.fulfill({
    json: fixtures.scenarios.find(item => item.id === 'session-active').response,
    headers,
  }))
  await page.route('**/api/v1/workflows', route => route.fulfill({
    json: fixtures.workflows, headers,
  }))
  const mutations = []
  page.on('request', request => {
    if (/\/api\/v1\/mock\/workflows\/[^/]+\/(rename|archive)$/.test(new URL(request.url()).pathname)) mutations.push(request.url())
  })
  await page.goto(httpOrigin + '/workflows')
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
  assert.equal(await page.getByRole('searchbox', { name: 'Search loaded workflows' }).count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Sort loaded workflows' }).count(), 0)
  await page.getByRole('button', { name: /^Actions for / }).first().click()
  assert.equal(await page.getByRole('menuitem', { name: 'Rename', exact: true }).count(), 0)
  assert.equal(await page.getByRole('menuitem', { name: 'Archive', exact: true }).count(), 0)
  await page.keyboard.press('Escape')
  assert.deepEqual(mutations, [])
})
