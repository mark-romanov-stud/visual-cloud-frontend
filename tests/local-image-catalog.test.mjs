import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { imageOperations } from '../mock/parity-image-catalog.mjs'
import { validateGraph } from '../mock/workflows.mjs'

const csv=JSON.parse(readFileSync(new URL('../fixtures/ui-scenarios.json',import.meta.url),'utf8')).operations.items
const [resize,exportImage]=imageOperations
const node=(operation,client_id,parameters)=>({operation_version_id:operation.id,client_id,title:operation.title,position_x:100,position_y:100,parameters})
const graph=(a,b)=>({nodes:[a,b],edges:[{source_client_id:a.client_id,target_client_id:b.client_id}]})
const operations=[...csv,...imageOperations]

test('Local IMAGE catalogue exactly validates backend resize/export parameter variants and rejects mixed chains',()=>{
  const r=node(resize,'r',{max_width:800,max_height:600})
  assert.deepEqual(validateGraph(graph(r,node(exportImage,'e',{format:'PNG'})),operations),[])
  assert.deepEqual(validateGraph(graph(r,node(exportImage,'e',{format:'JPEG',quality:85})),operations),[])
  for(const invalid of [{format:'JPEG'},{format:'PNG',quality:85},{format:'JPEG',quality:101},{format:'GIF'}])
    assert.ok(validateGraph(graph(r,node(exportImage,'e',invalid)),operations).some(issue=>issue.code==='PARAMETERS_INVALID'))
  for(const invalid of [{max_width:0,max_height:600},{max_width:1.2,max_height:600},{max_height:600},{max_width:20_000_001,max_height:600}])
    assert.ok(validateGraph(graph(node(resize,'r',invalid),node(exportImage,'e',{format:'PNG'})),operations).some(issue=>issue.code==='PARAMETERS_INVALID'))
  const validate=csv.find(operation=>operation.code==='validate')
  assert.ok(validateGraph(graph(node(validate,'v',{required_columns:['price']}),r),operations).some(issue=>issue.code==='GRAPH_INVALID'))
  assert.ok(validateGraph(graph(r,node(exportImage,'e',{format:'PNG'})),csv).length>0,'Legacy mock does not expose IMAGE operations')
})
