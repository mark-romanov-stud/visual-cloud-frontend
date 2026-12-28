import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { installVisualFixtures } from './visual/fixtures.mjs'
import { states } from './visual/states.mjs'

const origin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
const session = JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json', import.meta.url), 'utf8')).scenarios.find(item => item.id === 'session-active').response
const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, OPTIONS' }
const version = { id: 'version-1', version: 1, created_at: '2026-12-27T00:00:00Z' }
const card = (id, name, summary = { input_kind: 'CSV', node_count: 4, operation_codes: ['validate', 'filter', 'filter', 'export'] }) => ({ id, name, created_at: version.created_at, archived_at: null, latest_version: version, ...summary })
const orders = card('orders', 'Orders')
const photos = card('photos', 'Photos', { input_kind: 'IMAGE', node_count: 2, operation_codes: ['resize', 'export'] })
const empty = { ...card('empty', 'Empty', { input_kind: null, node_count: 0, operation_codes: [] }), latest_version: null }
const response = (items, next_cursor = null) => ({ json: { items, next_cursor } })
let browser
before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

async function open(t, responder, list = true) {
  const page = await browser.newPage(); t.after(() => page.close())
  const requests = []
  const unexpected = []
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url())
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (url.pathname.endsWith('/auth/session')) return route.fulfill({ json: session, headers: cors })
    if (url.pathname === '/api/v1/workflows') {
      const params = Object.fromEntries(url.searchParams)
      requests.push(params)
      const result = await responder(params)
      return route.fulfill({ headers: cors, ...result }).catch(() => {})
    }
    unexpected.push(url.pathname)
    return route.fulfill({ status: 404, headers: cors })
  })
  await page.goto(origin + '/workflows')
  if (list) await page.getByRole('button', {name:'List view'}).click()
  return { page, requests, unexpected }
}
const row = (page, name) => page.getByRole('rowheader').filter({ hasText: name })

test('BE-14 reads summary without graph requests; search traverses whole server library and preserves query with opaque cursor', async t => {
  const cursor = 'opaque+/= $'
  const { page, requests, unexpected } = await open(t, params => {
    if (params.q === 'Orders') return params.cursor ? response([orders, photos]) : response([orders], cursor)
    return response([photos, empty], 'legacy-uuid')
  })
  await row(page, 'Photos').waitFor()
  await row(page, 'Empty').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Open Empty' }).isEnabled(), false)
  assert.equal(await row(page, 'Photos').getByText('IMAGE').count(), 1)
  assert.equal(await row(page, 'Photos').getByText('2 steps').count(), 1)
  await page.getByLabel('Search workflows').fill('Orders')
  await row(page, 'Orders').waitFor()
  assert.equal(await row(page, 'Photos').count(), 0)
  await page.getByRole('row').filter({ has: row(page, 'Orders') }).getByRole('img', { name: 'Operations: validate, filter, filter, export' }).waitFor()
  const sort = page.getByRole('button',{name:'Sort workflows',exact:true})
  await sort.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitemradio',{name:'Newest first',exact:true}).waitFor()
  assert.equal(await page.getByRole('menuitemradio',{name:'Newest first',exact:true}).getAttribute('aria-checked'),'true')
  await page.keyboard.press('Escape')
  await page.getByRole('menu').waitFor({state:'hidden'})
  assert.equal(await sort.evaluate(el=>el === document.activeElement),true)
  await sort.click()
  await page.getByRole('menuitemradio',{name:'Most steps',exact:true}).click()
  await row(page, 'Orders').waitFor()
  await page.getByRole('button', { name: 'Load more' }).click()
  await row(page, 'Photos').waitFor()
  assert.equal(await row(page, 'Orders').count(), 1)
  assert.deepEqual(requests.at(-1), { q: 'Orders', sort: 'steps_desc', cursor })
  assert.deepEqual(unexpected, [])
})

