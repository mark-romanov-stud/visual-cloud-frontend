import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
const origin=process.env.VCP_HTTP_TEST_URL
if(origin&&!['127.0.0.1','localhost','[::1]'].includes(new URL(origin).hostname))throw Error('Loopback only')
const fixtures=JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json',import.meta.url)))
const session=fixtures.scenarios.find(x=>x.id==='session-active').response
const workflow={...fixtures.save_response.workflow,is_pinned:false,latest_version:fixtures.save_response.version}
const node=randomUUID()
const item=(status='SUCCEEDED',version=1)=>({run_id:randomUUID(),workflow_version_id:randomUUID(),workflow_version:version,priority:'BALANCED',status,accepted_at:'2026-12-28T15:00:00.010Z',started_at:'2026-12-28T15:00:00.100Z',finished_at:'2026-12-28T15:00:00.300Z',steps:[{node_id:node,operation:'validate',status,selected_environment:status==='CANCELLED'?null:'WORKER'}],failure:status==='FAILED'?{node_id:node,operation:'validate',category:'INPUT',code:'INPUT_COLUMN_MISSING',safe_message:'Required column is missing'}:null})
const items=[item('SUCCEEDED',2),item('FAILED'),item('CANCELLED'),...Array.from({length:47},()=>item())]
const cursor=items.at(-1).run_id, last=item('SUCCEEDED',3)
const link=(page,row)=>page.getByRole('link',{name:'Open run '+row.run_id,exact:true})
const button=(page,name)=>page.getByRole('button',{name,exact:true})
test('M12 corrected Auth: strict history capability, real query, 50+1, 503 retained pages, safe 400/404', {skip:!origin},async t=>{
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE});t.after(()=>browser.close())
  const page=await browser.newPage();page.setDefaultTimeout(10000)
  let flags={workflow_management:false,history:false},reads=[],responseMode='normal'
  await page.route('**/api/v1/**',r=>{
    const url=new URL(r.request().url()),headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type'}
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers})
    const json=data=>r.fulfill({headers,json:data})
    const problem=(status,code)=>r.fulfill({status,headers,json:{error:{code,message:'Private diagnostic details',field_errors:[]}}})
    if(url.pathname==='/api/v1/auth/session')return json({...session,capabilities:{...session.capabilities,...flags}})
    if(url.pathname==='/api/v1/workflows')return json({items:[workflow],next_cursor:null})
    if(url.pathname==='/api/v1/workflows/'+workflow.id)return json(workflow)
    if(url.pathname==='/api/v1/runs'){
      const query=Object.fromEntries(url.searchParams);reads.push(query);assert.deepEqual(query,query.cursor?{workflow_id:workflow.id,cursor:query.cursor}:{workflow_id:workflow.id})
      if(responseMode==='404')return problem(404,'RESOURCE_UNAVAILABLE')
      if(responseMode==='503')return problem(503,'SERVICE_UNAVAILABLE')
      if(query.cursor&&query.cursor!==cursor)return problem(400,'INVALID_REQUEST')
      return json(query.cursor?{items:[last],next_cursor:null}:{items,next_cursor:cursor})
    }
    return problem(404,'RESOURCE_UNAVAILABLE')
  })
  const path='/workflows/'+workflow.id+'/history'
  await page.goto(origin+path);await page.getByRole('heading',{name:'Resource unavailable',exact:true}).waitFor()
  await page.goto(origin+'/workflows');await button(page,'Actions for '+workflow.name).click();assert.equal(await page.getByRole('menuitem',{name:'Run history'}).count(),0);assert.equal(reads.length,0)
  flags={workflow_management:true,history:false}
  await page.goto(origin+path);await page.getByRole('heading',{name:'Resource unavailable',exact:true}).waitFor()
  await page.goto(origin+'/workflows');await button(page,'Actions for '+workflow.name).click();assert.equal(await page.getByRole('menuitem',{name:'Run history'}).count(),0);assert.equal(reads.length,0)
  flags={workflow_management:true,history:true}
  await page.goto(origin+'/workflows');await button(page,'Actions for '+workflow.name).click();await page.getByRole('menuitem',{name:'Run history',exact:true}).click()
  await link(page,items[0]).waitFor();await page.getByRole('table',{name:'Run history'}).getByText('validate · INPUT · Required column is missing',{exact:true}).waitFor()
  assert.equal(await page.getByRole('table',{name:'Run history'}).getByRole('row').count(),51)
  assert.ok(await page.getByRole('table',{name:'Run history'}).getByText('Cancelled',{exact:true}).isVisible())
  const count=reads.length
  await page.getByRole('combobox',{name:'Status'}).click();await page.getByRole('option',{name:'Failed',exact:true}).click();await button(page,'Apply filters').click();await link(page,items[1]).waitFor();assert.equal(await link(page,items[0]).count(),0);assert.equal(reads.length,count)
  await button(page,'Clear filters').click();await link(page,items[0]).waitFor()
  responseMode='503';await button(page,'Next page').click();await page.getByText('Could not load run history. Showing the last confirmed page.',{exact:true}).waitFor();await link(page,items[0]).waitFor();assert.equal(await button(page,'Next page').count(),0);assert.equal(await page.getByText('Private diagnostic details').count(),0)
  responseMode='normal';await button(page,'Retry').click();await link(page,last).waitFor();assert.equal(await link(page,items[0]).count(),0)
  assert.deepEqual(reads.at(-1),{workflow_id:workflow.id,cursor})
  await button(page,'Previous page').click();await link(page,items[0]).waitFor()
  await page.goto(origin+path+'?cursor='+randomUUID());await page.getByText('Could not load run history.',{exact:true}).waitFor();await button(page,'Back to first page').click();await link(page,items[0]).waitFor()
  responseMode='404';await button(page,'Refresh history').click();await page.getByRole('heading',{name:'Workflow unavailable',exact:true}).waitFor();assert.equal(await link(page,items[0]).count(),0);assert.equal(await page.getByText('Private diagnostic details').count(),0)
  responseMode='normal';flags={workflow_management:false,history:true};await page.goto(origin+path);await link(page,items[0]).waitFor()
})
