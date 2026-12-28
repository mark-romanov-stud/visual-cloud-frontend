import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
const origin=process.env.VCP_HTTP_TEST_URL
if(origin&&!['127.0.0.1','localhost','[::1]'].includes(new URL(origin).hostname))throw Error('Loopback only')
const fixtures=JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json',import.meta.url)))
const session=fixtures.scenarios.find(x=>x.id==='session-active').response
const workflow={...fixtures.save_response.workflow,is_pinned:false,latest_version:fixtures.save_response.version}
test('connected uses explicit history flag; no probe until advertised', {skip:!origin},async t=>{
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE});t.after(()=>browser.close())
  const page=await browser.newPage();let enabled=false,reads=0
  await page.route('**/api/v1/**',r=>{
    const url=new URL(r.request().url()),headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type'}
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers})
    const json=data=>r.fulfill({headers,json:data})
    if(url.pathname==='/api/v1/auth/session')return json({...session,capabilities:{...session.capabilities,workflow_management:true,history:enabled}})
    if(url.pathname==='/api/v1/workflows')return json({items:[workflow],next_cursor:null})
    if(url.pathname==='/api/v1/workflows/'+workflow.id)return json(workflow)
    if(url.pathname==='/api/v1/runs'){reads++;assert.deepEqual(Object.fromEntries(url.searchParams),{workflow_id:workflow.id});return json({items:[],next_cursor:null})}
    return r.fulfill({status:404,headers,json:{error:{code:'RESOURCE_UNAVAILABLE',message:'Unavailable',field_errors:[]}}})
  })
  const path='/workflows/'+workflow.id+'/history'
  await page.goto(origin+path);await page.getByRole('heading',{name:'Resource unavailable',exact:true}).waitFor()
  await page.goto(origin+'/workflows');await page.getByRole('button',{name:'Actions for '+workflow.name}).click();assert.equal(await page.getByRole('menuitem',{name:'Run history'}).count(),0);assert.equal(reads,0)
  enabled=true;await page.goto(origin+path);await page.getByText('No runs yet.',{exact:true}).waitFor();assert.equal(reads,1)
})
