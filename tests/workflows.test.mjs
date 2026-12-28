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
  await page.getByRole('button',{name:/^Add (first )?node$/}).press('Enter')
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
  // An empty first page with a continuation cursor is confirmed, not a
  // first-load failure. The failed next page uses the inline retry state.
  const retry=page.getByRole('alert').filter({hasText:'Check your connection and try again.'})
  await retry.waitFor()
  assert.equal(await page.getByText('No workflows yet', { exact: true }).count(),0)
  assert.equal(await page.getByText('Showing previously loaded workflows.', {exact:true}).count(),0)
  await retry.getByRole('button', { name: 'Try again' }).click()
  await page.getByRole('button',{name:'List view',exact:true}).click()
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
  await page.getByRole('button', { name: 'Continue' }).click()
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
  await page.getByText('Saved · v1').waitFor()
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
  await closeSettings(second)
  await second.getByRole('button', { name: 'Reload latest version' }).click()
  const refresh = second.getByRole('dialog', { name: 'Reload latest version?' })
  await refresh.getByRole('button', { name: 'Keep editing' }).click()
  await block(second, 'Second draft').waitFor()
  await second.getByRole('button', { name: 'Reload latest version' }).click()
  await refresh.getByRole('button', { name: 'Discard and reload' }).click()
  await block(second, 'First draft').waitFor()
  await second.getByText('Saved · v2', { exact: true }).waitFor()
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
  await page.getByRole('button',{name:'Step actions',exact:true}).click()
  await page.getByRole('menuitem',{name:'Move earlier',exact:true}).click()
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
  await page.getByRole('combobox',{name:'Input format',exact:true}).click()
  await page.getByRole('option',{name:'IMAGE',exact:true}).click()
  const confirm=page.getByRole('dialog',{name:'Change input format?'})
  await confirm.waitFor()
  await confirm.getByRole('button',{name:'Keep current format'}).click()
  await confirm.waitFor({state:'hidden'})
  assert.equal(await page.getByRole('combobox',{name:'Input format',exact:true}).textContent(),'CSV')
  await block(page,'Validate').waitFor()
  await closeSettings(page)
  await page.getByRole('combobox',{name:'Input format',exact:true}).click()
  await page.getByRole('option',{name:'IMAGE',exact:true}).click()
  await confirm.getByRole('button',{name:'Change format',exact:true}).click()
  await page.getByRole('button',{name:/^Add (first )?node$/}).press('Enter')
  await page.getByRole('menuitem',{name:'Add Resize block'}).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await block(page,'Validate').count(),0)
  assert.equal(await page.getByRole('combobox',{name:'Input format',exact:true}).textContent(),'IMAGE')
})

