import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
const fixture = JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json', import.meta.url), 'utf8'))
const baseSession = fixture.scenarios.find(item => item.id === 'session-active').response
const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true',
  'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' }
const error = (code, message = code) => ({ error: { code, message, field_errors: [] } })
const created = '2026-12-27T00:00:00Z'
const makeCard = (name, is_pinned = false) => ({
  id: randomUUID(), name, is_pinned, created_at: created, archived_at: null,
  latest_version: {id: randomUUID(), version: 2, created_at: created},
  node_count: 1, input_kind:'CSV', operation_codes:['export'],
})
const metadata = ({ latest_version, node_count, input_kind, operation_codes, ...card }) => card
const row = (page, name) => page.getByRole('rowheader').filter({ has: page.getByRole('button', { name: 'Edit ' + name, exact: true }) })
let browser
before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

async function fixturePage(t, cards, configure = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(10_000)
  let owner = baseSession.user.id
  let data = cards
  const requests = []
  const mutations = []
  const resourceReads = []
  const receipts = new Map()
  const respond = (route, json, status = 200) => route.fulfill({ json, status, headers: cors }).catch(() => {})
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method()
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (path === '/api/v1/auth/session') return respond(route, {
      ...baseSession, user: {...baseSession.user,id:owner},
      capabilities: {...baseSession.capabilities, workflow_management: true},
    })
    if (path === '/api/v1/workflows' && method === 'GET') {
      const params = Object.fromEntries(url.searchParams)
      requests.push(params)
      assert.ok(!(params.pinned_only && params.archived_only))
      if (configure.legacyPins && params.pinned_only) {
        const {is_pinned,...legacy}=data[0]
        return respond(route,{items:[legacy],next_cursor:'must-not-follow'})
      }
      const filtered = data.filter(card => (params.archived_only === 'true' ? card.archived_at !== null : card.archived_at === null)
        && (params.pinned_only !== 'true' || card.is_pinned === true)
        && (!params.q || card.name.toLowerCase().includes(params.q.toLowerCase())))
      if (params.sort === 'name_asc') filtered.sort((a,b)=>a.name.localeCompare(b.name))
      const from = params.cursor ? 50 : 0
      return respond(route,{items:filtered.slice(from,from + 50),next_cursor:filtered.length > from + 50 ? 'opaque+/= $' : null})
    }
    const detail = /^\/api\/v1\/workflows\/([^/]+)$/.exec(path)
    if (method === 'GET' && detail) {
      resourceReads.push(path)
      const found=data.find(card=>card.id===detail[1])
      return found ? respond(route,found) : respond(route,error('RESOURCE_UNAVAILABLE'),404)
    }
    const match = /^\/api\/v1\/workflows\/([^/]+)\/(pin|rename|archive|restore)$/.exec(path)
    if (match && method === 'POST') {
      const [ , id, command] = match, body = request.postDataJSON()
      mutations.push({command,id,body})
      const found = data.find(card=>card.id===id)
      if (!found) return respond(route,error('RESOURCE_UNAVAILABLE'),404)
      if (command === 'pin') {
        const failure = await configure.pinFailure?.(body)
        if (failure) return respond(route,error('SERVICE_UNAVAILABLE'),503)
        found.is_pinned = body.is_pinned
        return respond(route,{id,is_pinned:found.is_pinned})
      }
      if (command === 'rename') found.name = body.name
      if (command === 'archive') { found.archived_at = created; found.is_pinned = false }
      if (command === 'restore') { found.archived_at = null; found.is_pinned = false }
      return respond(route, metadata(found))
    }
    if (path === '/api/v1/workflows' && method === 'POST') {
      const body = request.postDataJSON()
      mutations.push({command:'copy',body})
      const existing = receipts.get(body.request_key)
      if (existing) return respond(route, existing, 201)
      const copied = makeCard(body.name)
      copied.latest_version.version = 1
      const result = {
        workflow: {id:copied.id,name:copied.name,created_at:copied.created_at,archived_at:null},
        version: {...copied.latest_version,workflow_id:copied.id,published_at:created},
        graph:{nodes:[{id:randomUUID(),operation_version_id:randomUUID(),title:'Export',parameters:{delimiter:','},position_x:0,position_y:0}],edges:[]},
        node_id_map:[],
      }
      receipts.set(body.request_key,result)
      data.push(copied)
      if (configure.loseCopy) return respond(route,error('SERVICE_UNAVAILABLE'),503)
      return respond(route,result,201)
    }
    if (path.startsWith('/api/v1/workflow-saves/')) {
      const result = receipts.get(path.split('/').at(-1))
      // Deliberately delayed receipt visibility: a 404 cannot discard the copy key.
      return result && !configure.loseCopy
        ? respond(route,{state:'SUCCEEDED',result})
        : respond(route,error('RESOURCE_UNAVAILABLE'),404)
    }
    resourceReads.push(path)
    // Fail closed; every API call is local synthetic data, never a real backend.
    return respond(route,error('RESOURCE_UNAVAILABLE'),404)
  })
  await page.goto(origin + '/workflows')
  await page.getByRole('button',{name:'List view',exact:true}).click()
  return { page, requests, mutations, resourceReads, switchOwner(id, nextCards) { owner=id;data=nextCards } }
}

