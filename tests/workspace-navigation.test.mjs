import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5187'
const session = JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json', import.meta.url), 'utf8')).scenarios.find(item => item.id === 'session-active').response
const created = '2026-12-27T00:00:00Z'
const card = {id:'pinned-report', name:'Pinned report', is_pinned:true, created_at:created, archived_at:null, latest_version:{id:'version-1',version:1,created_at:created}, input_kind:'CSV',node_count:1,operation_codes:['export']}

test('FVA-03 rail, pinned disclosure, collapsed keyboard popup, dock and profile actions', async t => {
  const browser = await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  t.after(() => browser.close())
  const page = await browser.newPage({viewport:{width:1440,height:900},colorScheme:'light',reducedMotion:'reduce'})
  const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type'}
  const mutations=[]
  await page.route('**/api/v1/**',route=>{
    const request=route.request(), url=new URL(request.url())
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:cors})
    if(request.method()!=='GET')mutations.push(url.pathname)
    if(url.pathname.endsWith('/auth/session'))return route.fulfill({json:{...session,capabilities:{...session.capabilities,workflow_management:true}},headers:cors})
    if(url.pathname==='/api/v1/workflows')return route.fulfill({json:{items:[card],next_cursor:null},headers:cors})
    return route.fulfill({status:404,headers:cors})
  })
  await page.goto(origin+'/workflows')
  const rail=page.locator('.sidebar'), pinned=rail.getByRole('list',{name:'Pinned workflows',exact:true})
  await pinned.getByRole('link',{name:card.name,exact:true}).waitFor()
  assert.equal(Math.round((await rail.boundingBox()).width),218)
  const pinnedToggle=rail.getByRole('button',{name:'Collapse pinned workflows',exact:true})
  await pinnedToggle.focus(); await page.keyboard.press('Enter')
  assert.equal(await pinned.count(),0)
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Expand pinned workflows')
  await page.keyboard.press('Enter'); await pinned.waitFor()
  await page.setViewportSize({width:834,height:1194})
  assert.equal(Math.round((await rail.boundingBox()).width),196)
  await rail.getByRole('button',{name:'Collapse navigation'}).click()
  assert.equal(Math.round((await rail.boundingBox()).width),64)
  const compact=rail.getByRole('button',{name:'Pinned',exact:true})
  await compact.focus(); await rail.getByRole('link',{name:'Open pinned library'}).waitFor()
  if(process.env.VCP_NAV_SCREENSHOTS){
    await page.setViewportSize({width:1440,height:900})
    await page.screenshot({path:process.env.VCP_NAV_SCREENSHOTS+'/desktop-light-12-pinned-popup.png',animations:'disabled'})
  }
  await page.keyboard.press('Escape')
  await rail.getByRole('link',{name:'Open pinned library'}).waitFor({state:'detached'})
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Pinned')
  await page.setViewportSize({width:390,height:844})
  await rail.getByRole('link',{name:'Pinned',exact:true}).waitFor()
  const geometry=await rail.evaluate(el=>({height:el.getBoundingClientRect().height,controls:Array.from(el.querySelectorAll('nav .workspace-link,.account-trigger')).map(control=>({width:control.getBoundingClientRect().width,height:control.getBoundingClientRect().height}))}))
  assert.equal(Math.round(geometry.height),73)
  assert.equal(geometry.controls.length,4)
  assert.ok(geometry.controls.every(box=>Math.abs(box.width-geometry.controls[0].width)<1 && box.width>=44 && box.height>=44),JSON.stringify(geometry))
  assert.equal(await rail.getByRole('link',{name:'My workflows'}).getAttribute('aria-current'),'page')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  const profile=rail.getByRole('button',{name:'Profile',exact:true})
  await profile.click(); await page.getByRole('menuitem',{name:'Switch to dark theme',exact:true}).click()
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark')
  await profile.click()
  assert.equal(await page.getByRole('menuitem',{name:'History',exact:true}).count(),0,'Connected History is not exposed')
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Profile')
  await rail.getByRole('link',{name:'Pinned',exact:true}).click()
  await page.getByRole('heading',{name:'Pinned workflows'}).waitFor()
  assert.equal(await rail.getByRole('link',{name:'Pinned',exact:true}).getAttribute('aria-current'),'page')
  assert.deepEqual(mutations,[])
})