test('FE-2.5a: browser Back requires explicit discard and preserves draft on Escape', async t=>{
  const {page}=await mockSession(t)
  await page.goto(origin+'/workflows')
  await page.getByRole('button',{name:'New workflow'}).click()
  await page.getByRole('dialog',{name:'New workflow'}).getByLabel('Workflow name').fill('Browser back draft')
  await page.getByRole('button',{name:'Continue'}).click()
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
  await discard.getByRole('button',{name:'Discard changes'}).click()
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

test('REV-01 · ambiguous create is reconciled before edited graph becomes a new version', async t => {
  const { page } = await mockSession(t)
  const title = uniqueTitle()
  await newEditor(page, title)
  await addBlock(page, 'Validate')
  const creates = [], lookups = []
  let firstLookup = true
  await page.route(apiPath('/workflows'), async route => {
    if (route.request().method() !== 'POST') return route.continue()
    creates.push(route.request().postDataJSON())
    const response = await route.fetch()
    assert.equal(response.status(), 201)
    await route.abort()
  })
  await page.route('**/api/v1/workflow-saves/*', async route => {
    lookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    if (firstLookup) { firstLookup = false; return route.abort() }
    return route.continue()
  })
  await saveDraft(page)
  await page.getByRole('alert').filter({ hasText: 'save could not be confirmed' }).waitFor()
  await configureBlock(page, 'Validate')
  await page.getByLabel('Display name').fill('Edited after outage')
  await saveDraft(page)
  await page.waitForURL(/\/workflows\/[^/]+\/edit$/)
  await page.getByRole('status').filter({ hasText: 'Earlier save confirmed' }).waitFor()
  await block(page, 'Edited after outage').waitFor()
  assert.equal(creates.length, 1)
  assert.deepEqual(lookups, [creates[0].request_key, creates[0].request_key])
  const path = new URL(page.url()).pathname.replace('/edit', '/versions')
  const original = await page.request.get(apiPath('/workflow-saves/' + creates[0].request_key))
  const { result } = await original.json()
  const second = page.waitForResponse(r => r.url() === apiPath(path) && r.request().method() === 'POST')
  await saveDraft(page)
  const response = await second
  assert.equal(response.status(), 201)
  assert.equal(response.request().postDataJSON().base_version_id, result.version.id)
  assert.equal(response.request().postDataJSON().graph.nodes[0].title, 'Edited after outage')
  await page.waitForURL(/\/workflows$/)
  const library = await (await page.request.get(apiPath('/workflows'))).json()
  assert.equal(library.items.filter(item => item.name === title).length, 1)
})

test('REV-01 · ambiguous version save recovers latest base and preserves subsequent edits', async t => {
  const { page } = await mockSession(t)
  const ids = await createSingleBlockWorkflow(page, uniqueTitle())
  const path = `/workflows/${ids.workflowId}/versions`
  await page.goto(origin + `/workflows/${ids.workflowId}/edit`)
  await configureBlock(page, 'Validate')
  await page.getByLabel('Display name').fill('Accepted version')
  const posts = []
  await page.route(apiPath(path), async route => {
    posts.push(route.request().postDataJSON())
    if (posts.length > 1) return route.continue()
    const response = await route.fetch()
    assert.equal(response.status(), 201)
    await route.abort()
  })
  let firstLookup = true
  await page.route('**/api/v1/workflow-saves/*', route => {
    if (firstLookup) { firstLookup = false; return route.abort() }
    return route.continue()
  })
  await saveDraft(page)
  await page.getByRole('alert').filter({ hasText: 'save could not be confirmed' }).waitFor()
  await configureBlock(page, 'Accepted version')
  await page.getByLabel('Display name').fill('Latest local edit')
  await saveDraft(page)
  await page.getByRole('status').filter({ hasText: 'Earlier save confirmed as v2' }).waitFor()
  await block(page, 'Latest local edit').waitFor()
  assert.equal(posts.length, 1)
  const { result } = await (await page.request.get(apiPath('/workflow-saves/' + posts[0].request_key))).json()
  await saveDraft(page)
  await page.waitForURL(/\/workflows$/)
  assert.equal(posts.length, 2)
  assert.equal(posts[1].base_version_id, result.version.id)
  assert.equal(posts[1].graph.nodes[0].title, 'Latest local edit')
})

test('REV-02/07 · expiry retains same-owner draft and hides it from a different owner', async t => {
  const { page } = await mockSession(t)
  const title = uniqueTitle()
  await page.goto(origin + '/workflows')
  await page.getByRole('button', { name: 'New workflow' }).click()
  await page.getByRole('dialog', { name: 'New workflow' }).getByLabel('Workflow name').fill(title)
  await page.getByRole('button', { name: 'Continue' }).click()
  await addBlock(page, 'Validate')
  await page.getByLabel('Required columns (comma-separated)').fill('price,other')
  await addBlock(page, 'Export')
  await page.getByLabel('Display name').fill('Private step')
  await closeSettings(page)
  await page.route(apiPath('/workflows'), route => route.request().method() !== 'POST' ? route.continue() : route.fulfill({ status: 401,
    json: { error: { code: 'AUTH_REQUIRED', message: 'Session expired', field_errors: [] } } }))
  async function expire() {
    await saveDraft(page)
    await page.getByText('Your session ended. Sign in to continue.', { exact: true }).waitFor()
  }
  async function login() {
    await page.getByLabel('Email', { exact: true }).fill('demo@example.test')
    await page.getByLabel('Password', { exact: true }).fill('demo-password')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  }
  await expire()
  await login()
  await block(page, 'Private step').waitFor()
  assert.equal(await page.getByLabel('Workflow name').inputValue(), title)
  await configureBlock(page, 'Validate')
  assert.equal(await page.getByLabel('Required columns (comma-separated)').inputValue(), 'price,other')
  await closeSettings(page)
  await expire()
  // Simulate a different successful identity in the browser, without involving external auth.
  await page.route(apiPath('/auth/login'), async route => {
    const response = await route.fetch()
    const session = await response.json()
    await route.fulfill({ response, json: { ...session, user: { ...session.user, id: randomUUID(), username: 'other-owner' } } })
  })
  await login()
  await page.getByRole('button', { name: 'Add first node' }).waitFor()
  assert.equal(await page.getByLabel('Workflow name').inputValue(), '')
  assert.equal(await block(page, 'Private step').count(), 0)
})

test('REV-05 · block display title validates API limit in desktop and mobile', async t => {
  const { page } = await mockSession(t)
  await newEditor(page, uniqueTitle())
  await addBlock(page, 'Validate')
  await page.getByLabel('Display name').fill('A'.repeat(81))
  await page.getByText('Use at most 80 characters.', { exact: true }).waitFor()
  await closeSettings(page)
  let count = 0
  await page.route(apiPath('/workflows'), route => { if (route.request().method() === 'POST') count++; return route.continue() })
  await saveDraft(page)
  await page.getByRole('alert').filter({ hasText: 'Use at most 80 characters.' }).waitFor()
  assert.equal(count, 0)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: /Edit .*step 1/ }).click()
  await page.getByText('Use at most 80 characters.', { exact: true }).last().waitFor()
  await page.getByLabel('Display name').fill('A'.repeat(80))
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await saveButton(page).click()
  await page.waitForURL(/\/workflows$/)
  assert.equal(count, 1)
})

