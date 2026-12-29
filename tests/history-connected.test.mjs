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
  await page.reload();await link(page,last).waitFor()
  assert.deepEqual(reads.at(-1),{workflow_id:workflow.id,cursor})
  await button(page,'Previous page').click();await link(page,items[0]).waitFor()
  await page.goto(origin+path+'?cursor='+randomUUID());await page.getByText('Could not load run history.',{exact:true}).waitFor();await button(page,'Back to first page').click();await link(page,items[0]).waitFor()
  responseMode='404';await button(page,'Refresh history').click();await page.getByRole('heading',{name:'Workflow unavailable',exact:true}).waitFor();assert.equal(await link(page,items[0]).count(),0);assert.equal(await page.getByText('Private diagnostic details').count(),0)
  responseMode='normal';flags={workflow_management:false,history:true};await page.goto(origin+path);await link(page,items[0]).waitFor()
})

test('M12-05: account switch discards foreign history cursor and pending responses', {skip:!origin}, async t=>{
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE});t.after(()=>browser.close())
  const page=await browser.newPage();page.setDefaultTimeout(10000)
  const owners=[session.user,{...session.user,id:randomUUID(),email:'other@example.invalid',username:'other'}]
  const secondOwnerRow=item(), secondItems=[secondOwnerRow,...Array.from({length:49},()=>item())]
  const secondCursor=secondItems.at(-1).run_id, secondLast=item()
  const nextWorkflow={...workflow,id:randomUUID(),name:"Other workflow"}, nextWorkflowRow=item(), requests=[], workflowReads=[]
  let owner=0, guest=false, delayFirstOwner=true, releaseOld, oldStarted, oldSettled
  const delayed=new Promise(resolve=>{releaseOld=resolve})
  const started=new Promise(resolve=>{oldStarted=resolve})
  const settled=new Promise(resolve=>{oldSettled=resolve})
  t.after(releaseOld)
  await page.route('**/api/v1/**',async r=>{
    const url=new URL(r.request().url()),headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type'}
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers})
    const json=data=>r.fulfill({headers,json:data})
    const sessionResponse=()=>json({...session,user:owners[owner],capabilities:{...session.capabilities,workflow_management:true,history:true}})
    if(url.pathname==='/api/v1/auth/session')return guest ? r.fulfill({status:401,headers,json:{error:{code:'AUTH_REQUIRED',message:'Sign in',field_errors:[]}}}) : sessionResponse()
    if(url.pathname==='/api/v1/auth/login'){guest=false;owner=0;return sessionResponse()}
    if(url.pathname==='/api/v1/workflows')return json({items:[workflow,nextWorkflow],next_cursor:null})
    if(url.pathname==='/api/v1/workflows/'+nextWorkflow.id)return json(nextWorkflow)
    if(url.pathname==='/api/v1/workflows/'+workflow.id)return json(workflow)
    if(url.pathname==='/api/v1/runs'){
      const requestedOwner=owner, requestedCursor=url.searchParams.get('cursor')
      requests.push({owner:requestedOwner,cursor:requestedCursor})
      workflowReads.push({workflowId:url.searchParams.get('workflow_id'),cursor:requestedCursor})
      if(url.searchParams.get('workflow_id')===nextWorkflow.id)return json({items:[nextWorkflowRow],next_cursor:null})
      if(requestedOwner===0&&requestedCursor&&delayFirstOwner){
        oldStarted()
        await delayed
        try { await json({items:[last],next_cursor:null}) } catch { /* superseded browser request aborted */ } finally { oldSettled() }
        return
      }
      return json(requestedOwner===0?(requestedCursor?{items:[last],next_cursor:null}:{items,next_cursor:cursor}):(requestedCursor?{items:[secondLast],next_cursor:null}:{items:secondItems,next_cursor:secondCursor}))
    }
    return r.fulfill({status:404,headers,json:{error:{code:'RESOURCE_UNAVAILABLE',message:'Not available',field_errors:[]}}})
  })
  const path='/workflows/'+workflow.id+'/history'
  await page.goto(origin+path);await link(page,items[0]).waitFor()
  await page.getByRole('combobox',{name:'Status'}).click();await page.getByRole('option',{name:'Succeeded',exact:true}).click();await button(page,'Apply filters').click()
  await button(page,'Next page').click();await started
  assert.ok(new URL(page.url()).searchParams.has('cursor'))
  owner=1
  await page.evaluate(()=>{const channel=new BroadcastChannel('vcp:session-changed');channel.postMessage('login');channel.close()})
  await link(page,secondOwnerRow).waitFor()
  delayFirstOwner=false;releaseOld();await settled
  assert.deepEqual(requests.filter(x=>x.owner===1),[{owner:1,cursor:null}])
  assert.equal(new URL(page.url()).searchParams.has('cursor'),false)
  assert.equal(new URL(page.url()).searchParams.get('status'),'SUCCEEDED')
  const paging=await page.evaluate(()=>history.state.historyPaging)
  assert.equal(paging.ownerId,owners[1].id)
  assert.deepEqual(paging.trail,[])
  assert.equal(await button(page,'Previous page').count(),0)
  assert.equal(await link(page,last).count(),0)
  assert.equal(await link(page,items[0]).count(),0)
  await page.reload();await link(page,secondOwnerRow).waitFor()
  assert.deepEqual(requests.filter(x=>x.owner===1),[{owner:1,cursor:null},{owner:1,cursor:null}])
  // A logout notification leaves the route open behind the sign-in form.
  await button(page,'Next page').click();await link(page,secondLast).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('cursor'),secondCursor)
  guest=true
  await page.evaluate(()=>{const channel=new BroadcastChannel('vcp:session-changed');channel.postMessage('logout');channel.close()})
  await page.getByRole('heading',{name:'Welcome back'}).waitFor()
  await page.getByLabel('Email',{exact:true}).fill('first@example.test')
  await page.getByLabel('Password',{exact:true}).fill('test-password')
  await button(page,'Sign in').click();await link(page,items[0]).waitFor()
  assert.deepEqual(requests.at(-1),{owner:0,cursor:null})
  assert.equal(new URL(page.url()).searchParams.has('cursor'),false)
  assert.equal(await link(page,secondLast).count(),0)
  // Returning to the library before opening a different workflow starts fresh.
  await button(page,'Next page').click();await link(page,last).waitFor()
  await button(page,'Workflows').click();await button(page,'Actions for '+nextWorkflow.name).click()
  await page.getByRole('menuitem',{name:'Run history',exact:true}).click();await link(page,nextWorkflowRow).waitFor()
  assert.deepEqual(workflowReads.at(-1),{workflowId:nextWorkflow.id,cursor:null})
  assert.equal(new URL(page.url()).searchParams.has('cursor'),false)
  assert.equal(await link(page,last).count(),0)
})

