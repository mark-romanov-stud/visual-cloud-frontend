import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseReferenceManifest, lookupReference } from './reference.mjs'

test('native FVA-00 exporter manifest retains provenance, exact frame IDs and nullable PNG hash',()=>{
  const data={schemaVersion:1,requestedFileKey:'fixture-file',verifiedFileKey:null,page:{id:'2:1',name:'Product design & prototype'},createdAt:'2026-12-28T12:00:00Z',exports:[
    {frameId:'2:3',logicalId:'D01',name:'D01 Login',device:'Desktop',theme:'Dark',filename:'screens/D01.png',pngWidth:1440,pngHeight:900,sha256:null},
    {frameId:'2:4',logicalId:'M01',name:'M01 Login',device:'Phone',theme:'Light',filename:'screens/M01.png',pngWidth:390,pngHeight:844,sha256:'fixture-digest'},
  ]}
  const reference=parseReferenceManifest(Buffer.from(JSON.stringify(data)))
  assert.equal(reference.provenance.verifiedFileKey,null)
  assert.equal(reference.provenance.manifestSha256.length,64)
  assert.equal(lookupReference(reference,'D01','dark').sha256,null)
  assert.equal(lookupReference(reference,'M01','light').nodeId,'2:4')
  assert.equal(lookupReference(reference,'T01','dark'),null)
  assert.throws(()=>parseReferenceManifest(Buffer.from(JSON.stringify({...data,verifiedFileKey:'another-file'}))),/file key mismatch/)
  assert.throws(()=>lookupReference({...reference,frames:[...reference.frames,reference.frames[0]]},'D01','dark'),/Ambiguous duplicate/)
})
