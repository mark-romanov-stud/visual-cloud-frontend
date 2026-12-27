import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { validateDraft } from '../src/workflows/graph.ts'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5173'
const apiPath = (path) => origin + '/api/v1' + path
const fixtures = JSON.parse(await readFile(new URL(
  '../fixtures/ui-scenarios.json', import.meta.url,
), 'utf8'))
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
  return page.getByRole('button', { name: /^(Save|Create)$/ })
}

function uniqueTitle() {
  return 'Saved CSV workflow ' + randomUUID().slice(0, 8)
}

async function newEditor(page, title) {
  await page.goto(origin + '/workflows/new')
  await page.getByLabel('Workflow name').fill(title)
}

async function closeSettings(page) {
  const panel=page.getByRole('dialog',{name:'Block settings',exact:true})
  if(await panel.count()) {
    await panel.getByRole('button',{name:'Done',exact:true}).click()
    await panel.waitFor({state:'hidden'})
  }
}
async function configureBlock(page,name) {
  await closeSettings(page)
  await page.getByRole('button',{name:'Configure '+name,exact:true}).click()
  await page.getByRole('dialog',{name:'Block settings',exact:true}).waitFor()
}
async function addBlock(page, operation) {
  await closeSettings(page)
  await page.getByRole('button',{name:/^Add (first )?node$/}).click()
  await page.getByRole('menuitem', { name: `Add ${operation} block` }).click()
  await page.getByRole('dialog',{name:'Block settings',exact:true}).waitFor()
}
async function saveDraft(page){await closeSettings(page);await saveButton(page).click()}

async function createSingleBlockWorkflow(page, title) {
  await newEditor(page, title)
  await addBlock(page, 'Validate')
  const saved = page.waitForResponse(r=>r.url()===apiPath('/workflows')&&r.request().method()==='POST')
  await saveDraft(page)
  const result=await (await saved).json()
  await page.waitForURL(/\/workflows$/)
  return { workflowId: result.workflow.id, versionId: result.version.id }
}