test('M12-05: confirmed session boundary clears current and older paging; Back/Forward, reload and revalidate remain scoped', {skip:!origin,timeout:90000}, async t=>{
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE});t.after(()=>browser.close())
  const context=await browser.newContext(), page=await context.newPage()
  page.setDefaultTimeout(10000)
  let guest=false
  const requests=[]
  await page.route('**/api/v1/**',r=>{
    const url=new URL(r.request().url()),headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type'}
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers})
    const json=data=>r.fulfill({headers,json:data})
    const sessionResponse=()=>json({...session,capabilities:{...session.capabilities,workflow_management:true,history:true}})
    if(url.pathname==='/api/v1/auth/session')return guest?r.fulfill({status:401,headers,json:{error:{code:'AUTH_REQUIRED',message:'Sign in',field_errors:[]}}}):sessionResponse()
    if(url.pathname==='/api/v1/auth/login'){guest=false;return sessionResponse()}
    if(url.pathname==='/api/v1/workflows')return json({items:[workflow],next_cursor:null})
    if(url.pathname==='/api/v1/workflows/'+workflow.id)return json(workflow)
    if(url.pathname==='/api/v1/runs'){
      requests.push({guest,cursor:url.searchParams.get('cursor')})
      return json(url.searchParams.has('cursor')?{items:[last],next_cursor:null}:{items,next_cursor:cursor})
    }
    return r.fulfill({status:404,headers,json:{error:{code:'RESOURCE_UNAVAILABLE',message:'Not available',field_errors:[]}}})
  })
  const other=await context.newPage()
  await other.route('**/sender',route=>route.fulfill({contentType:'text/html',body:'<p>Session test</p>'}))
  await other.goto(origin+'/sender')
  const path='/workflows/'+workflow.id+'/history?status=SUCCEEDED'
  await page.goto(origin+path);await link(page,items[0]).waitFor()
  for(const signal of ['logout','revalidate']){
    await button(page,'Next page').click();await link(page,last).waitFor()
    await page.reload();await link(page,last).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('cursor'),cursor)
    const navIndex=await page.evaluate(()=>history.state.vcpNavigationIndex)
    const before=requests.length
    guest=true
    const observed=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/auth/session'&&r.status()===401)
    await other.evaluate(change=>{const channel=new BroadcastChannel('vcp:session-changed');channel.postMessage(change);channel.close()},signal)
    await observed
    await page.getByRole('heading',{name:'Welcome back'}).waitFor()
    assert.equal(new URL(page.url()).searchParams.has('cursor'),false)
    assert.equal(new URL(page.url()).searchParams.get('status'),'SUCCEEDED')
    assert.deepEqual(await page.evaluate(()=>({index:history.state.vcpNavigationIndex,hasPaging:Object.hasOwn(history.state,'historyPaging')})),{index:navIndex,hasPaging:false})
    assert.equal(await link(page,last).count(),0)
    assert.equal(requests.length,before)
    await page.getByLabel('Email',{exact:true}).fill('first@example.test')
    await page.getByLabel('Password',{exact:true}).fill('test-password')
    await button(page,'Sign in').click();await link(page,items[0]).waitFor()
    assert.deepEqual(requests.slice(before),[{guest:false,cursor:null}])
    assert.equal(await button(page,'Previous page').count(),0)
    assert.equal(await link(page,last).count(),0)
  }
  // Older history entries also belong to the session that created them.
  // Leave the second page before sign-out, then return using the browser.
  for(const signal of ['logout','revalidate']){
    await button(page,'Next page').click();await link(page,last).waitFor()
    const oldGeneration=await page.evaluate(()=>history.state.historyPaging.sessionGeneration)
    assert.ok(oldGeneration)
    await button(page,'Workflows').click()
    await page.getByRole('heading',{name:'My workflows'}).waitFor()
    const before=requests.length
    guest=true
    const observed=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/auth/session'&&r.status()===401)
    await other.evaluate(change=>{const channel=new BroadcastChannel('vcp:session-changed');channel.postMessage(change);channel.close()},signal)
    await observed
    await page.getByRole('heading',{name:'Welcome back'}).waitFor()
    await page.getByLabel('Email',{exact:true}).fill('first@example.test')
    await page.getByLabel('Password',{exact:true}).fill('test-password')
    await button(page,'Sign in').click()
    await page.getByRole('heading',{name:'My workflows'}).waitFor()
    await page.goBack();await link(page,items[0]).waitFor()
    assert.deepEqual(requests.slice(before),[{guest:false,cursor:null}])
    assert.equal(new URL(page.url()).searchParams.has('cursor'),false)
    assert.equal(new URL(page.url()).searchParams.get('status'),'SUCCEEDED')
    assert.notEqual(await page.evaluate(()=>history.state.historyPaging.sessionGeneration),oldGeneration)
    assert.deepEqual(await page.evaluate(()=>history.state.historyPaging.trail),[])
    await page.goForward();await page.getByRole('heading',{name:'My workflows'}).waitFor()
    await page.goBack();await link(page,items[0]).waitFor()
    assert.equal(requests.at(-1).cursor,null)
    // An ordinary revalidation of the new active session keeps its place.
    await button(page,'Next page').click();await link(page,last).waitFor()
    const currentGeneration=await page.evaluate(()=>history.state.historyPaging.sessionGeneration)
    const revalidated=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/auth/session'&&r.status()===200)
    await other.evaluate(()=>{const channel=new BroadcastChannel('vcp:session-changed');channel.postMessage('revalidate');channel.close()})
    await revalidated;await link(page,last).waitFor()
    assert.equal(await page.evaluate(()=>history.state.historyPaging.sessionGeneration),currentGeneration)
    assert.equal(requests.at(-1).cursor,cursor)
    await button(page,'Previous page').click();await link(page,items[0]).waitFor()
  }
})
