import assert from 'node:assert/strict'
import { test, before, after } from 'node:test'
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { fixture, installVisualFixtures, saved } from './visual/fixtures.mjs'
import { states } from './visual/states.mjs'

const origin = process.env.VCP_HTTP_TEST_URL
if (origin && !['127.0.0.1','localhost','[::1]'].includes(new URL(origin).hostname)) throw Error('Loopback only')
const baseline = process.env.VCP_AUDIT_BASELINE === '1', output = process.env.VCP_AUDIT_OUTPUT
let browser
before(async () => { if(origin) { browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE}); if(output)await mkdir(output,{recursive:true}) } })
after(async()=>{ await browser?.close() })
const dimensions={narrow:[320,700],phone:[390,844],tablet:[834,1194],landscape:[700,320],desktop:[1440,900]}
const button=(page,name)=>page.getByRole('button',{name,exact:true})
async function open(device,theme) {
  const [width,height]=dimensions[device]
  return browser.newPage({viewport:{width,height},colorScheme:theme,hasTouch:device!=='desktop',reducedMotion:'reduce'})
}
async function screenshot(page,name) { if(output) { await page.evaluate(()=>document.fonts.ready); await page.screenshot({path:`${output}/${name}-${baseline?'before':'after'}.png`,animations:'disabled'}) } }
async function visual(page,id) {
  const state=states.find(x=>x.id===id), fixtures=await installVisualFixtures(page,origin,state)
  await state.setup({page,go:path=>page.goto(origin+path),...fixtures})
}
const viewportFits=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)
const active=fixture('session-active'), workflow={...saved.workflow, name:'Quarterly records workflow — long name for responsive layout',is_pinned:false,latest_version:saved.version}
const id='54f00000-0000-4000-8000-000000000075'
const rows=[{run_id:id,workflow_version_id:saved.version.id,workflow_version:1,priority:'BALANCED',status:'SUCCEEDED',accepted_at:'2026-12-28T15:00:00.010Z',started_at:'2026-12-28T15:00:00.100Z',finished_at:'2026-12-28T15:00:00.300Z',steps:[],failure:null}]

