import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { appendBlock, loadDraft, MAX_BLOCKS, moveDraftBlock, newDraft, orderedBlocks, removeDraftBlocks, replaceDraftFormat } from '../../src/workflows/editor/draft-model.ts'
import { graphPayload } from '../../src/workflows/graph.ts'

const operations=JSON.parse(await readFile(new URL('../../fixtures/ui-scenarios.json',import.meta.url),'utf8')).operations.items
const op=code=>operations.find(item=>item.code===code)
const ids=draft=>orderedBlocks(draft.nodes,draft.edges)?.map(node=>node.id)
const connections=draft=>draft.edges.map(edge=>[edge.source,edge.target])
function base(){
  return ['validate','filter','transform','export'].reduce((draft,code)=>appendBlock(draft,op(code),code),newDraft('Orders','CSV'))
}
test('FE-2.5a: append follows edges, including unordered canonical nodes',()=>{
  let draft=base()
  assert.deepEqual(ids(draft),['validate','filter','transform','export'])
  assert.deepEqual(connections(draft),[['validate','filter'],['filter','transform'],['transform','export']])
  draft=loadDraft(draft,'Orders','CSV',{nodes:[...draft.nodes].reverse(),edges:[...draft.edges].reverse()},{id:'v1',version:1})
  assert.deepEqual(ids(draft),['validate','filter','transform','export'])
  assert.equal(draft.selected,'validate')
  assert.equal(orderedBlocks(draft.nodes,[...draft.edges,{source:'export',target:'validate'}]),null)
})
test('FE-2.5a: delete first, middle and last reconnects remaining chain; no coordinate overlap after append',()=>{
  for(const [removed,expected] of [
    ['validate',['filter','transform','export']],
    ['filter',['validate','transform','export']],
    ['export',['validate','filter','transform']],
  ]){
    const original=base()
    const draft=removeDraftBlocks(original,new Set([removed]))
    assert.deepEqual(ids(draft),expected)
    assert.deepEqual(connections(draft),expected.slice(1).map((id,index)=>[expected[index],id]))
    const appended=appendBlock(draft,op('validate'),'new')
    assert.equal(new Set(appended.nodes.map(node=>JSON.stringify(node.position))).size,appended.nodes.length)
    assert.ok(original.nodes.length===4)
  }
})
test('FE-2.5a: reorder rewrites edges and swaps visual slots, retains IDs, parameters and selection',()=>{
  const original=base()
  const draft=moveDraftBlock(original,'transform',-1)
  assert.deepEqual(ids(draft),['validate','transform','filter','export'])
  assert.deepEqual(connections(draft),[['validate','transform'],['transform','filter'],['filter','export']])
  assert.equal(draft.selected,'transform')
  for(const node of draft.nodes){
    const before=original.nodes.find(n=>n.id===node.id)
    assert.deepEqual(node.data,before.data)
    const positionSource=node.id==='transform'?'filter':node.id==='filter'?'transform':node.id
    assert.deepEqual(node.position,original.nodes.find(n=>n.id===positionSource).position)
  }
  assert.equal(moveDraftBlock(draft,'validate',-1),draft)
  assert.equal(moveDraftBlock(draft,'export',1),draft)
  const payload=graphPayload(draft.nodes,draft.edges)
  assert.deepEqual(payload.edges.map(edge=>[edge.source_client_id,edge.target_client_id]),connections(draft))
})
test('FE-2.5a: append caps at 30, guards formats and confirmed format reset keeps saved version',()=>{
  let draft=newDraft('Workflow','CSV')
  for(let i=0;i<MAX_BLOCKS;i++)draft=appendBlock(draft,op('validate'),String(i))
  assert.equal(draft.nodes.length,30)
  assert.equal(appendBlock(draft,op('validate'),'31'),draft)
  const image={...op('validate'),code:'resize',input_kind:'IMAGE',output_kind:'IMAGE'}
  const saved={...base(),latest:{id:'version-1',version:1}}
  assert.equal(appendBlock(saved,image,'img'),saved)
  const reset=replaceDraftFormat(saved,'IMAGE')
  assert.equal(reset.kind,'IMAGE')
  assert.equal(reset.nodes.length,0)
  assert.deepEqual(reset.latest,saved.latest)
  assert.equal(appendBlock(reset,image,'img').nodes.length,1)
  assert.equal(saved.nodes.length,4)
})