test('REV-01 · lookup 404 replays exact original intent and generic pre-lock 400 does not retire it', async t => {
  const { page } = await mockSession(t)
  const title = uniqueTitle()
  await newEditor(page, title)
  await addBlock(page, 'Validate')
  const posts = []
  await page.route(apiPath('/workflows'), route => {
    if (route.request().method() !== 'POST') return route.continue()
    posts.push(route.request().postDataJSON())
    if (posts.length === 1) return route.abort()
    if (posts.length === 2) return route.fulfill({ status: 400,
      json: { error: { code: 'INVALID_REQUEST', message: 'Temporary gateway rejection.', field_errors: [] } } })
    return route.continue()
  })
  await saveDraft(page)
  await page.getByRole('alert').filter({ hasText: 'save could not be confirmed' }).waitFor()
  await configureBlock(page, 'Validate')
  await page.getByLabel('Display name').fill('Edited after 404')
  await saveDraft(page)
  await page.getByRole('alert').filter({ hasText: 'Temporary gateway rejection.' }).waitFor()
  await saveDraft(page)
  await page.waitForURL(/\/workflows\/[^/]+\/edit$/)
  await block(page, 'Edited after 404').waitFor()
  assert.equal(posts.length, 3)
  assert.deepEqual(posts[1], posts[0])
  assert.deepEqual(posts[2], posts[0])
})

test('REV-01 · pending create reload restores original graph rather than an empty dirty draft', async t => {
  const { page } = await mockSession(t)
  const title = uniqueTitle()
  await newEditor(page, title)
  await addBlock(page, 'Validate')
  await page.getByLabel('Display name').fill('Originally submitted')
  let creates = 0
  let firstLookup = true
  await page.route(apiPath('/workflows'), async route => {
    if (route.request().method() !== 'POST') return route.continue()
    creates++
    const response = await route.fetch()
    assert.equal(response.status(), 201)
    await route.abort()
  })
  await page.route('**/api/v1/workflow-saves/*', route => {
    if (firstLookup) { firstLookup = false; return route.abort() }
    return route.continue()
  })
  await saveDraft(page)
  await page.getByRole('alert').filter({ hasText: 'save could not be confirmed' }).waitFor()
  page.once('dialog', dialog => dialog.accept())
  await page.reload()
  await block(page, 'Originally submitted').waitFor()
  assert.equal(await page.getByLabel('Workflow name').inputValue(), title)
  await saveDraft(page)
  await page.waitForURL(/\/workflows$/)
  assert.equal(creates, 1)
})

test('REV-01 · pending version reload with lookup 404 replays the submitted graph, not old canonical version', async t => {
  const { page } = await mockSession(t)
  const ids = await createSingleBlockWorkflow(page, uniqueTitle())
  await page.goto(origin + `/workflows/${ids.workflowId}/edit`)
  await configureBlock(page, 'Validate')
  await page.getByLabel('Display name').fill('Submitted before reload')
  const posts = []
  await page.route(apiPath(`/workflows/${ids.workflowId}/versions`), route => {
    posts.push(route.request().postDataJSON())
    return posts.length === 1 ? route.abort() : route.continue()
  })
  await saveDraft(page)
  await page.getByRole('alert').filter({ hasText: 'save could not be confirmed' }).waitFor()
  page.once('dialog', dialog => dialog.accept())
  await page.reload()
  await block(page, 'Submitted before reload').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Configure Validate', exact: true }).count(), 0)
  await saveDraft(page)
  await page.waitForURL(/\/workflows$/)
  assert.equal(posts.length, 2)
  assert.deepEqual(posts[1], posts[0])
})

