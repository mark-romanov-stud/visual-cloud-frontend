import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { comparePixels } from './visual/pixels.mjs'

const origin = new URL(process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5207').origin
const httpOrigin = process.env.VCP_HTTP_TEST_URL
for (const url of [origin,httpOrigin].filter(Boolean)) if (!['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname)) throw Error('Use loopback test servers only.')
const fixtures = JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json',import.meta.url),'utf8'))
const scenario = id => fixtures.scenarios.find(item=>item.id===id).response
const workflowId = fixtures.save_response.workflow.id
const path = '/workflows/' + workflowId + '/history'
const listPath = '/api/v1/workflows/' + workflowId + '/runs'
const [completed,failed] = scenario('history-list').items
const runLink = (page,id) => page.getByRole('link',{name:'Open run '+id,exact:true})
const button = (page,name) => page.getByRole('button',{name,exact:true})
let browser
before(async()=>{browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE,args:['--disable-gpu','--disable-gpu-compositing']})})
after(async()=>{await browser?.close()})
async function signedIn(t, options={}, uiLogin=false) {
  const context=await browser.newContext({viewport:{width:1440,height:900},locale:'en-US',timezoneId:'UTC',...options})
  t.after(()=>context.close())
  const page=await context.newPage();page.setDefaultTimeout(10_000)
  if (uiLogin) {
    await page.goto(origin+'/login')
    await page.getByLabel('Email',{exact:true}).fill('demo@example.test')
    await page.getByLabel('Password',{exact:true}).fill('demo-password')
    await button(page,'Sign in').click()
    await page.getByRole('heading',{name:'My workflows',exact:true}).waitFor()
  } else {
    const login=await page.request.post(origin+'/api/v1/auth/login',{headers:{origin},data:{email:'demo@example.test',password:'demo-password'}})
    assert.equal(login.status(),200)
  }
  const errors=[];page.on('pageerror',error=>errors.push(error.message));t.after(()=>assert.deepEqual(errors,[]))
  return page
}
async function chooseStatus(page,status) {
  await page.getByRole('combobox',{name:'Status',exact:true}).click()
  await page.getByRole('option',{name:status,exact:true}).click()
}
async function openFromLibrary(page) {
  await page.goto(origin+'/workflows')
  await button(page,'Actions for '+fixtures.save_response.workflow.name).click()
  await page.getByRole('menuitem',{name:'Run history',exact:true}).click()
  await page.waitForURL(origin+path)
  await runLink(page,completed.run_id).waitFor()
}

test('History normal workflow entry → exact saved run → real back retains cursor and filters',async t=>{
  const page=await signedIn(t,{},true)
  const requested=[];page.on('request',req=>requested.push(new URL(req.url()).pathname))
  await openFromLibrary(page)
  await page.getByRole('table',{name:'Run history'}).getByText('Persistent worker',{exact:true}).waitFor()
  await button(page,'Next page').click()
  await runLink(page,failed.run_id).waitFor()
  const pagedUrl=page.url()
  assert.ok(new URL(pagedUrl).searchParams.get('cursor'))
  await runLink(page,failed.run_id).click()
  await page.waitForURL(origin+'/runs/'+failed.run_id)
  await page.getByRole('heading',{name:fixtures.save_response.workflow.name,exact:true}).waitFor()
  await page.getByRole('alert').getByText(/Required column price is missing/).waitFor()
  await button(page,'Back to run history').click()
  await runLink(page,failed.run_id).waitFor()
  assert.equal(page.url(),pagedUrl)
  assert.equal(await runLink(page,failed.run_id).evaluate(link=>link===document.activeElement),true)
  await button(page,'Previous page').click()
  await runLink(page,completed.run_id).waitFor()
  await chooseStatus(page,'Succeeded')
  await page.getByLabel('From (UTC)',{exact:true}).fill('2026-11-24')
  await page.getByLabel('To (UTC)',{exact:true}).fill('2026-11-24')
  await button(page,'Apply filters').click()
  await runLink(page,completed.run_id).waitFor()
  const filteredUrl=page.url()
  await runLink(page,completed.run_id).focus();await page.keyboard.press('Enter')
  await page.waitForURL(origin+'/runs/'+completed.run_id)
  await page.locator('.run-summary-details > summary').click()
  await page.locator('.run-summary-details').getByText('v1 · ',{exact:false}).waitFor()
  await page.goBack()
  await runLink(page,completed.run_id).waitFor()
  assert.equal(page.url(),filteredUrl)
  assert.equal(await page.getByLabel('From (UTC)',{exact:true}).inputValue(),'2026-11-24')
  assert.match(await page.getByRole('combobox',{name:'Status'}).innerText(),/Succeeded/)
  assert.ok(requested.includes('/api/v1/runs/'+completed.run_id))
  await page.reload();await runLink(page,completed.run_id).waitFor()
  assert.equal(page.url(),filteredUrl)
})

test('History HTTP failures retry, empty filters and invalid period make no list request',async t=>{
  const page=await signedIn(t)
  let reject=true, count=0
  await page.route('**'+listPath+'*',route=>{
    count++
    return reject ? route.fulfill({status:503,json:{error:{code:'SERVICE_UNAVAILABLE',message:'private server internals',field_errors:[]}}}) : route.continue()
  })
  await page.goto(origin+path)
  await page.getByRole('alert').getByText('Could not load run history.',{exact:true}).waitFor()
  assert.equal(await page.getByText('private server internals').count(),0)
  reject=false;await button(page,'Retry').click();await runLink(page,completed.run_id).waitFor()
  await chooseStatus(page,'Running');await button(page,'Apply filters').click()
  await page.getByRole('status').getByText('No runs match these filters.',{exact:true}).waitFor()
  await page.getByLabel('From (UTC)').fill('2026-11-25');await page.getByLabel('To (UTC)').fill('2026-11-24')
  const before=count;await button(page,'Apply filters').click()
  await page.getByRole('alert').getByText('From must be on or before To.',{exact:true}).waitFor()
  assert.equal(count,before)
  await button(page,'Clear filters').click();await runLink(page,completed.run_id).waitFor()
})

test('History stale response, malformed cursor and repeated cursor fail safely with recovery',async t=>{
  const page=await signedIn(t)
  let release, entered
  const started=new Promise(resolve=>{entered=resolve})
  const blocked=new Promise(resolve=>{release=resolve})
  t.after(()=>release())
  await page.route('**'+listPath+'*',async route=>{
    if (!new URL(route.request().url()).searchParams.get('status')) {entered();await blocked;return route.fulfill({json:{items:[completed],next_cursor:null}}).catch(()=>{})}
    return route.continue()
  })
  await page.goto(origin+path);await started
  await page.getByRole('status').getByText('Loading run history…',{exact:true}).waitFor()
  await chooseStatus(page,'Failed');await button(page,'Apply filters').click();await runLink(page,failed.run_id).waitFor()
  release();assert.equal(await runLink(page,completed.run_id).count(),0)
  await page.unroute('**'+listPath+'*')
  await page.goto(origin+path+'?cursor=invalid%2B%2F')
  await page.getByRole('alert').getByText('Could not load run history.',{exact:true}).waitFor()
  await button(page,'Back to first page').click();await runLink(page,completed.run_id).waitFor()
  await page.route('**'+listPath+'*',route=>route.fulfill({json:{items:[completed],next_cursor:'repeat'}}))
  await page.reload();await runLink(page,completed.run_id).waitFor();await button(page,'Next page').click()
  await page.getByRole('alert').getByText('Could not load run history.',{exact:true}).waitFor()
  assert.equal(await runLink(page,completed.run_id).count(),0)
})

test('History missing and foreign workflow are indistinguishable and direct runs retain no foreign return context',async t=>{
  const page=await signedIn(t)
  await page.goto(origin+'/workflows/missing/history')
  await page.getByRole('heading',{name:'Workflow unavailable',exact:true}).waitFor()
  const missing=await page.locator('.history-state').innerText()
  await page.request.post(origin+'/api/v1/auth/login',{headers:{origin},data:{email:'second@example.test',password:'demo-password'}})
  await page.goto(origin+path)
  await page.getByRole('heading',{name:'Workflow unavailable',exact:true}).waitFor()
  assert.equal(await page.locator('.history-state').innerText(),missing)
  assert.equal(await runLink(page,completed.run_id).count(),0)
  await page.goto(origin+'/runs/'+completed.run_id)
  await page.getByRole('alert').waitFor()
  assert.equal(await button(page,'Back to run history').count(),0)
})

test('Connected mode gates direct history and desktop/phone workflow menu without probing draft endpoint', {skip:!httpOrigin},async t=>{
  const context=await browser.newContext();t.after(()=>context.close())
  const page=await context.newPage();page.setDefaultTimeout(10_000)
  const requests=[]
  await page.route('**/api/v1/**',route=>{
    const url=new URL(route.request().url());requests.push(url.pathname)
    const cors={'Access-Control-Allow-Origin':httpOrigin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type'}
    if (route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors})
    if (url.pathname==='/api/v1/auth/session')return route.fulfill({headers:cors,json:{...scenario('session-active'),capabilities:{...scenario('session-active').capabilities,workflow_management:true,history:true}}})
    if (url.pathname==='/api/v1/workflows')return route.fulfill({headers:cors,json:{items:[{...fixtures.save_response.workflow,is_pinned:false,latest_version:fixtures.save_response.version}],next_cursor:null}})
    return route.fulfill({status:404,headers:cors,json:{error:{code:'RESOURCE_UNAVAILABLE',message:'Unavailable',field_errors:[]}}})
  })
  await page.goto(httpOrigin+path);await page.getByRole('heading',{name:'Resource unavailable',exact:true}).waitFor()
  for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
    await page.setViewportSize(viewport);await page.goto(httpOrigin+'/workflows')
    await button(page,'Actions for '+fixtures.save_response.workflow.name).click()
    assert.equal(await page.getByRole('menuitem',{name:'Run history',exact:true}).count(),0)
    await page.keyboard.press('Escape')
  }
  assert.equal(requests.filter(value=>/^\/api\/v1\/workflows\/[^/]+\/runs/.test(value)).length,0)
})

