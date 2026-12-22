import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5173'
const apiPath = (path) => origin + '/api/v1' + path
let browser

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
})

after(async () => {
  await browser?.close()
})

async function mockSession(t) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  t.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(8_000)
  const response = await page.request.post(apiPath('/auth/login'), {
    headers: { origin },
    data: { email: 'demo@example.test', password: 'demo-password' },
  })
  assert.equal(response.status(), 200)
  return { context, page }
}

function block(page, name) {
  return page.locator('.react-flow__node').filter({ has: page.getByText(name, { exact: true }) })
}

function saveButton(page) {
  return page.getByRole('button', { name: 'Save', exact: true })
}

function uniqueTitle() {
  return 'Saved CSV workflow ' + randomUUID().slice(0, 8)
}

async function newEditor(page, title) {
  await page.goto(origin + '/workflows/new')
  await page.getByLabel('Workflow name').fill(title)
}

async function addBlock(page, operation) {
  await page.getByRole('button', { name: `Add ${operation} block` }).click()
}

async function connectBlocks(page, source, target) {
  await block(page, source).click()
  await page.getByLabel('Connect to').selectOption({ label: target })
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
}

async function createSingleBlockWorkflow(page, title) {
  await newEditor(page, title)
  await addBlock(page, 'Validate')
  await saveButton(page).click()
  await page.waitForURL(/\/launch$/)
  const match = /\/workflows\/([^/]+)\/versions\/([^/]+)\/launch$/.exec(page.url())
  assert.ok(match)
  return { workflowId: match[1], versionId: match[2] }
}

test('A02 · a four-block graph saves and reopens with canonical parameters and edges', { timeout: 45_000 }, async (t) => {
  const { page } = await mockSession(t)
  const title = uniqueTitle()
  await page.goto(origin + '/workflows')
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
  await page.getByRole('button', { name: 'Create workflow' }).first().click()
  await page.getByLabel('Workflow name').fill(title)
  for (const operation of ['Validate', 'Filter', 'Transform', 'Export']) await addBlock(page, operation)
  await connectBlocks(page, 'Validate', 'Filter')
  await connectBlocks(page, 'Filter', 'Transform')
  await page.getByLabel('Value', { exact: true }).fill('10.25')
  await connectBlocks(page, 'Transform', 'Export')
  await saveButton(page).click()
  await page.waitForURL(/\/launch$/)
  const versionId = /\/versions\/([^/]+)\/launch/.exec(page.url())?.[1]
  assert.ok(versionId)

  const response = await page.request.get(apiPath('/workflow-versions/' + versionId))
  assert.equal(response.status(), 200)
  const version = await response.json()
  assert.equal(version.graph.nodes.length, 4)
  assert.equal(version.graph.edges.length, 3)
  assert.equal(version.graph.nodes.find(({ title }) => title === 'Filter').parameters.value, 10.25)

  await page.goto(origin + '/workflows')
  await page.getByRole('button', { name: 'Edit ' + title }).click()
  await block(page, 'Filter').click()
  assert.equal(await page.getByLabel('Value', { exact: true }).inputValue(), '10.25')
  assert.equal(await page.locator('.react-flow__edge').count(), 3)
  await page.getByText('Changes saved · v1').waitFor()
  assert.ok(await page.getByRole('button', { name: 'Prepare run' }).isEnabled())
})

test('A03 · local and server diagnostics keep the draft visible', { timeout: 30_000 }, async (t) => {
  const { page } = await mockSession(t)
  await newEditor(page, uniqueTitle())
  await addBlock(page, 'Filter')
  const threshold = page.getByLabel(/^Value/)
  await threshold.fill('')
  await saveButton(page).click()
  await page.getByRole('alert').filter({ hasText: 'Enter a numeric value.' }).waitFor()
  assert.equal(await threshold.inputValue(), '')
  assert.equal(await threshold.getAttribute('aria-invalid'), 'true')

  await page.route('**/api/v1/workflows', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await route.fulfill({
      status: 422,
      json: {
        error: {
          code: 'GRAPH_INVALID',
          message: 'Review the workflow before saving.',
          field_errors: [{
            path: 'graph.nodes[0].parameters.value',
            code: 'PARAMETERS_INVALID',
            message: 'Use a supported threshold.',
          }],
          retryable: false,
          correlation_id: 'test-save-diagnostic',
        },
      },
    })
  })
  await threshold.fill('15')
  await saveButton(page).click()
  await page.getByRole('alert').filter({ hasText: 'Use a supported threshold.' }).waitFor()
  assert.equal(await threshold.inputValue(), '15')
  assert.equal(await threshold.getAttribute('aria-invalid'), 'true')
  assert.ok(await page.getByRole('button', { name: /Copy diagnostics ID/ }).isVisible())
  assert.ok(await page.getByRole('button', { name: 'Prepare run' }).isDisabled())
})

test('A03 · two editors preserve a stale draft on version conflict', { timeout: 45_000 }, async (t) => {
  const { context, page } = await mockSession(t)
  const ids = await createSingleBlockWorkflow(page, uniqueTitle())
  const path = origin + '/workflows/' + ids.workflowId + '/edit'
  const second = await context.newPage()
  second.setDefaultTimeout(8_000)
  await Promise.all([page.goto(path), second.goto(path)])
  await Promise.all([
    page.getByLabel('Display name').fill('First draft'),
    second.getByLabel('Display name').fill('Second draft'),
  ])
  await saveButton(page).click()
  await page.waitForURL(/\/launch$/)
  await saveButton(second).click()
  await second.getByRole('alert').filter({ hasText: 'A newer version is available.' }).waitFor()
  assert.equal(await second.getByLabel('Display name').inputValue(), 'Second draft')
  const review = second.getByRole('link', { name: 'Review the latest version in a new tab' })
  assert.equal(await review.getAttribute('target'), '_blank')

  const oldVersion = await page.request.get(apiPath('/workflow-versions/' + ids.versionId))
  assert.equal(oldVersion.status(), 200)
  assert.equal((await oldVersion.json()).graph.nodes[0].title, 'Validate')

  await second.getByRole('button', { name: 'Workflows', exact: true }).click()
  const dialog = second.getByRole('dialog', { name: 'Discard unsaved changes?' })
  await dialog.waitFor()
  await second.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await second.getByLabel('Display name').inputValue(), 'Second draft')
})

test('A03 · lost response after commit recovers through Save lookup without a duplicate', { timeout: 30_000 }, async (t) => {
  const { page } = await mockSession(t)
  const title = uniqueTitle()
  await newEditor(page, title)
  await addBlock(page, 'Validate')
  const keys = []
  const lookups = []
  await page.route('**/api/v1/workflows', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    keys.push(route.request().postDataJSON().request_key)
    const response = await route.fetch()
    assert.equal(response.status(), 201)
    await route.abort()
  })
  await page.route('**/api/v1/workflow-saves/*', async (route) => {
    lookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    await route.continue()
  })
  await saveButton(page).click()
  await page.waitForURL(/\/launch$/)
  assert.equal(keys.length, 1)
  assert.deepEqual(lookups, keys)
  const found = await page.request.get(apiPath('/workflow-saves/' + keys[0]))
  assert.equal(found.status(), 200)
  const { result } = await found.json()
  assert.equal(result.workflow.name, title)
  assert.equal(result.version.version, 1)
})