const action = async (page, name, item) => {
  await page.getByRole('button', { name:'Actions for ' + name, exact:true }).click()
  await page.getByRole('menuitem', {name:item, exact:true}).click()
}
const pins = page => page.locator('aside').getByRole('list',{name:'Pinned workflows',exact:true})

test('Connected pins: separate 50+1 sidebar pages, optimistic rollback, revalidation, mobile filtered view and owner switch', async t => {
  const orders = makeCard('Orders')
  const pinned = Array.from({length:51},(_,i)=>makeCard('Pinned ' + String(i+1).padStart(2,'0'),true))
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  t.after(()=>release.resolve())
  let reject = true
  const {page,requests,mutations,switchOwner}=await fixturePage(t,[orders,...pinned],{pinFailure: async ()=>{
    if (!reject) return false
    entered.resolve(); await release.promise; return true
  }})
  await row(page,'Orders').waitFor()
  await pins(page).getByRole('link',{name:'Pinned 51',exact:true}).waitFor()
  assert.equal(await pins(page).getByRole('link').count(),51)
  assert.ok(requests.some(query=>query.pinned_only==='true' && query.cursor==='opaque+/= $'))
  await action(page,'Orders','Pin workflow')
  await entered.promise
  await pins(page).getByRole('link',{name:'Orders',exact:true}).waitFor()
  release.resolve()
  await page.getByRole('alert').getByText(/previous state has been restored/).waitFor()
  await pins(page).getByRole('link',{name:'Orders',exact:true}).waitFor({state:'detached'})
  reject = false
  await page.getByText('Loading your saved workflows…',{exact:true}).waitFor({state:'hidden'})
  const pinConfirmed = page.waitForResponse(response => response.url().endsWith('/pin') && response.status() === 200)
  await action(page,'Orders','Pin workflow')
  await pinConfirmed
  await pins(page).getByRole('link',{name:'Orders',exact:true}).waitFor()
  await page.getByText('Loading your saved workflows…',{exact:true}).waitFor({state:'hidden'})
  assert.equal(orders.is_pinned,true)
  assert.deepEqual(mutations.filter(item=>item.command==='pin').map(item=>item.body),[{is_pinned:true},{is_pinned:true}])
  await page.getByRole('button',{name:'Collapse navigation'}).click()
  await page.locator('aside').getByRole('button',{name:'Pinned',exact:true}).focus()
  await page.getByRole('link',{name:'Open pinned library'}).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('link',{name:'Open pinned library'}).waitFor({state:'detached'})
  await page.getByRole('button',{name:'Expand navigation'}).click()
  await page.setViewportSize({width:390,height:844})
  await page.locator('aside').getByRole('link',{name:'Pinned',exact:true}).click()
  await page.getByRole('heading',{name:'Pinned workflows'}).waitFor()
  await page.waitForFunction(()=>document.querySelector('[aria-label="Grid view"]')?.tabIndex===-1)
  assert.equal(await page.getByRole('button',{name:'Grid view',exact:true}).getAttribute('aria-pressed'),'true')
  await page.getByRole('button',{name:'List view',exact:true}).click()
  await page.getByRole('searchbox',{name:'Search workflows'}).fill('Pinned 0')
  await row(page,'Pinned 01').waitFor()
  const sorted = page.waitForResponse(response => {
    const url=new URL(response.url())
    return url.pathname==='/api/v1/workflows' && url.searchParams.get('pinned_only')==='true' &&
      url.searchParams.get('q')==='Pinned 0' && url.searchParams.get('sort')==='name_asc'
  })
  await page.getByRole('button',{name:'Sort workflows',exact:true}).click()
  await page.getByRole('menuitemradio',{name:'Name A–Z',exact:true}).click()
  await sorted
  assert.equal(await row(page,'Orders').count(),0)
  switchOwner('other-owner',[makeCard('Other pin',true)])
  await page.reload()
  await page.getByRole('article',{name:'Other pin',exact:true}).waitFor()
  assert.equal(await page.getByRole('button',{name:'Grid view',exact:true}).getAttribute('aria-pressed'),'true')
  assert.equal(await page.getByRole('article',{name:'Pinned 01',exact:true}).count(),0)
})

