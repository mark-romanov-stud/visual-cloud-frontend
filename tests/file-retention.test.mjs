import test from 'node:test'
import assert from 'node:assert/strict'
import { ServerClock } from '../src/api/server-clock.ts'
import { retainNewFile, isExpired, projectRetainedFiles, RETENTION_MS } from '../mock/retention.mjs'

test('file deadline clock is monotonic, discards old request generations and stale replies',()=>{
  let t=100
  const clock=new ServerClock(()=>t)
  const old=clock.begin(), newer=clock.begin()
  assert.equal(clock.observe(newer,'100000'),true)
  t=250
  assert.equal(clock.now(),100150)
  assert.equal(clock.observe(old,'200000'),false)
  const bad=clock.begin()
  assert.equal(clock.observe(bad,'99999'),false)
  assert.equal(clock.now(),100150)
  const sleeping=clock.begin()
  clock.invalidate()
  assert.equal(clock.now(),null)
  assert.equal(clock.observe(sleeping,'120000'),false)
  const first=clock.begin(),missing=clock.begin()
  assert.equal(clock.observe(missing,null),false)
  assert.equal(clock.observe(first,'120000'),false)
  assert.equal(clock.now(),null)
  assert.equal(clock.observe(clock.begin(),'200000'),true)
  t=300
  assert.equal(clock.now(),200050)
})
test('a later server timestamp arriving late cannot roll back the estimate or revive a deadline',()=>{
  let t=100
  const clock=new ServerClock(()=>t)
  assert.equal(clock.observe(clock.begin(),'100000'),true)
  const delayed=clock.begin()
  t=250
  const deadline=100125
  assert.ok(clock.now()>=deadline)
  assert.equal(clock.observe(delayed,'100050'),true)
  assert.equal(clock.now(),100150)
  assert.ok(clock.now()>=deadline)
  // Retain raw timestamps for ordering, rather than mistakenly rejecting
  // every fresh observation below the elapsed projection.
  t=300
  assert.equal(clock.observe(clock.begin(),'100100'),true)
  assert.equal(clock.now(),100200)
  t=325
  assert.equal(clock.observe(clock.begin(),'100300'),true)
  assert.equal(clock.now(),100300)
  t=350
  assert.equal(clock.now(),100325)
  const priorGeneration=clock.begin()
  clock.invalidate()
  assert.equal(clock.now(),null)
  assert.equal(clock.observe(priorGeneration,'100500'),false)
  assert.equal(clock.observe(clock.begin(),'100320'),true)
  assert.equal(clock.now(),100320)
})

test('modern file publication has immutable exclusive 720h deadline; read-time projection preserves run',()=>{
  const created=Date.parse('2026-12-28T00:00:00Z')
  const file={dto:{id:'f',media_kind:'CSV',state:'COMPLETE',created_at:new Date(created).toISOString(),expires_at:null,availability:{can_download:true,reason:null}}}
  retainNewFile(file)
  assert.equal(Date.parse(file.dto.expires_at),created+RETENTION_MS)
  retainNewFile(file)
  assert.equal(Date.parse(file.dto.expires_at),created+RETENTION_MS)
  assert.equal(isExpired(file.dto,created+RETENTION_MS-1),false)
  assert.equal(isExpired(file.dto,created+RETENTION_MS),true)
  const run={revision:12,run:{status:'SUCCEEDED'},measurements:{modeled_cost:'0.00'},results:[{upload:file.dto,source_attempt_id:'a'}]}
  const projected=projectRetainedFiles(run,created+RETENTION_MS)
  assert.equal(projected.results[0].upload.state,'EXPIRED')
  assert.deepEqual(projected.results[0].upload.availability,{can_download:false,reason:'UPLOAD_EXPIRED'})
  assert.equal(projected.run.status,'SUCCEEDED')
  assert.deepEqual(projected.measurements,run.measurements)
  assert.equal(projected.revision,12)
  assert.equal(file.dto.state,'COMPLETE')
})

const parityOrigin=process.env.VCP_MOCK_PARITY_URL
test('modern loopback HTTP exposes retention deadline and clock on upload/recovery/download/errors',{skip:!parityOrigin?'Local mock-parity URL not supplied':false},async()=>{
  const origin=new URL(parityOrigin).origin
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(origin).hostname))
  const login=await fetch(origin+'/api/v1/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email:'demo@example.test',password:'demo-password'})})
  assert.equal(login.status,200)
  const cookie=login.headers.get('set-cookie').split(';')[0]
  const key=crypto.randomUUID()
  const form=new FormData()
  const bytes=new TextEncoder().encode('price\n20\n')
  form.set('file',new Blob([bytes],{type:'text/csv'}),'retention.csv')
  form.set('upload_request_key',key)
  const headers={Cookie:cookie,Origin:origin}
  const upload=await fetch(origin+'/api/v1/uploads',{method:'POST',headers,body:form})
  assert.equal(upload.status,201)
  const file=await upload.json()
  assert.equal(Date.parse(file.expires_at)-Date.parse(file.created_at),RETENTION_MS)
  const sample=Number(upload.headers.get('x-server-time-ms'))
  assert.ok(Number.isSafeInteger(sample) && Math.abs(sample-Date.now())<10000)
  const recovered=await fetch(origin+'/api/v1/uploads/by-request/'+key,{headers})
  assert.equal(recovered.status,200)
  assert.equal((await recovered.json()).expires_at,file.expires_at)
  const download=await fetch(origin+'/api/v1/uploads/'+file.id+'/download',{headers})
  assert.equal(download.status,200)
  assert.deepEqual(new Uint8Array(await download.arrayBuffer()),bytes)
  assert.ok(Number(download.headers.get('x-server-time-ms'))>=sample)
  const missing=await fetch(origin+'/api/v1/uploads/'+crypto.randomUUID(),{headers})
  assert.equal(missing.status,404)
  assert.ok(Number(missing.headers.get('x-server-time-ms'))>=sample)
})

test('file deadline label renders exact UTC including subsecond precision regardless of local timezone',async()=>{
  const {fileDeadlineLabel}=await import('../src/retention/deadline-label.ts')
  assert.equal(fileDeadlineLabel('2026-12-28T07:21:30.625+03:00'),'2026-12-28 04:21:30.625 UTC')
})