for (const [device,viewport] of Object.entries({desktop:{width:1440,height:900},tablet:{width:834,height:1194},phone:{width:390,height:844}})) for (const theme of ['dark','light']) {
  test('History screenshots · '+device+' '+theme,async t=>{
    const page=await signedIn(t,{viewport,hasTouch:device!=='desktop'})
    await page.addInitScript(theme=>localStorage.setItem('vcp.theme',theme),theme)
    await openFromLibrary(page)
    await page.evaluate(()=>document.fonts.ready)
    await page.addStyleTag({content:'*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}'})
    assert.equal(await page.locator('html').getAttribute('data-theme'),theme)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No root overflow')
    if(device==='phone') {
      const target=await runLink(page,completed.run_id).boundingBox();assert.ok(target.height>=44)
      await page.getByRole('combobox',{name:'Status'}).focus();await page.keyboard.press('Enter')
      await page.getByRole('option',{name:'Failed',exact:true}).waitFor();await page.keyboard.press('Escape')
    }
    await page.locator('h1').click()
    const first=await page.screenshot({fullPage:true,animations:'disabled'})
    const second=await page.screenshot({fullPage:true,animations:'disabled'})
    const comparison=await comparePixels(page,first,second)
    await mkdir('test-results/history',{recursive:true})
    await writeFile('test-results/history/'+device+'-'+theme+'.png',second)
    assert.equal(comparison.changed,0,'Stable repeated screenshot pixels')
    if(device==='phone') {
      await button(page,'Next page').scrollIntoViewIfNeeded()
      await button(page,'Next page').click()
      await runLink(page,failed.run_id).waitFor()
      await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight))
      const box=await button(page,'Previous page').boundingBox()
      assert.ok(box.height>=44)
      assert.ok(await button(page,'Previous page').evaluate(element=>{const box=element.getBoundingClientRect();return element.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))}),'Pagination is reachable above the dock after scrolling')
      await writeFile('test-results/history/'+device+'-'+theme+'-paged.png',await page.screenshot({animations:'disabled'}))
      await button(page,'Previous page').click();await runLink(page,completed.run_id).waitFor()
    }
  })
}
