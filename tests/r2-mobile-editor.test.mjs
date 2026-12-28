import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5173'
const evidence = process.env.VCP_MOBILE_EVIDENCE_DIR
const fixtures = JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json', import.meta.url), 'utf8'))
const desktop = { width: 1440, height: 900 }
const mobile = { width: 390, height: 844 }
let browser

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  if (evidence) await mkdir(evidence, { recursive: true })
})
after(async () => browser?.close())

async function openSession(t) {
  const context = await browser.newContext({ viewport: desktop })
  t.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(8_000)
  const response = await page.request.post(origin + '/api/v1/auth/login', {
    headers: { origin }, data: { email: 'demo@example.test', password: 'demo-password' },
  })
  assert.equal(response.status(), 200)
  return page
}

const step = (page, name, index) => page.getByRole('button', { name: `Edit ${name}, step ${index}`, exact: true })
const sheet = page => page.getByRole('dialog')
const chain = page => page.getByRole('list', { name: 'Execution order' })

async function capture(page, title) {
  if (evidence) {
    await page.waitForTimeout(300) // Wait only for visual evidence, not for interaction checks.
    await page.screenshot({ path: path.join(evidence, title + '.png'), animations: 'disabled' })
  }
}

async function addNode(page, title) {
  await page.getByRole('button', { name: 'Add node', exact: true }).click()
  await sheet(page).getByRole('button', { name: `Add ${title} block`, exact: true }).click()
  await sheet(page).getByRole('heading', { name: `${title} settings` }).waitFor()
}

async function done(page) {
  await sheet(page).getByRole('button', { name: 'Done', exact: true }).click()
  await sheet(page).waitFor({ state: 'hidden' })
}

async function assertChain(page, titles) {
  await step(page, titles[0], 1).waitFor()
  assert.deepEqual(await chain(page).getByRole('button').allTextContents().then(
    items => items.map(item => item.trim().replace(/(?:Validate|Filter|Transform|Export|Resize) · Step \d+$/, '')),
  ), titles)
}

async function touchTarget(locator) {
  const dimensions = await locator.boundingBox()
  assert.ok(dimensions && dimensions.width >= 44 && dimensions.height >= 44, JSON.stringify(dimensions))
}

async function save(page) {
  const responsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'POST' && url.pathname === '/api/v1/workflows'
  })
  await page.getByRole('button', { name: /^(Save|Create)$/ }).click()
  const response = await responsePromise
  assert.equal(response.status(), 201)
  return { payload: response.request().postDataJSON(), saved: await response.json() }
}