test('BE-14 discards stale response and restarts invalid cursor', async t => {
  const old = Promise.withResolvers(), requested = Promise.withResolvers()
  let first = 0
  t.after(() => old.resolve())
  const { page, requests } = await open(t, async params => {
    if (params.q === 'slow') { requested.resolve(); await old.promise; return response([orders]) }
    if (params.q === 'Photos' && params.cursor) return { status: 400, json: { error: { code: 'INVALID_REQUEST', message: 'Invalid cursor' } } }
    if (params.q === 'Photos') return response([photos], ++first === 1 ? 'bad-cursor' : null)
    return response([orders])
  })
  await row(page, 'Orders').waitFor()
  await page.getByLabel('Search workflows').fill('slow')
  await requested.promise
  await page.getByLabel('Search workflows').fill('Photos')
  await row(page, 'Photos').waitFor()
  old.resolve()
  const restarted = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/workflows' && url.searchParams.get('q') === 'Photos' &&
      !url.searchParams.has('cursor') && response.status() === 200
  })
  await page.getByRole('button', { name: 'Load more' }).click()
  await restarted
  await page.getByRole('button', { name: 'Load more' }).waitFor({ state: 'hidden' })
  await row(page, 'Photos').waitFor()
  assert.equal(await row(page, 'Orders').count(), 0)
  assert.equal(first, 2)
  assert.deepEqual(requests.at(-1), { q: 'Photos' })
})

test('BE-14 older server keeps usable list without pretending to search across it', async t => {
  const { input_kind, node_count, operation_codes, ...legacy } = orders
  const { page, requests } = await open(t, () => response([legacy]))
  await row(page, 'Orders').waitFor()
  assert.equal(await page.getByLabel('Search workflows').count(), 0)
  assert.equal(await row(page, 'Orders').getByText('4 steps').count(), 0)
  assert.deepEqual(requests, [{}])
})

test('FE-2.4a grid and list preferences are independent and actions stay contract-gated', async t => {
  const { page, requests } = await open(t, () => response([orders, photos, empty]), false)
  await page.getByRole('article',{name:'Orders',exact:true}).waitFor()
  assert.equal(await page.getByRole('button',{name:'Grid view'}).getAttribute('aria-pressed'),'true')
  await page.setViewportSize({width:1440,height:900})
  await page.getByRole('button',{name:'Grid view'}).click()
  const card = page.getByRole('article',{name:'Orders',exact:true})
  await card.waitFor()
  assert.equal(await card.getByRole('button',{name:'Edit Orders'}).count(),1)
  assert.equal(await card.getByRole('button',{name:'Open Orders'}).count(),1)
  await card.getByRole('button',{name:'Actions for Orders'}).click()
  await page.getByRole('menuitem',{name:'Run with new file…'}).waitFor()
  assert.equal(await page.getByRole('menuitem',{name:'Rename'}).count(),0)
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:390,height:844})
  await page.waitForFunction(()=>document.querySelector('[aria-label="Grid view"]')?.tabIndex===-1)
  await card.waitFor()
  assert.equal(await page.getByRole('button',{name:'Grid view'}).getAttribute('aria-pressed'),'true')
  await page.getByRole('button',{name:'List view'}).click()
  await row(page,'Orders').waitFor()
  assert.equal(await page.getByRole('button',{name:'List view'}).getAttribute('aria-pressed'),'true')
  await page.setViewportSize({width:1440,height:900})
  await card.waitFor()
  assert.equal(await page.getByRole('button',{name:'Grid view'}).getAttribute('aria-pressed'),'true')
  await page.setViewportSize({width:390,height:844})
  await row(page,'Orders').waitFor()
  assert.equal(await page.getByRole('button',{name:'List view'}).getAttribute('aria-pressed'),'true')
  await page.setViewportSize({width:1440,height:900})
  await card.waitFor()
  assert.deepEqual(requests,[{}])
  await page.getByRole('button',{name:'List view'}).click()
  // A different session in the same browser must not inherit another user's layout.
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { ...session, user: { ...session.user, id: 'second-user' } }, headers: cors }))
  await page.reload()
  await card.waitFor()
  assert.equal(await page.getByRole('button',{name:'Grid view'}).getAttribute('aria-pressed'),'true')
})

