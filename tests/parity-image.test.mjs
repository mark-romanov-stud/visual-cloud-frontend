import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { inspectImageBytes, imageMockAvailable, readImage, executeImageOperation, imageFileRecord } from '../mock/parity-image.mjs'
import { createRun } from '../mock/runs.mjs'

const image = name => readFile(new URL('../fixtures/image/'+name,import.meta.url))
const fixtures=JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json',import.meta.url),'utf8'))
const decisionFixture=fixtures.scenarios.find(s=>s.id==='node-selection-fallback').response
const crc32=bytes=>{
  let crc=0xffffffff
  for(const byte of bytes){
    crc^=byte
    for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
  }
  return (crc^0xffffffff)>>>0
}
function chunk(type,data) {
  const b=Buffer.alloc(data.length+12)
  b.writeUInt32BE(data.length);b.write(type,4);data.copy(b,8)
  b.writeUInt32BE(crc32(b.subarray(4,b.length-4)),b.length-4)
  return b
}
test('local IMAGE preflight rejects malformed, wrong type, animated and oversized before decoding',async()=>{
  const png=await image('landscape.png'), jpeg=await image('portrait.jpg')
  assert.deepEqual(inspectImageBytes(png,'x.png'),{image_format:'PNG',width:1600,height:1200,decoded_pixels:1920000})
  assert.deepEqual(inspectImageBytes(jpeg,'x.jpeg'),{image_format:'JPEG',width:600,height:1200,decoded_pixels:720000})
  assert.throws(()=>inspectImageBytes(Buffer.from('not an image'),'x.png'),{code:'IMAGE_INVALID'})
  assert.throws(()=>inspectImageBytes(png,'x.jpg'),{code:'IMAGE_INVALID'})
  assert.throws(()=>inspectImageBytes(png,'x.gif'),{code:'UNSUPPORTED_FILE_TYPE'})
  assert.throws(()=>inspectImageBytes(Buffer.alloc(10*1024*1024+1),'x.png'),{code:'UPLOAD_TOO_LARGE'})
  const damaged=Buffer.from(png);damaged[32]^=1
  assert.throws(()=>inspectImageBytes(damaged,'x.png'),{code:'IMAGE_INVALID'})
  const animated=Buffer.concat([png.subarray(0,33),chunk('acTL',Buffer.from([0,0,0,2,0,0,0,0])),png.subarray(33)])
  assert.throws(()=>inspectImageBytes(animated,'x.png'),{code:'IMAGE_ANIMATION_UNSUPPORTED'})
  const header=Buffer.from(png.subarray(16,29));header.writeUInt32BE(5000,0);header.writeUInt32BE(5000,4)
  const large=Buffer.concat([png.subarray(0,8),chunk('IHDR',header),png.subarray(33)])
  assert.throws(()=>inspectImageBytes(large,'x.png'),{code:'IMAGE_PIXEL_LIMIT_EXCEEDED'})
})
test('local IMAGE decoder produces real PNG and JPEG, preserving aspect ratio and refusing enlargement',{skip:!imageMockAvailable()?'No local Chromium executable; IMAGE capability unavailable':false,timeout:45_000},async()=>{
  for(const [name,w,h] of [['landscape.png',800,600],['portrait.jpg',300,600]]){
    const bytes=await image(name)
    const source=await readImage(bytes,name)
    assert.equal(source.decoded_pixels,source.width*source.height)
    const resized=await executeImageOperation(bytes,'resize',{max_width:800,max_height:600})
    assert.deepEqual([resized.image_format,resized.width,resized.height],['PNG',w,h])
    assert.deepEqual(await readImage(resized.bytes,'step.png'),{image_format:'PNG',width:w,height:h,decoded_pixels:w*h})
    const output=await executeImageOperation(resized.bytes,'export',{format:'JPEG',quality:85})
    assert.deepEqual(await readImage(output.bytes,'result.jpg'),{image_format:'JPEG',width:w,height:h,decoded_pixels:w*h})
    assert.notDeepEqual(output.bytes,bytes)
  }
  const bytes=await image('landscape.png')
  const unscaled=await executeImageOperation(bytes,'resize',{max_width:2000,max_height:2000})
  assert.deepEqual([unscaled.width,unscaled.height],[1600,1200])
  await assert.rejects(executeImageOperation(bytes,'export',{format:'PNG',quality:85}),{code:'IMAGE_INVALID'})
})
test('local IMAGE run snapshots publish actual matching attempt/intermediate/result provenance',{skip:!imageMockAvailable()?'No local Chromium executable; IMAGE capability unavailable':false,timeout:30_000},async()=>{
  const owner='local-image-verification'
  const input=await imageFileRecord(owner,await image('portrait.jpg'),'portrait.jpg')
  const ops=[{id:randomUUID(),code:'resize',version:1},{id:randomUUID(),code:'export',version:1}]
  const a=randomUUID(),b=randomUUID()
  const version={workflow:{id:randomUUID(),name:'Local image'},version:{id:randomUUID(),version:1},graph:{
    nodes:[{id:a,title:'Resize',operation_version_id:ops[0].id,parameters:{max_width:800,max_height:600}},
      {id:b,title:'Export',operation_version_id:ops[1].id,parameters:{format:'JPEG',quality:80}}],
    edges:[{source_node_id:a,target_node_id:b}]}}
  const files=new Map()
  const run=createRun({owner,version,input,forecast:{policy_version_id:randomUUID()},priority:'BALANCED',
    operations:ops,decisionFixture,storeFile:file=>files.set(file.dto.id,file)})
  const final=await new Promise(resolve=>run.listeners.add(snapshot=>{if(['FAILED','SUCCEEDED'].includes(snapshot.run.status))resolve(snapshot)}))
  assert.equal(final.run.status,'SUCCEEDED')
  assert.equal(final.measurements,null)
  assert.deepEqual(final.nodes.map(n=>n.status),['SUCCEEDED','SUCCEEDED'])
  for(const [artifact,step,format] of [[final.intermediate_files[0],a,'PNG'],[final.results[0],b,'JPEG']]){
    const attempt=run.nodeDetail(step).attempts[0]
    assert.equal(artifact.source_attempt_id,attempt.id)
    assert.equal(attempt.output.id,artifact.upload.id)
    const record=files.get(artifact.upload.id)
    assert.equal(record.owner,owner)
    assert.equal(record.bytes.length,artifact.upload.size_bytes)
    assert.deepEqual(inspectImageBytes(record.bytes,record.dto.original_name),{image_format:format,width:300,height:600,decoded_pixels:180000})
  }
  assert.deepEqual(run.history.map(r=>r.revision),run.history.map((_,i)=>i+1))
})