test('REV-01 · separate tabs cannot duplicate, replace or attach an unrelated draft to a pending create', async t => {
  const { page: first, context } = await mockSession(t)
  const unrelated = await context.newPage()
  unrelated.setDefaultTimeout(8_000)
  const originalName = uniqueTitle(), separateName = uniqueTitle()
  await newEditor(first, originalName)
  await addBlock(first, 'Validate')
  await newEditor(unrelated, separateName)
  await addBlock(unrelated, 'Export')
  await closeSettings(unrelated)
  const posts = [], lookups = []
  let loseLookup = true
  await context.route(apiPath('/workflows'), async route => {
    if (route.request().method() !== 'POST') return route.continue()
    posts.push(route.request().postDataJSON())
    const response = await route.fetch()
    assert.equal(response.status(), 201)
    await route.abort()
  })
  await context.route('**/api/v1/workflow-saves/*', route => {
    lookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    return loseLookup ? route.abort() : route.continue()
  })
  await saveDraft(first)
  await first.getByRole('alert').filter({ hasText: 'save could not be confirmed' }).waitFor()
  await saveDraft(unrelated)
  await unrelated.getByRole('alert').filter({ hasText: 'belongs to a different set of edits' }).waitFor()
  assert.equal(await unrelated.getByLabel('Workflow name').inputValue(), separateName)
  await block(unrelated, 'Export').waitFor()
  assert.equal(posts.length, 1)
  assert.equal(lookups.length, 1)

  const hydrated = await context.newPage()
  hydrated.setDefaultTimeout(8_000)
  await hydrated.goto(origin + '/workflows/new')
  await block(hydrated, 'Validate').waitFor()
  assert.equal(await hydrated.getByLabel('Workflow name').inputValue(), originalName)
  loseLookup = false
  await saveDraft(first)
  await first.waitForURL(/\/workflows$/)
  await saveDraft(hydrated)
  await hydrated.getByRole('alert').filter({ hasText: 'reconciled or replaced in another tab' }).waitFor()
  assert.equal(posts.length, 1)
  assert.equal(lookups.length, 2)

  // A new unresolved intent in the same slot must not be adopted by the stale tab either.
  loseLookup = true
  await newEditor(first, uniqueTitle())
  await addBlock(first, 'Export')
  await saveDraft(first)
  await first.getByRole('alert').filter({ hasText: 'save could not be confirmed' }).waitFor()
  assert.equal(posts.length, 2)
  assert.notEqual(posts[1].request_key, posts[0].request_key)
  await saveDraft(hydrated)
  await hydrated.getByRole('alert').filter({ hasText: 'reconciled or replaced in another tab' }).waitFor()
  assert.equal(posts.length, 2)
  assert.equal(lookups.length, 3)
  assert.equal(await hydrated.getByLabel('Workflow name').inputValue(), originalName)
})


test('FVA catalogue styles stay scoped and focused editor navigation preserves a dirty draft', async t=>{
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
    const {page}=await mockSession(t)
    await page.setViewportSize(viewport)
    await page.goto(origin+'/workflows')
    await page.getByRole('heading',{name:'My workflows'}).waitFor()
    const library=await page.locator('.wf-library-page').boundingBox()
    assert.ok(library)
    assert.equal(Math.round(library.width), viewport.width===1440 ? 996 : viewport.width)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.goto(origin+'/workflows/new')
    const name=page.getByLabel('Workflow name',{exact:true})
    await name.fill('Focused draft')
    await page.getByRole('button',{name:/^Add (first )?node$/}).waitFor()
    const editor=await page.locator('.wf-editor-full').boundingBox()
    assert.ok(editor)
    assert.equal(Math.round(editor.x),0)
    assert.equal(Math.round(editor.width),viewport.width)
    assert.equal(await page.locator('.wf-library-page').count(),0)
    assert.equal(await page.locator('aside.sidebar').count(),0)
    const back=page.getByRole('button',{name:'Workflows',exact:true})
    assert.equal(await page.locator('.focused-workspace-menu').count(),0)
    await back.focus();await page.keyboard.press('Enter')
    const discard=page.getByRole('dialog',{name:'Discard unsaved changes?',exact:true})
    await discard.waitFor()
    await discard.getByRole('button',{name:'Keep editing',exact:true}).click()
    await discard.waitFor({state:'hidden'})
    assert.equal(await name.inputValue(),'Focused draft')
    assert.ok(page.url().endsWith('/workflows/new'))
    await back.click()
    await discard.getByRole('button',{name:'Discard changes',exact:true}).click()
    await page.getByRole('heading',{name:'My workflows'}).waitFor()
    assert.ok(page.url().endsWith('/workflows'))
    assert.equal(await page.locator('.focused-workspace-menu').count(),0)
    assert.equal(await page.locator('aside.sidebar').count(),1)
  }
})