test('VCP-01-03 · list loading, retry and empty state', async (t) => {
  const { page } = await mockSession(t)
  const release = Promise.withResolvers()
  t.after(() => release.resolve())
  let requests = 0
  await page.route(apiPath('/workflows'), async (route) => {
    if (++requests === 1) {
      await release.promise
      return route.fulfill({ status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE' } } })
    }
    return route.fulfill({ json: fixtures.scenarios.find(scenario => scenario.id === 'workflows-empty').response })
  })
  await page.goto(origin + '/workflows')
  await page.getByText('Loading your saved workflows…', { exact: true }).waitFor()
  assert.equal(await page.getByText('No workflows yet', { exact: true }).count(), 0)
  release.resolve()
  await page.getByRole('alert').getByText('Workflows could not be loaded').waitFor()
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.getByText('No workflows yet', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Load more' }).count(), 0)
  assert.equal(requests, 2)
})

test('VCP-01-03 · opaque pagination cursor is preserved when a page retry follows an empty page', async (t) => {
  const { page } = await mockSession(t)
  const cursor = 'next+/ page?=&'
  const requests = []
  await page.route(url => url.origin === origin && url.pathname === '/api/v1/workflows', (route) => {
    requests.push(new URL(route.request().url()).searchParams.get('cursor'))
    if (requests.length === 1) return route.fulfill({ json: { items: [], next_cursor: cursor } })
    if (requests.length === 2) {
      return route.fulfill({ status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE' } } })
    }
    return route.fulfill({ json: { ...fixtures.workflows, next_cursor: null } })
  })
  await page.goto(origin + '/workflows')
  await page.getByRole('button', { name: 'Load more' }).waitFor()
  assert.equal(await page.getByText('No workflows yet', { exact: true }).count(), 0)
  await page.getByRole('button', { name: 'Load more' }).click()
  await page.getByRole('alert').getByText('Workflows could not be loaded').waitFor()
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.getByRole('table', { name: 'Saved workflows' }).waitFor()
  assert.deepEqual(requests, [null, cursor, cursor])
  assert.equal(await page.getByRole('button', { name: 'Load more' }).count(), 0)
})

test('VCP-01-03 · Open pins the published graph and reload uses its version ID', async (t) => {
  const { page } = await mockSession(t)
  const { workflow, graph } = fixtures.save_response
  const title = workflow.name + ' ' + randomUUID().slice(0, 8)
  const prepared = await page.request.post(apiPath('/workflows'), {
    headers: { origin },
    data: {
      name: title, request_key: randomUUID(),
      graph: {
        nodes: graph.nodes.map(({ id, ...node }) => ({ ...node, client_id: id })),
        edges: graph.edges.map(({ source_node_id, target_node_id }) => ({
          source_client_id: source_node_id, target_client_id: target_node_id,
        })),
      },
    },
  })
  assert.equal(prepared.status(), 201)
  const saved = await prepared.json()
  const workflowId = saved.workflow.id
  const versionId = saved.version.id
  assert.notEqual(workflowId, versionId)
  const launch = origin + '/workflows/' + workflowId + '/versions/' + versionId + '/launch'
  const versionApi = apiPath('/workflow-versions/' + versionId)
  const workflowApi = apiPath('/workflows/' + workflowId)

  await page.goto(origin + '/workflows')
  const firstVersion = page.waitForResponse(versionApi)
  const metadata = page.waitForResponse(workflowApi)
  await page.getByRole('button', { name: 'Open ' + title, exact: true }).click()
  await page.waitForURL(launch)
  const first = await (await firstVersion).json()
  const process = await (await metadata).json()
  assert.equal(process.id, workflowId)
  assert.equal(first.id, versionId)
  assert.equal(first.workflow_id, workflowId)
  assert.deepEqual(first.graph, saved.graph)

  // The workflow summary can move on while this URL still refers to the version the user opened.
  await page.route(workflowApi, route => route.fulfill({ json: {
    ...process, latest_version: { ...process.latest_version, id: randomUUID(), version: 2 },
  } }))
  const repeatedVersion = page.waitForResponse(versionApi)
  await page.reload()
  assert.deepEqual((await (await repeatedVersion).json()).graph, first.graph)
  assert.equal(page.url(), launch)
  await page.getByText('Saved version v1 · 4 sequential blocks', { exact: true }).waitFor()
  for (const node of first.graph.nodes) {
    await page.getByRole('listitem').filter({ hasText: node.title }).waitFor()
  }
})

test('A02 · a four-block graph saves and reopens with canonical parameters and edges', { timeout: 45_000 }, async (t) => {
  const { page } = await mockSession(t)
  const title = uniqueTitle()
  await page.goto(origin + '/workflows')
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
  const writes = []
  page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/workflows') writes.push(request.url()) })
  await page.getByRole('button', { name: 'New workflow' }).click()
  await page.getByRole('dialog', { name: 'New workflow' }).getByLabel('Workflow name').fill(title)
  await page.getByRole('button', { name: 'Create draft' }).click()
  await page.waitForURL(/\/workflows\/new$/)
  await page.getByLabel('Workflow name').waitFor()
  assert.equal(await page.getByLabel('Workflow name').inputValue(), title)
  assert.equal(writes.length, 0, 'Draft creation does not create a server workflow')
  for (const operation of ['Validate', 'Filter', 'Transform', 'Export']) await addBlock(page, operation)
  await configureBlock(page, 'Filter')
  await page.getByLabel('Value', { exact: true }).fill('10.25')
  await page.waitForFunction(() => document.querySelectorAll('.react-flow__edge').length === 3)
  await saveDraft(page)
  await page.waitForURL(/\/workflows$/)
  await page.getByRole('button',{name:'Open '+title,exact:true}).click()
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
  await configureBlock(page, 'Filter')
  assert.equal(await page.getByLabel('Value', { exact: true }).inputValue(), '10.25')
  assert.equal(await page.locator('.react-flow__edge').count(), 3)
  await page.getByText('Changes saved · v1').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Prepare run' }).count(),0)
})

test('A03 · draft validation rejects empty, oversized, cyclic and incompatible graphs', () => {
  const operation = fixtures.operations.items.find(item => item.code === 'validate')
  assert.ok(operation)
  const node = id => ({ id, data: { title: id, operation, parameters: { required_columns: ['price'] } } })
  const a = node('a')
  const b = node('b')
  assert.ok(validateDraft('QA', [], []).some(issue => issue.code === 'BLOCK_COUNT'))
  assert.ok(validateDraft('QA', Array.from({ length: 31 }, (_, index) => node(String(index))), [])
    .some(issue => issue.code === 'BLOCK_COUNT'))
  assert.ok(validateDraft('QA', [a, b], [{ source: 'a', target: 'b' }, { source: 'b', target: 'a' }])
    .some(issue => issue.code === 'INVALID_CONNECTION' && issue.message.includes('cycle')))
  b.data.operation = { ...operation, input_kind: 'JSON' }
  assert.ok(validateDraft('QA', [a, b], [{ source: 'a', target: 'b' }])
    .some(issue => issue.code === 'INVALID_CONNECTION' && issue.message.includes('matching input and output types')))
})

test('A03 · local and server diagnostics keep the draft visible', { timeout: 30_000 }, async (t) => {
  const { page } = await mockSession(t)
  await newEditor(page, uniqueTitle())
  await addBlock(page, 'Filter')
  const threshold = page.getByLabel(/^Value/)
  await threshold.fill('')
  await saveDraft(page)
  await page.getByRole('alert').filter({ hasText: 'Enter a numeric value.' }).waitFor()
  await configureBlock(page,'Filter')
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
  await saveDraft(page)
  await page.getByRole('alert').filter({ hasText: 'Use a supported threshold.' }).waitFor()
  assert.ok(await page.getByRole('button', { name: /Copy diagnostics ID/ }).isVisible())
  await configureBlock(page,'Filter')
  assert.equal(await threshold.inputValue(), '15')
  assert.equal(await threshold.getAttribute('aria-invalid'), 'true')
  assert.equal(await page.getByRole('button', { name: 'Prepare run' }).count(),0)
})

test('A03 · two editors preserve a stale draft on version conflict', { timeout: 45_000 }, async (t) => {
  const { context, page } = await mockSession(t)
  const ids = await createSingleBlockWorkflow(page, uniqueTitle())
  const path = origin + '/workflows/' + ids.workflowId + '/edit'
  const second = await context.newPage()
  second.setDefaultTimeout(8_000)
  await Promise.all([page.goto(path), second.goto(path)])
  await Promise.all([configureBlock(page,'Validate'),configureBlock(second,'Validate')])
  await Promise.all([
    page.getByLabel('Display name').fill('First draft'),
    second.getByLabel('Display name').fill('Second draft'),
  ])
  await saveDraft(page)
  await page.waitForURL(/\/workflows$/)
  await saveDraft(second)
  await second.getByRole('alert').filter({ hasText: 'A newer version is available.' }).waitFor()
  const review = second.getByRole('link', { name: 'Review the latest version in a new tab' })
  assert.equal(await review.getAttribute('target'), '_blank')
  await configureBlock(second,'Second draft')
  assert.equal(await second.getByLabel('Display name').inputValue(), 'Second draft')
  await closeSettings(second)

  const oldVersion = await page.request.get(apiPath('/workflow-versions/' + ids.versionId))
  assert.equal(oldVersion.status(), 200)
  assert.equal((await oldVersion.json()).graph.nodes[0].title, 'Validate')

  await second.getByRole('button', { name: 'Workflows', exact: true }).click()
  const dialog = second.getByRole('dialog', { name: 'Discard unsaved changes?' })
  await dialog.waitFor()
  await second.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await configureBlock(second,'Second draft')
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
  await saveDraft(page)
  await page.waitForURL(/\/workflows$/)
  assert.equal(keys.length, 1)
  assert.deepEqual(lookups, keys)
  const found = await page.request.get(apiPath('/workflow-saves/' + keys[0]))
  assert.equal(found.status(), 200)
  const { result } = await found.json()
  assert.equal(result.workflow.name, title)
  assert.equal(result.version.version, 1)
  await page.getByRole('button',{name:'Open '+title,exact:true}).click()
  await page.waitForURL(/\/launch$/)
  assert.equal(page.url(), origin + '/workflows/' + result.workflow.id + '/versions/' + result.version.id + '/launch')
  const workflows = await page.request.get(apiPath('/workflows'))
  assert.equal(workflows.status(), 200)
  const { items } = await workflows.json()
  assert.deepEqual(items.filter(item => item.name === title).map(item => item.id), [result.workflow.id])
})

test('FE-2.5a: editor moves a step and heals deletion, saved edges follow new sequence', async t=>{
  const {page}=await mockSession(t)
  await newEditor(page,uniqueTitle())
  for(const name of ['Validate','Filter','Transform','Export']) await addBlock(page,name)
  await configureBlock(page,'Transform')
  await page.getByRole('button',{name:'Move earlier'}).click()
  await configureBlock(page,'Filter')
  await page.getByRole('button',{name:'Delete block'}).click()
  await page.waitForFunction(()=>document.querySelectorAll('.react-flow__edge').length===2)
  const save=page.waitForResponse(r=>r.url()===apiPath('/workflows')&&r.request().method()==='POST')
  await saveDraft(page)
  const response=await save
  assert.equal(response.status(),201)
  const graph=response.request().postDataJSON().graph
  const titles=new Map(graph.nodes.map(n=>[n.client_id,n.title]))
  assert.deepEqual(graph.edges.map(e=>[titles.get(e.source_client_id),titles.get(e.target_client_id)]),
    [['Validate','Transform'],['Transform','Export']])
})

test('FE-2.5a: changing input format requires explicit confirmation, cancel preserves draft', async t=>{
  const {page}=await mockSession(t)
  const session=fixtures.scenarios.find(s=>s.id==='session-active').response
  await page.route(apiPath('/auth/session'),route=>route.fulfill({json:{...session,capabilities:{...session.capabilities,supported_input_kinds:['CSV','IMAGE'],supported_image_formats:['JPEG','PNG'],max_image_pixels:20000000}}}))
  const image={...fixtures.operations.items[0],id:randomUUID(),code:'resize',title:'Resize',input_kind:'IMAGE',output_kind:'IMAGE',parameter_contract:{}}
  await page.route(apiPath('/operations?input_kind=IMAGE'),route=>route.fulfill({json:{items:[image],next_cursor:null}}))
  await newEditor(page,uniqueTitle())
  await addBlock(page,'Validate')
  await closeSettings(page)
  await page.getByLabel('Input format',{exact:true}).selectOption('IMAGE')
  const confirm=page.getByRole('dialog',{name:'Change input format?'})
  await confirm.waitFor()
  await confirm.getByRole('button',{name:'Keep current format'}).click()
  await confirm.waitFor({state:'hidden'})
  assert.equal(await page.getByLabel('Input format',{exact:true}).inputValue(),'CSV')
  await block(page,'Validate').waitFor()
  await closeSettings(page)
  await page.getByLabel('Input format',{exact:true}).selectOption('IMAGE')
  await confirm.getByRole('button',{name:'Change format',exact:true}).click()
  await page.getByRole('button',{name:/^Add (first )?node$/}).click()
  await page.getByRole('menuitem',{name:'Add Resize block'}).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await block(page,'Validate').count(),0)
  assert.equal(await page.getByLabel('Input format',{exact:true}).inputValue(),'IMAGE')
})

test('FE-2.5a: browser Back requires explicit discard and preserves draft on Escape', async t=>{
  const {page}=await mockSession(t)
  await page.goto(origin+'/workflows')
  await page.getByRole('button',{name:'New workflow'}).click()
  await page.getByRole('dialog',{name:'New workflow'}).getByLabel('Workflow name').fill('Browser back draft')
  await page.getByRole('button',{name:'Create draft'}).click()
  await page.getByLabel('Workflow name').waitFor()
  await addBlock(page,'Validate')
  await closeSettings(page)
  await page.evaluate(()=>history.back())
  const discard=page.getByRole('dialog',{name:'Discard unsaved changes?'})
  await discard.waitFor()
  await page.keyboard.press('Escape')
  await discard.waitFor({state:'hidden'})
  await page.waitForURL(/\/workflows\/new$/)
  assert.equal(await page.getByLabel('Workflow name').inputValue(),'Browser back draft')
  await block(page,'Validate').waitFor()
  await page.evaluate(()=>history.back())
  await discard.waitFor()
  await discard.getByRole('button',{name:'Discard draft'}).click()
  await page.waitForURL(/\/workflows$/)
  await page.getByRole('heading',{name:'My workflows'}).waitFor()
})

test('FE-2.5b: context menu and keyboard-accessible node settings, no permanent panels', async t=>{
  const {page}=await mockSession(t)
  await newEditor(page,uniqueTitle())
  const canvas=page.getByRole('region',{name:'Workflow graph'})
  await canvas.locator('.react-flow__pane').click({button:'right',position:{x:80,y:80}})
  await page.getByRole('menuitem',{name:'Add Validate block'}).click()
  const panel=page.getByRole('dialog',{name:'Block settings'})
  await panel.waitFor()
  await page.getByLabel('Display name').fill('A very long operation title that must wrap across multiple lines')
  await page.getByRole('button',{name:'Done',exact:true}).click()
  await panel.waitFor({state:'hidden'})
  const control=page.getByRole('button',{name:'Configure A very long operation title that must wrap across multiple lines'})
  await control.focus()
  await page.keyboard.press('Enter')
  await panel.waitFor()
  await page.keyboard.press('Escape')
  await panel.waitFor({state:'hidden'})
  assert.equal(await page.getByLabel('Display name').count(),0)
  assert.equal(await page.getByRole('complementary',{name:'Operations'}).count(),0)
  assert.equal(await page.getByRole('button',{name:'Prepare run'}).count(),0)
})
