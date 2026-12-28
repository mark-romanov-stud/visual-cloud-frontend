import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {test} from 'node:test'
import {createHistoryMock} from '../../mock/history.mjs'
const workflow=randomUUID(),foreignWorkflow=randomUUID(),version=randomUUID(),node=randomUUID(),owner='alice'
const make=(id,account=owner,wf=workflow,status='SUCCEEDED')=>({owner:account,nodeDetail:()=>({operation:{code:'validate'},decisions:[]}),history:[{workflow:{id:wf,version:{version:1},graph:{nodes:[{id:node}],edges:[]}},run:{id,workflow_version_id:version,priority:'BALANCED',status,accepted_at:'2026-12-28T10:00:00.000Z',started_at:'2026-12-28T10:00:01.000Z',finished_at:'2026-12-28T10:00:02.000Z',error_code:'UNSAFE_PRIVATE_CODE'},nodes:[{node_id:node,status}]}]})
const ids=Array.from({length:51},()=>randomUUID()).sort().reverse()
const runs=new Map(ids.map((id,i)=>[id,make(id,owner,workflow,i===50?'FAILED':'SUCCEEDED')]))
runs.set(randomUUID(),make(randomUUID(),'bob'));runs.set(randomUUID(),make(randomUUID(),owner,foreignWorkflow))
const history=createHistoryMock({runs,hasWorkflow:(id,account)=>account===owner&&[workflow,foreignWorkflow].includes(id),json:(res,status,body)=>Object.assign(res,{status,body}),problem:(res,status,code)=>Object.assign(res,{status,body:{code}}),unavailable:res=>Object.assign(res,{status:404})})
const read=(query,account=owner)=>{const response={};assert.equal(history({method:'GET'},response,new URL('http://127.0.0.1/api/v1/runs?'+query),account),true);return response}
test('real UUID cursor gives exact 50+1 owner-scoped rows and safe failure',()=>{
  const first=read('workflow_id='+workflow);assert.equal(first.status,200);assert.deepEqual(first.body.items.map(x=>x.run_id),ids.slice(0,50));assert.equal(first.body.next_cursor,ids[49])
  const second=read('workflow_id='+workflow+'&cursor='+first.body.next_cursor);assert.equal(second.status,200);assert.deepEqual(second.body.items.map(x=>x.run_id),ids.slice(50));assert.equal(second.body.next_cursor,null)
  assert.equal(second.body.items[0].failure.code,'RUN_FAILED');assert.equal(second.body.items[0].failure.safe_message,'The run failed.')
  assert.equal('result_availability' in second.body.items[0],false)
})
test('reject unsupported query filters and foreign cursor, do not reveal foreign workflows',()=>{
  for(const q of ['status=FAILED','from=2026-12-28','cursor=bad','cursor='+randomUUID(),'workflow_id='+workflow])assert.equal(read('workflow_id='+workflow+'&'+q).status,400)
  assert.equal(read('workflow_id='+foreignWorkflow+'&cursor='+ids[49]).status,400)
  assert.equal(read('workflow_id='+workflow,'bob').status,404)
  assert.equal(read('workflow_id='+randomUUID()).status,404)
})