for (const theme of ['dark','light']) {
  test(`H-01: date input bounds and filter behavior (${theme})`,{skip:!origin},async()=>{
    const page=await open('narrow',theme)
    try {
      await page.route('**/api/v1/**',r=>{
        const u=new URL(r.request().url()),json=data=>r.fulfill({json:data})
        if(u.pathname==='/api/v1/auth/session')return json({...active,capabilities:{...active.capabilities,history:true,workflow_management:true}})
        if(u.pathname==='/api/v1/workflows')return json({items:[workflow],next_cursor:null})
        if(u.pathname==='/api/v1/workflows/'+workflow.id)return json(workflow)
        if(u.pathname==='/api/v1/runs')return json({items:rows,next_cursor:null})
        return r.fulfill({status:404,json:{error:{code:'RESOURCE_UNAVAILABLE',message:'Not available',field_errors:[]}}})
      })
      await page.goto(origin+'/workflows/'+workflow.id+'/history')
      await page.getByRole('link',{name:'Open run '+id,exact:true}).filter({visible:true}).waitFor()
      await screenshot(page,`H01-narrow-${theme}`)
      if(!baseline){
        assert.ok(await viewportFits(page))
        const [from,to]=await page.locator('.history-controls input[type=date]').evaluateAll(inputs=>inputs.map(e=>{ const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width} }))
        assert.ok(from.right<=320 && to.right<=320 && (from.right<=to.x || from.bottom<=to.y))
        assert.ok(from.width>=150 && to.width>=150)
        await page.getByLabel('From (UTC)').fill('2026-12-28');await page.getByLabel('To (UTC)').fill('2026-12-28')
        await button(page,'Apply filters').click()
        assert.equal(new URL(page.url()).searchParams.get('from'),'2026-12-28')
        assert.equal(new URL(page.url()).searchParams.get('to'),'2026-12-28')
        await page.getByRole('link',{name:'Open run '+id,exact:true}).filter({visible:true}).waitFor()
        await button(page,'Clear filters').click();assert.equal(new URL(page.url()).search,'')
      }
    }finally{await page.close()}
  })
  test(`N-01: short sidebar navigation and pinned access (${theme})`,{skip:!origin},async()=>{
    const page=await open('landscape',theme)
    try {
      await visual(page,'26')
      const nav=page.getByRole('navigation',{name:'Workspace'}), pinned=nav.getByRole('list',{name:'Pinned workflows'}), pin=pinned.getByRole('link',{name:'Image resize'})
      await pin.waitFor();await screenshot(page,`N01-landscape-${theme}`)
      await pin.scrollIntoViewIfNeeded();await screenshot(page,`N01-landscape-${theme}-pins`)
      if(!baseline){
        const footer=await button(page,'Profile').boundingBox(), area=await nav.boundingBox()
        assert.ok(area.y+area.height<=footer.y)
        assert.ok(await nav.evaluate(n=>n.scrollHeight>n.clientHeight))
        await pin.scrollIntoViewIfNeeded();const row=await pin.boundingBox();assert.ok(row.y+row.height<=footer.y)
        await button(page,'Collapse navigation').click();await button(page,'Expand navigation').waitFor()
        await nav.getByRole('button',{name:'Pinned',exact:true}).click();await nav.getByRole('link',{name:'Open pinned library'}).waitFor()
        const popup=nav.getByRole('list',{name:'Pinned workflows'}).getByRole('link',{name:'Image resize'})
        await popup.waitFor();assert.ok(await popup.isVisible())
        await page.keyboard.press('Escape');await button(page,'Expand navigation').click();await button(page,'Collapse navigation').waitFor()
        await button(page,'Profile').click();await page.getByRole('menuitem',{name:'Profile',exact:true}).waitFor()
      }
    }finally{await page.close()}
  })
  test(`R-01: intact B1 ratios, no horizontal overflow, Review access (${theme})`,{skip:!origin},async()=>{
    for(const device of ['tablet','landscape','phone','desktop']) {
      const page=await open(device,theme)
      try {
        await visual(page,'26');await screenshot(page,`R01-${device}-${theme}`)
        if(device==='landscape'){ await page.locator('.observed-section-tools').evaluate(el=>el.scrollIntoView({block:'start'}));await screenshot(page,`R01-${device}-${theme}-table`) }
        if(!baseline){
          assert.ok(await viewportFits(page))
          const ratios=await page.locator('.observed-b1-table .observed-number').evaluateAll(nodes=>nodes.map(e=>{
            const range=document.createRange();range.selectNodeContents(e);const rects=[...range.getClientRects()];return {text:e.textContent,lines:new Set(rects.map(r=>Math.round(r.top))).size, fitting:rects.every(r=>r.right<=innerWidth)}
          }))
          assert.ok(ratios.length>0);assert.ok(ratios.every(r=>r.lines===1&&r.fitting),JSON.stringify(ratios))
          await button(page,'Review CSV Small / Grouped').click();assert.equal(await button(page,'Review CSV Small / Grouped').getAttribute('aria-expanded'),'true')
          await page.getByRole('region',{name:'CSV · Small / Grouped'}).waitFor()
        }
      }finally{await page.close()}
    }
  })
  test(`R-01: B1 card placement through mobile/tablet breakpoint (${theme})`,{skip:!origin},async()=>{
    const page=await open('phone',theme)
    try {
      await visual(page,'26')
      for(const width of [550,600,650,689,690]) {
        await page.setViewportSize({width,height:844})
        await page.waitForFunction(()=>getComputedStyle(document.querySelector('.observed-workload-row')).gridTemplateColumns.split(' ').length===3)
        const cells=await page.locator('.observed-workload-row').first().evaluate(row=>[...row.cells].map(cell=>{const r=cell.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}}))
        assert.ok(Math.abs(cells[0].y-cells[4].y)<4,`${width}: format/status should share line`)
        assert.ok(Math.abs(cells[2].y-cells[3].y)<4 && cells[3].x>cells[2].x,`${width}: ratios should share line`)
        assert.ok(cells[5].x>cells[3].x,`${width}: disclosure on right`)
        assert.ok(await viewportFits(page))
      }
    }finally{await page.close()}
  })
  test(`E-01: terminal gap removed, active reserve intact (${theme})`,{skip:!origin},async()=>{
    for(const device of ['phone','desktop'])for(const state of ['21','22','24']) {
      const page=await open(device,theme)
      try {
        await visual(page,state);await screenshot(page,`E01-${device}-${theme}-state${state}`)
        if(!baseline){
          const reserve=page.locator(state==='24'?'.run-inspector .run-freshness-slot':'.run-story .run-freshness-slot')
          if(state==='21') assert.ok((await reserve.boundingBox()).height>=76)
          else assert.equal(await reserve.isVisible(),false)
        }
      }finally{await page.close()}
    }
  })
}
