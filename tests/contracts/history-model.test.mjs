import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { decodeHistoryPage, historyQueryError, historySearch, historyWireQuery, filterHistoryPage, readHistoryQuery, readHistoryReturn } from '../../src/history/model.ts'
const workflowId=randomUUID(),runId=randomUUID(),nodeId=randomUUID()
const item={run_id:runId,workflow_version_id:randomUUID(),workflow_version:1,priority:'BALANCED',status:'FAILED',accepted_at:'2026-11-24T09:02:00Z',started_at:'2026-11-24T09:02:01Z',finished_at:'2026-11-24T09:02:02Z',steps:[{node_id:nodeId,operation:'validate',status:'FAILED',selected_environment:'WORKER'}],failure:{node_id:nodeId,operation:'validate',category:'INPUT',code:'INPUT_COLUMN_MISSING',safe_message:'Required column is missing'}}
const page={items:[item],next_cursor:null}
const query={status:'FAILED',from:'2026-11-24',to:'2026-11-24',cursor:randomUUID()}
test('published history decoder validates identifiers, diagnostics, dates and cursor',()=>{
  assert.deepEqual(decodeHistoryPage(page),page)
  for(const change of [x=>x.run_id='',x=>x.status='secret',x=>x.workflow_version=0,x=>x.accepted_at='2026-02-30T09:02:00Z',x=>x.finished_at='2025-11-24T00:00:00Z',x=>x.steps[0].operation='secret',x=>x.failure.code='secret',x=>x.failure=null]) {
    const invalid=structuredClone(page);change(invalid.items[0]);assert.throws(()=>decodeHistoryPage(invalid))
  }
  assert.throws(()=>decodeHistoryPage({...page,next_cursor:runId}))
  assert.throws(()=>decodeHistoryPage({...page,items:[item,item]}))
  const items=Array.from({length:50},()=>({...item,run_id:randomUUID()}));const paged={items,next_cursor:items.at(-1).run_id}
  assert.deepEqual(decodeHistoryPage(paged),paged)
})
test('real wire fields only; status and UTC date filters on loaded page',()=>{
  assert.deepEqual(readHistoryQuery(historySearch(query)),query)
  assert.deepEqual(Object.fromEntries(new URLSearchParams(historyWireQuery(workflowId,query.cursor))),{workflow_id:workflowId,cursor:query.cursor})
  assert.deepEqual(filterHistoryPage([item],query),[item])
  assert.deepEqual(filterHistoryPage([item],{...query,status:'SUCCEEDED'}),[])
  for(const change of [{cursor:'bad'},{status:'bad'},{from:'2026-11-25'},{to:'2026-02-30'}])assert.ok(historyQueryError({...query,...change}))
})
test('return context bound to exact owner, session generation, UUIDs, internal route and valid query',()=>{
  const value={ownerId:'owner',sessionGeneration:'current',workflowId,runId,returnTo:'/workflows/'+workflowId+'/history'+historySearch(query),index:3}
  assert.deepEqual(readHistoryReturn(value,'owner',runId,'current'),value)
  assert.equal(readHistoryReturn(value,'other',runId,'current'),null)
  assert.equal(readHistoryReturn(value,'owner',randomUUID(),'current'),null)
  assert.equal(readHistoryReturn(value,'owner',runId,'new-session'),null)
  assert.equal(readHistoryReturn({...value,sessionGeneration:undefined},'owner',runId,'current'),null)
  for(const change of [{returnTo:'https://example.test/workflows/'+workflowId+'/history'},{returnTo:'/workflows/'+randomUUID()+'/history'},{returnTo:'/workflows/'+workflowId+'/history?from=bad'},{index:3.5}])assert.equal(readHistoryReturn({...value,...change},'owner',runId,'current'),null)
})
