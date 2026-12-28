import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after,before,test } from 'node:test'
import { chromium } from 'playwright'
import { mkdir,readFile } from 'node:fs/promises'
const origin=process.env.VCP_MOCK_PARITY_URL
if(origin&&!['127.0.0.1','localhost','[::1]'].includes(new URL(origin).hostname))throw Error('Loopback only')
const fixtures=JSON.parse(await readFile(new URL('../../fixtures/ui-scenarios.json',import.meta.url)))
const workflow=fixtures.save_response.workflow, path='/workflows/'+workflow.id+'/history', wire='/api/v1/runs'
const btn=(page,name)=>page.getByRole('button',{name,exact:true})
const link=(page,id)=>page.getByRole('link',{name:'Open run '+id,exact:true})
let browser
before(async()=>{if(origin)browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})})
after(async()=>browser?.close())
async function visit(t,viewport={width:1440,height:900},theme='dark') {
  const context=await browser.newContext({viewport,hasTouch:viewport.width<1000,timezoneId:'UTC'});t.after(()=>context.close())
  const page=await context.newPage();page.setDefaultTimeout(10000)
  await page.addInitScript(theme=>localStorage.setItem('vcp.theme',theme),theme)
  const login=await page.request.post(origin+'/api/v1/auth/login',{headers:{origin},data:{email:'demo@example.test',password:'demo-password'}});assert.equal(login.status(),200)
  const errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]))
  const rows=async()=>{const r=await page.request.get(origin+wire+'?workflow_id='+workflow.id);assert.equal(r.status(),200);return (await r.json()).items}
  let items=[]
  for(let i=0;i<30;i++){items=await rows();if(items.some(x=>x.status==='SUCCEEDED')&&items.some(x=>x.status==='FAILED'))break;await new Promise(r=>setTimeout(r,200))}
  assert.ok(items.some(x=>x.status==='SUCCEEDED'));assert.ok(items.some(x=>x.status==='FAILED'))
  return {page,items}
}
test('real modern mock history: actual seed runs, local filter, exact run and back', {skip:!origin},async t=>{
  const {page,items}=await visit(t);const good=items.find(x=>x.status==='SUCCEEDED'),bad=items.find(x=>x.status==='FAILED')
  await page.goto(origin+'/workflows');await btn(page,'Actions for '+workflow.name).click();await page.getByRole('menuitem',{name:'Run history',exact:true}).click()
  await link(page,good.run_id).waitFor();await link(page,bad.run_id).waitFor()
  let reads=0;page.on('request',req=>{if(new URL(req.url()).pathname===wire)reads++})
  await page.getByRole('combobox',{name:'Status'}).click();await page.getByRole('option',{name:'Failed',exact:true}).click()
  await btn(page,'Apply filters').click();await link(page,bad.run_id).waitFor();assert.equal(await link(page,good.run_id).count(),0);assert.equal(reads,0)
  const before=page.url();await link(page,bad.run_id).click();await page.waitForURL(origin+'/runs/'+bad.run_id)
  await btn(page,'Back to run history').click();await link(page,bad.run_id).waitFor();assert.equal(page.url(),before)
  await btn(page,'Clear filters').click();await link(page,good.run_id).waitFor()
  await page.goto(origin+path+'?cursor=bad');await page.getByText('Invalid history cursor.',{exact:true}).waitFor();await btn(page,'Back to first page').click();await link(page,good.run_id).waitFor()
})
test('actual archive Duplicate creates independent v1 and leaves source unchanged', {skip:!origin},async t=>{
  const {page}=await visit(t,{width:390,height:844})
  const read=async p=>{const r=await page.request.get(origin+'/api/v1'+p);assert.equal(r.status(),200);return r.json()}
  const source=(await read('/workflows?archived_only=true')).items.find(x=>x.name==='Archived workflow');assert.ok(source)
  const before=await read('/workflows/'+source.id)
  await page.goto(origin+'/workflows');await page.getByRole('navigation',{name:'Workflow library sections'}).getByRole('button',{name:'Archived',exact:true}).click()
  await btn(page,'Actions for '+source.name).click();await page.getByRole('menuitem',{name:'Duplicate',exact:true}).click()
  const name='Archived copy '+randomUUID().slice(0,8);await page.getByLabel('Workflow name').fill(name)
  const resultPromise=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/workflows'&&r.request().method()==='POST')
  await btn(page,'Create copy').click();const response=await resultPromise;assert.equal(response.status(),201)
  const copied=await response.json();assert.equal(copied.workflow.name,name);assert.equal(copied.workflow.archived_at,null);assert.equal(copied.version.version,1);assert.notEqual(copied.workflow.id,source.id)
  assert.deepEqual(await read('/workflows/'+source.id),before)
  assert.deepEqual(await read('/runs?workflow_id='+copied.workflow.id),{items:[],next_cursor:null})
  const replay=await page.request.post(origin+'/api/v1/workflows',{headers:{origin},data:response.request().postDataJSON()});assert.equal(replay.status(),201);assert.deepEqual(await replay.json(),copied)
})
for(const [device,viewport] of Object.entries({desktop:{width:1440,height:900},tablet:{width:834,height:1194},phone:{width:390,height:844}}))for(const theme of ['dark','light'])test('history actual screenshots '+device+' '+theme,{skip:!origin},async t=>{
  const {page,items}=await visit(t,viewport,theme);await page.goto(origin+path);await link(page,items[0].run_id).waitFor()
  assert.equal(await page.locator('html').getAttribute('data-theme'),theme);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  if(device==='phone')assert.ok((await link(page,items[0].run_id).boundingBox()).height>=44)
  await mkdir('test-results/history',{recursive:true});await page.screenshot({path:'test-results/history/'+device+'-'+theme+'.png',fullPage:true,animations:'disabled'})
})
test('fresh phone Grid default preserves explicit List selection on reload and archive', {skip:!origin},async t=>{
  const {page}=await visit(t,{width:390,height:844});await page.goto(origin+'/workflows');await btn(page,'Grid view').waitFor()
  assert.equal(await btn(page,'Grid view').getAttribute('aria-pressed'),'true');await btn(page,'List view').click();await page.reload();await btn(page,'List view').waitFor();assert.equal(await btn(page,'List view').getAttribute('aria-pressed'),'true')
  await page.getByRole('navigation',{name:'Workflow library sections'}).getByRole('button',{name:'Archived',exact:true}).click()
  assert.equal(await btn(page,'List view').getAttribute('aria-pressed'),'true')
})