test('Connected management: rename retains saved version, copy retries original receipt, archive/restore remove pin', async t => {
  const source = makeCard('Orders',true)
  const {page,mutations,requests}=await fixturePage(t,[source],{loseCopy:true})
  await row(page,'Orders').waitFor()
  await action(page,'Orders','Rename')
  await page.getByRole('dialog',{name:'Rename workflow',exact:true}).waitFor()
  await page.getByRole('textbox',{name:'Workflow name'}).fill('Report')
  await page.getByRole('button',{name:'Save name'}).click()
  await row(page,'Report').waitFor()
  const versionMetadata = page.getByRole('rowheader').filter({has:page.getByRole('button',{name:'Edit Report',exact:true})}).getByText('v2',{exact:true})
  await versionMetadata.waitFor()
  assert.equal(await versionMetadata.count(),1)
  await pins(page).getByRole('link',{name:'Report',exact:true}).waitFor()
  await page.getByText('Loading your saved workflows…',{exact:true}).waitFor({state:'hidden'})
  await action(page,'Report','Duplicate')
  await page.getByRole('dialog',{name:'Copy workflow',exact:true}).waitFor()
  await page.getByRole('textbox',{name:'Workflow name'}).fill('Report copy')
  await page.getByRole('button',{name:'Create copy'}).click()
  await page.getByRole('alert').getByText(/copy could not be confirmed/).waitFor()
  await page.reload()
  await row(page,'Report').waitFor()
  await action(page,'Report','Duplicate')
  assert.equal(await page.getByRole('textbox',{name:'Workflow name'}).inputValue(),'Report copy')
  assert.equal(await page.getByRole('textbox',{name:'Workflow name'}).isDisabled(),true)
  await page.getByRole('button',{name:'Check and retry copy'}).click()
  await page.getByText('Created copy Report copy.',{exact:true}).waitFor()
  const copy = mutations.filter(item=>item.command==='copy')
  assert.equal(copy.length,2)
  assert.equal(copy[0].body.source_version_id,source.latest_version.id)
  assert.deepEqual(copy[0].body,copy[1].body)
  assert.deepEqual(Object.keys(copy[0].body).sort(),['name','request_key','source_version_id'])
  await page.getByText('Loading your saved workflows…',{exact:true}).waitFor({state:'hidden'})
  await action(page,'Report','Archive')
  await page.getByRole('dialog',{name:'Archive workflow',exact:true}).waitFor()
  await page.getByRole('button',{name:'Archive workflow',exact:true}).click()
  await page.getByRole('button',{name:'Open Report',exact:true}).waitFor({state:'detached'})
  await pins(page).getByRole('link',{name:'Report',exact:true}).waitFor({state:'detached'})
  await page.getByRole('navigation',{name:'Workflow library sections'}).getByRole('button',{name:'Archived',exact:true}).click()
  await page.getByRole('heading',{name:'Archived workflows'}).waitFor()
  await page.getByRole('rowheader').getByText('Report',{exact:true}).waitFor()
  assert.ok(await page.getByRole('button',{name:'New workflow',exact:true}).isEnabled())
  assert.ok(await page.getByRole('searchbox',{name:'Search archive',exact:true}).isVisible())
  await page.getByRole('button',{name:'Restore Report',exact:true}).click()
  await page.getByRole('dialog',{name:'Restore workflow',exact:true}).waitFor()
  assert.equal(mutations.filter(item=>item.command==='restore').length,0)
  await page.getByRole('button',{name:'Cancel',exact:true}).click()
  await page.getByRole('dialog',{name:'Restore workflow',exact:true}).waitFor({state:'hidden'})
  assert.equal(await page.getByRole('button',{name:'Open Report',exact:true}).count(),0)
  assert.equal(await page.getByRole('button',{name:'Edit Report',exact:true}).count(),0)
  await page.getByRole('button',{name:'Actions for Report',exact:true}).click()
  assert.equal(await page.getByRole('menuitem',{name:'Pin workflow',exact:true}).count(),0)
  assert.equal(await page.getByRole('menuitem',{name:'Duplicate',exact:true}).count(),1)
  await page.getByRole('menuitem',{name:'Restore',exact:true}).click()
  await page.getByRole('dialog',{name:'Restore workflow',exact:true}).waitFor()
  await page.getByRole('button',{name:'Restore workflow',exact:true}).click()
  await page.getByText('No archived workflows',{exact:true}).waitFor()
  await page.getByRole('navigation',{name:'Workflow library sections'}).getByRole('button',{name:'Active',exact:true}).click()
  await page.getByRole('button',{name:'Open Report',exact:true}).waitFor()
  assert.equal(source.is_pinned,false)
  assert.equal(await pins(page).getByRole('link',{name:'Report',exact:true}).count(),0)
  assert.ok(requests.some(query=>query.archived_only==='true' && !query.cursor))
})