test('FVA catalogue geometry, shared graph semantics, and phone view focus stay usable', async t=>{
  const long=card('long','A long descriptive workflow title that must wrap without hiding its actions')
  const {page,requests,unexpected}=await open(t,()=>response([orders,photos,long,empty]),false)
  for(const [width,height] of [[1440,900],[834,1194],[690,900],[390,844],[320,640]]){
    await page.setViewportSize({width,height})
    const grid=page.getByRole('button',{name:'Grid view',exact:true})
    const list=page.getByRole('button',{name:'List view',exact:true})
    // Wait for React's breakpoint state to catch up with the viewport. The
    // selected phone view is deliberately clipped; the alternate button is the
    // visible touch target. Do not click a transient stale desktop selection.
    await page.waitForFunction(phone=>{
      const selected=document.querySelector('.wf-view-controls button[aria-pressed="true"]')
      return selected?.tabIndex===(phone?-1:0)
    },width<690)
    if(await grid.getAttribute('aria-pressed')==='true' && width<690){
      const size=await list.boundingBox()
      assert.ok(size.width>=44&&size.height>=44)
      await list.click()
      await page.waitForFunction(()=>document.querySelector('[aria-label="List view"]')?.getAttribute('aria-pressed')==='true')
    }
    if(await grid.getAttribute('aria-pressed')!=='true'){
      if(width<690){const size=await grid.boundingBox();assert.ok(size.width>=44&&size.height>=44)}
      await grid.click()
    }
    assert.equal(await grid.getAttribute('aria-pressed'),'true')
    const article=page.getByRole('article',{name:'Orders',exact:true})
    await article.getByRole('img',{name:'Operations: validate, filter, filter, export'}).waitFor()
    assert.equal(await article.locator('header').getByRole('button',{name:'Actions for Orders'}).count(),1)
    assert.equal(await article.locator('footer').getByRole('button',{name:'Open Orders'}).count(),1)
    assert.equal(await article.locator('footer').getByText('4 steps').count(),1)
    const dimensions=await page.evaluate(()=>({viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,
      controls:Array.from(document.querySelectorAll('.wf-list-controls > .wf-field,.wf-sort-button,.wf-view-controls')).map(el=>{const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height}})}))
    assert.ok(dimensions.scrollWidth<=dimensions.viewport+1,JSON.stringify(dimensions))
    const [search,sort,view]=dimensions.controls
    assert.ok(search.x+search.width<=sort.x+1 && sort.x+sort.width<=view.x+1,JSON.stringify(dimensions))
    if(width<690){await list.focus();await page.keyboard.press('Enter')}
    else await list.click()
    await row(page,'Orders').waitFor()
    const listGeometry=await row(page,'Orders').evaluate(th=>{const tr=th.closest('tr'),table=tr.closest('table'),chain=tr.querySelector('.wf-table-chain'),action=tr.lastElementChild;const box=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}};return {table:box(table),title:box(th),chain:box(chain),action:box(action),scroll:document.documentElement.scrollWidth}})
    assert.ok(listGeometry.scroll<=width+1,JSON.stringify(listGeometry))
    if(width===1440) {
      assert.ok(Math.abs((listGeometry.chain.x-listGeometry.table.x)/listGeometry.table.width-.47)<.02,JSON.stringify(listGeometry))
      assert.equal(listGeometry.title.y,listGeometry.chain.y)
    } else assert.ok(listGeometry.chain.y>=listGeometry.title.y+listGeometry.title.height-1,JSON.stringify(listGeometry))
    if(width<690) assert.equal(await grid.evaluate(el=>el===document.activeElement),true)
  }
  assert.deepEqual(requests,[{}])
  assert.deepEqual(unexpected,[])
})


test('Native workflow dialog format selector exposes only advertised formats in a themed listbox', async t => {
  const { page } = await open(t, () => response([orders]), false)
  await page.getByRole('button',{name:'New workflow',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'New workflow',exact:true})
  const format=dialog.getByRole('combobox',{name:'Input format',exact:true})
  await format.click()
  const choices=page.getByRole('listbox')
  assert.deepEqual(await choices.getByRole('option').allTextContents(),['CSV'])
  await page.keyboard.press('Escape');await choices.waitFor({state:'hidden'})
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click()
  await page.route('**/api/v1/auth/session',route=>route.fulfill({ json:{...session,capabilities:{...session.capabilities,supported_input_kinds:['CSV','IMAGE'],supported_image_formats:['PNG','JPEG'],max_image_pixels:10_000_000}},headers:cors }))
  await page.reload()
  await page.getByRole('button',{name:'New workflow',exact:true}).click()
  await format.click()
  await choices.getByRole('option',{name:'IMAGE',exact:true}).waitFor()
  assert.equal(await choices.getByRole('option').count(),2)
  await choices.getByRole('option',{name:'IMAGE',exact:true}).click()
  assert.equal(await format.textContent(),'IMAGE')
  await dialog.getByRole('button',{name:'Close dialog',exact:true}).click()
  await dialog.waitFor({state:'hidden'})
})