test('FE-2.5c · mobile chain edits, shared draft through resize, canonical save and clean reopen', async t => {
  const page = await openSession(t)
  const writes = []
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.startsWith('/api/v1/workflows')) writes.push(request.url())
  })
  const title = 'Mobile editing ' + randomUUID().slice(0, 8)
  await page.goto(origin + '/workflows/new')
  await page.getByLabel('Workflow name').fill(title)
  await page.setViewportSize(mobile)
  await page.getByRole('heading', { name: 'Start your workflow' }).waitFor()
  await touchTarget(page.getByRole('button', { name: 'Add node', exact: true }))
  await addNode(page, 'Validate')
  assert.equal(await sheet(page).getByRole('button', { name: 'Move up', exact: true }).isDisabled(), true)
  assert.equal(await sheet(page).getByRole('button', { name: 'Move down', exact: true }).isDisabled(), true)
  await done(page)
  await addNode(page, 'Filter')
  await sheet(page).getByLabel('Display name').fill('Price threshold')
  await sheet(page).getByLabel('Value', { exact: true }).fill('10.25')
  await touchTarget(sheet(page).getByRole('button', { name: 'Move down', exact: true }))
  await capture(page, '01-filter-settings')
  await done(page)
  await step(page, 'Price threshold', 2).click()
  await page.keyboard.press('Escape')
  await sheet(page).waitFor({ state: 'hidden' })
  assert.equal(await step(page, 'Price threshold', 2).evaluate(element => document.activeElement === element), true)

  // Keep the dirty draft and selected operation through both editor presentations.
  await page.setViewportSize(desktop)
  await page.locator('.react-flow__node').filter({ hasText: 'Price threshold' }).waitFor()
  const selectedNode = page.locator('.react-flow__node.selected').filter({ hasText: 'Price threshold' })
  await selectedNode.waitFor()
  await page.setViewportSize(mobile)
  assert.equal(await step(page, 'Price threshold', 2).getAttribute('aria-pressed'), 'true')
  await step(page, 'Price threshold', 2).click()
  assert.equal(await sheet(page).getByLabel('Value', { exact: true }).inputValue(), '10.25')
  await done(page)
  await addNode(page, 'Transform')
  await sheet(page).getByRole('button', { name: 'Move up', exact: true }).click()
  await sheet(page).getByText('Step 2 of 3', { exact: true }).waitFor()
  await done(page)
  await assertChain(page, ['Validate', 'Transform', 'Price threshold'])
  await addNode(page, 'Export')
  await done(page)
  await step(page, 'Transform', 2).click()
  await sheet(page).getByRole('button', { name: 'Delete node', exact: true }).click()
  await sheet(page).waitFor({ state: 'hidden' })
  await assertChain(page, ['Validate', 'Price threshold', 'Export'])
  await capture(page, '02-edited-chain')
  await page.setViewportSize({ width: 320, height: 640 })
  await step(page, 'Price threshold', 2).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
  await touchTarget(step(page, 'Price threshold', 2))
  await page.setViewportSize(desktop)
  assert.equal(writes.length, 0)
  const { payload, saved } = await save(page)
  assert.equal(writes.length, 1)
  assert.equal(payload.name, title)
  assert.deepEqual(payload.graph.nodes.map(node => node.title), ['Validate', 'Price threshold', 'Export'])
  assert.deepEqual(payload.graph.edges, payload.graph.nodes.slice(0, -1).map((node, i) => ({
    source_client_id: node.client_id, target_client_id: payload.graph.nodes[i + 1].client_id,
  })))
  assert.equal(payload.graph.nodes[1].parameters.value, 10.25)
  assert.deepEqual(payload.graph.nodes.map(node => [node.position_x, node.position_y]), [[30, 42], [398, 42], [582, 42]])

  await page.goto(origin + '/workflows/' + saved.workflow.id + '/edit')
  await page.getByText('Changes saved · v1', { exact: true }).waitFor()
  await page.setViewportSize(mobile)
  await assertChain(page, ['Validate', 'Price threshold', 'Export'])
  await step(page, 'Price threshold', 2).click()
  assert.equal(await sheet(page).getByLabel('Value', { exact: true }).inputValue(), '10.25')
  await done(page)
  await page.setViewportSize(desktop)
  await page.getByText('Changes saved · v1', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true)
  assert.equal(writes.length, 1)
})

test('FE-2.5c · mobile catalog and shared IMAGE fields respect selected format', async t => {
  const page = await openSession(t)
  const session = fixtures.scenarios.find(scenario => scenario.id === 'session-active').response
  await page.route(origin + '/api/v1/auth/session', route => route.fulfill({ json: {
    ...session, capabilities: { ...session.capabilities, supported_input_kinds: ['CSV', 'IMAGE'],
      supported_image_formats: ['JPEG', 'PNG'], max_image_pixels: 20000000 },
  } }))
  const image = { ...fixtures.operations.items[0], id: randomUUID(), code: 'resize', title: 'Resize',
    input_kind: 'IMAGE', output_kind: 'IMAGE', parameter_contract: {} }
  await page.route(origin + '/api/v1/operations?input_kind=IMAGE', route => route.fulfill({ json: { items: [image], next_cursor: null } }))
  await page.goto(origin + '/workflows/new')
  await page.getByLabel('Workflow name').fill('Mobile image chain')
  await page.getByRole('combobox',{name:'Input format',exact:true}).click()
  await page.getByRole('option',{name:'IMAGE',exact:true}).click()
  await page.setViewportSize(mobile)
  await page.getByRole('button', { name: 'Add node', exact: true }).click()
  await sheet(page).getByRole('heading', { name: 'Add node · IMAGE', exact: true }).waitFor()
  await sheet(page).getByRole('button', { name: 'Add Resize block', exact: true }).waitFor()
  assert.equal(await sheet(page).getByRole('button', { name: 'Add Filter block', exact: true }).count(), 0)
  await capture(page, '03-image-catalog')
  await sheet(page).getByRole('button', { name: 'Add Resize block', exact: true }).click()
  await sheet(page).getByLabel('Maximum width (px)').fill('1024')
  await sheet(page).getByLabel('Maximum height (px)').fill('768')
  await done(page)
  await page.setViewportSize(desktop)
  await page.locator('.react-flow__node.selected').filter({ hasText: 'Resize' }).waitFor()
  await page.setViewportSize(mobile)
  await step(page, 'Resize', 1).click()
  assert.equal(await sheet(page).getByLabel('Maximum width (px)').inputValue(), '1024')
  assert.equal(await sheet(page).getByLabel('Maximum height (px)').inputValue(), '768')
  await done(page)
})