test('Legacy pinned-list response stops traversal and never presents unverified pins', async t => {
  const card=makeCard('Legacy workflow')
  delete card.is_pinned
  const {page,requests}=await fixturePage(t,[card],{legacyPins:true})
  await row(page,'Legacy workflow').waitFor()
  await page.locator('aside').getByRole('button',{name:'Pinned',exact:true}).waitFor()
  assert.equal(await page.locator('aside').getByRole('link',{name:'Legacy workflow',exact:true}).count(),0)
  assert.equal(requests.filter(query=>query.cursor==='must-not-follow').length,0)
  await page.getByRole('button',{name:'Actions for Legacy workflow'}).click()
  assert.equal(await page.getByRole('menuitem',{name:'Pin workflow',exact:true}).count(),0)
})

test('Direct archived editor/launch URLs reject owner metadata before version, graph or upload retrieval', async t => {
  const archived = {...makeCard('Archived report'),archived_at:created}
  const {page,resourceReads,mutations}=await fixturePage(t,[archived])
  await page.goto(origin + '/workflows/' + archived.id + '/edit')
  await page.getByRole('alert').getByText('Restore this archived workflow before editing.').waitFor()
  assert.equal(await page.getByRole('button',{name:'Save',exact:true}).isDisabled(),true)
  assert.equal(await page.getByRole('combobox',{name:'Input format',exact:true}).isDisabled(),true)
  await page.goto(origin + '/workflows/' + archived.id + '/versions/' + archived.latest_version.id + '/launch')
  await page.getByRole('alert').getByText('Restore this archived workflow before launching.').waitFor()
  assert.equal(await page.getByRole('heading',{name:'Input file'}).count(),0)
  assert.equal(await page.getByRole('button',{name:'Run workflow'}).count(),0)
  assert.equal(resourceReads.filter(path=>path==='/api/v1/workflows/' + archived.id).length,2)
  assert.equal(resourceReads.some(path=>/\/(workflow-versions|uploads|operations)(?:\/|$)/.test(path)),false)
  assert.deepEqual(mutations,[])
})