test('Native library modal paints only the content scrim, centers within the rail, and keeps modal focus', async t => {
  for(const colorScheme of ['light','dark']) for(const [width,height,rail] of [[1440,900,218],[834,1194,196],[390,844,0]]) {
    const page=await browser.newPage({viewport:{width,height},colorScheme,hasTouch:width<1000,reducedMotion:'reduce'})
    try {
      await page.clock.setFixedTime(new Date('2026-11-24T09:04:00Z'))
      const state=states.find(s=>s.id==='10')
      const fixtures=await installVisualFixtures(page,origin,state)
      await state.setup({page,go:path=>page.goto(origin+path),...fixtures})
      const dialog=page.getByRole('dialog',{name:'New workflow',exact:true})
      const geometry=await dialog.evaluate(el=>{
        const root=el.closest('.MuiDialog-root'),bounds=el.getBoundingClientRect()
        const backdrop=root.querySelector('.MuiBackdrop-root'),container=root.querySelector('.MuiDialog-container')
        return {x:bounds.x,width:bounds.width,bottom:bounds.bottom,fill:getComputedStyle(el).backgroundColor,
          inset:getComputedStyle(root).getPropertyValue('--wf-scrim-inset').trim(),scrim:getComputedStyle(root).getPropertyValue('--wf-scrim-color').trim(),
          paint:getComputedStyle(backdrop).backgroundImage,padding:getComputedStyle(container).paddingInlineStart}
      })
      assert.equal(geometry.fill,colorScheme==='light'?'rgb(255, 255, 255)':'rgb(39, 39, 39)')
      assert.equal(geometry.inset,rail+'px');assert.equal(geometry.padding,rail+'px');assert.ok(geometry.paint.includes('linear-gradient'))
      assert.ok(Math.abs(geometry.x+geometry.width/2-(width+rail)/2)<1,JSON.stringify(geometry))
      if(!rail)assert.ok(Math.abs(geometry.bottom-height)<1,JSON.stringify(geometry))
      for(let i=0;i<5;i++){await page.keyboard.press('Tab');assert.equal(await dialog.evaluate(el=>el.contains(document.activeElement)),true)}
      await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'})
      if(width<690){
        await page.getByRole('button',{name:'Actions for CSV price processing',exact:true}).click()
        const menu=page.getByRole('menu');await menu.waitFor()
        const colors=await menu.evaluate(el=>{const paper=el.closest('.MuiPaper-root'),root=paper.closest('.MuiPopover-root');return {fill:getComputedStyle(paper).backgroundColor,scrim:getComputedStyle(root.querySelector('.MuiBackdrop-root')).backgroundColor}})
        assert.equal(colors.fill,colorScheme==='light'?'rgb(255, 255, 255)':'rgb(39, 39, 39)')
        assert.equal(colors.scrim,colorScheme==='light'?'rgba(22, 22, 33, 0.27)':'rgba(0, 0, 0, 0.52)')
      }
    } finally {await page.close()}
  }
})

test('Active and archived catalogue rows never advertise a whole-row action on hover', async t => {
  for(const colorScheme of ['light','dark']) {
    const page=await browser.newPage({viewport:{width:1440,height:900},colorScheme,reducedMotion:'reduce'})
    try {
      await installVisualFixtures(page,origin)
      await page.goto(origin+'/workflows')
      await page.getByRole('button',{name:'List view',exact:true}).click()
      for(const section of ['Active','Archived']) {
        if(section==='Archived')await page.getByRole('navigation',{name:'Workflow library sections'}).getByRole('button',{name:section,exact:true}).click()
        const row=page.locator('.wf-table tbody tr').first();await row.waitFor()
        const background=locator=>locator.evaluate(el=>getComputedStyle(el).backgroundColor)
        const before=await background(row)
        await row.locator('.wf-table-chain').hover()
        assert.equal(await background(row),before)
        assert.equal(await row.evaluate(el=>getComputedStyle(el).cursor),'default')
        const action=row.locator('.wf-primary-action');const buttonBefore=await background(action)
        await action.hover();assert.notEqual(await background(action),buttonBefore)
        assert.equal(await background(row),before)
      }
    }finally{await page.close()}
  }
})
