import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { isAbsolute } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { credentials, createEvidence, sha } from './extended/evidence.mjs'
import { acceptRun, deniedStatus, endpoint, fileBytes, json, login, openLaunch, ownerGet, recoverSave, safeId, terminal, uploadAndForecast } from './extended/browser.mjs'
import { installWireObservation, interruptFirstStream, readReplay } from './extended/sse.mjs'

const fixture = name => fileURLToPath(new URL('../../fixtures/' + name, import.meta.url))
const enabled = process.env.VCP_FE2_R2 === '1'

async function publish(page, kind, evidence) {
  const label = kind.toLowerCase() + 'Save'
  const recovered = await recoverSave(page, label, evidence)
  if (recovered) return recovered
  const name = 'FE2 R2 ' + kind + ' acceptance ' + randomUUID().slice(0, 8)
  await page.getByRole('link',{name:'My workflows',exact:true}).click()
  await page.getByRole('button',{name:'New workflow',exact:true}).click()
  const draft = page.getByRole('dialog',{name:'New workflow'})
  await draft.getByLabel('Workflow name').fill(name)
  await draft.getByLabel('Input format').selectOption(kind)
  await draft.getByRole('button',{name:'Continue'}).click()
  await page.getByLabel('Workflow name').waitFor()
  const titles = kind === 'CSV' ? ['Validate','Filter','Transform','Export'] : ['Resize','Export image']
  for(let i=0;i<titles.length;i++){
    await page.getByRole('button',{name:i===0?'Add first node':'Add node',exact:true}).press('Enter')
    await page.getByRole('menuitem',{name:'Add '+titles[i]+' block',exact:true}).click()
    const settings=page.getByRole('dialog',{name:'Block settings',exact:true})
    await settings.waitFor()
    if(kind==='IMAGE'&&i===1){
      await settings.getByRole('combobox',{name:'Output format',exact:true}).click()
      await page.getByRole('option',{name:'PNG',exact:true}).click()
      assert.equal(await settings.getByLabel('Quality',{exact:true}).count(),0)
      await settings.getByRole('combobox',{name:'Output format',exact:true}).click()
      await page.getByRole('option',{name:'JPEG',exact:true}).click()
      assert.equal(await settings.getByLabel('Quality',{exact:true}).inputValue(),'85')
    }
    await settings.getByRole('button',{name:'Done',exact:true}).click()
    await settings.waitFor({state:'hidden'})
  }
  await evidence.screenshot(page,kind.toLowerCase()+'-editor')
  const capture=request=>{
    if(request.url()===endpoint('/workflows')&&request.method()==='POST'){
      const payload=request.postDataJSON()
      evidence.update(label,{requestKey:payload.request_key})
    }
  }
  page.on('request',capture)
  try {
    const pending=page.waitForResponse(r=>r.url()===endpoint('/workflows')&&r.request().method()==='POST')
    await page.getByRole('button',{name:'Create',exact:true}).click()
    const response=await pending
    assert.equal(response.status(),201)
    const result=await response.json()
    assert.ok(safeId(result.version.id))
    evidence.update(label,{versionId:result.version.id})
    await page.getByRole('heading',{name:'My workflows'}).waitFor()
    await page.getByRole('button',{name:'Open '+name,exact:true}).waitFor()
    evidence.record(kind+' editor publish','passed',{versionId:result.version.id,nodes:response.request().postDataJSON().graph.nodes.length})
    return ownerGet(page,'/workflow-versions/'+result.version.id)
  }finally{page.off('request',capture)}
}

function validateVersion(version,kind){
  const nodes=version.graph.nodes
  assert.equal(nodes.length,kind==='CSV'?4:2)
  assert.equal(version.graph.edges.length,nodes.length-1)
  const incoming=new Set(version.graph.edges.map(edge=>edge.target_node_id))
  const next=new Map(version.graph.edges.map(edge=>[edge.source_node_id,edge.target_node_id]))
  const ids=new Map(nodes.map(node=>[node.id,node]))
  const order=[]
  let current=nodes.find(node=>!incoming.has(node.id))
  while(current&&order.length<=nodes.length){order.push(current);current=ids.get(next.get(current.id))}
  const ops=order.map(node=>version.operations.find(op=>op.id===node.operation_version_id))
  assert.ok(ops.every(op=>op?.input_kind===kind))
  assert.deepEqual(ops.map(op=>op.code),kind==='CSV'?['validate','filter','transform','export']:['resize','export'])
  assert.deepEqual(order.map(node=>node.parameters),kind==='CSV'?[
    {required_columns:['price']},{column:'price',operator:'GT',value:10},{source:'price',target:'amount'},{delimiter:','}
  ]:[{max_width:800,max_height:600},{format:'JPEG',quality:85}])
}
function imageDimensions(bytes,format){
  if(format==='PNG'){
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
    assert.equal(bytes.subarray(12,16).toString('ascii'),'IHDR')
    return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)]
  }
  assert.equal(bytes.subarray(0,2).toString('hex'),'ffd8')
  const markers=new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf])
  for(let o=2;o+3<bytes.length;){
    assert.equal(bytes[o++],0xff)
    while(bytes[o]===0xff)o++
    const marker=bytes[o++]
    if(marker===0xda||marker===0xd9)break
    if(marker===0x01||(marker>=0xd0&&marker<=0xd7))continue
    const length=bytes.readUInt16BE(o)
    assert.ok(length>=2&&o+length<=bytes.length)
    if(markers.has(marker)) return [bytes.readUInt16BE(o+5),bytes.readUInt16BE(o+3)]
    o+=length
  }
  throw new Error('JPEG dimension marker unavailable.')
}
async function runCase(page,version,scenario,evidence){
  const previous=evidence.journal[scenario.label]
  const outage=scenario.outage && !previous?.runId && !previous?.requestKey ? await interruptFirstStream(page) : null
  let outageStopped=false
  try{
    if(!previous?.requestKey&&!previous?.runId){
      await openLaunch(page,version)
      assert.equal((await uploadAndForecast(page,fixture(scenario.input))).status,201)
    }
    const accepted=await acceptRun(page,version,scenario.label,evidence)
    console.log('Accepted/recovered '+scenario.label+': '+accepted.id)
    if(scenario.resize){
      await page.setViewportSize({width:390,height:844})
      await page.setViewportSize({width:1440,height:900})
    }
    await terminal(page,scenario.failed?'Failed':'Succeeded')
    const snapshot=await ownerGet(page,'/runs/'+accepted.id)
    assert.equal(snapshot.run.workflow_version_id,version.id)
    assert.equal(snapshot.input.original_name,scenario.input.split('/').at(-1))
    const observed=outage ? await outage.collect(accepted.id) : null
    // Stop intentional interception before making a separate, real replay request.
    await outage?.stop();outageStopped=true
    let wire=await page.evaluate(()=>window.__be09Wire)
    let frames=wire.events.filter(event=>event.path==='/api/v1/runs/'+accepted.id+'/events')
    if(!frames.length){
      const replay=await readReplay(page,accepted.id,0,'terminal')
      assert.equal(replay.outcome,'received')
      frames=replay.events
    }
    assert.ok(frames.length>0)
    for(const frame of frames){assert.equal(frame.id,String(frame.revision));assert.ok(Number.isInteger(frame.revision))}
    await evidence.screenshot(page,scenario.label+'-result')
    const files=[]
    if(scenario.failed){
      assert.equal(snapshot.nodes[0].status,'FAILED')
      assert.ok(snapshot.nodes.slice(1).every(node=>node.status==='SKIPPED'))
      assert.equal(snapshot.results.length,0)
      evidence.record(scenario.label,'passed',{runId:accepted.id,versionId:version.id,states:snapshot.nodes.map(n=>n.status),frames:frames.length})
    }else{
      assert.ok(snapshot.nodes.every(node=>node.status==='SUCCEEDED'))
      assert.equal(snapshot.results.length,1)
      const final=snapshot.results[0].upload
      const result=await fileBytes(page,'Results',final)
      files.push(final.id)
      if(scenario.expected){
        assert.deepEqual(result.bytes,await readFile(fixture(scenario.expected)))
      }else{
        assert.equal(final.image_format,'JPEG')
        assert.deepEqual(imageDimensions(result.bytes,'JPEG'),scenario.dimensions)
        const resized=snapshot.intermediate_files.find(item=>item.upload.image_format==='PNG')
        assert.ok(resized)
        await page.getByRole('button',{name:'Resize · Succeeded',exact:true}).click()
        const attemptName=await page.locator('[data-attempt-id="'+resized.source_attempt_id+'"]').getAttribute('aria-label')
        assert.ok(attemptName)
        const intermediate=await fileBytes(page,attemptName,resized.upload)
        assert.deepEqual(imageDimensions(intermediate.bytes,'PNG'),scenario.dimensions)
        files.push(resized.upload.id)
        await page.getByRole('button',{name:'Back to run'}).click()
      }
      evidence.record(scenario.label,'passed',{runId:accepted.id,versionId:version.id,bytes:result.bytes.length,sha256:sha(result.bytes),dimensions:scenario.dimensions,frames:frames.length,resumed:accepted.resumed})
    }
    if(observed){
      evidence.record('Initial SSE interruption',observed.proved&&!accepted.resumed?'passed':'partial',{
        requests:observed.requests,aborts:observed.aborts,frames:observed.events.length,stale:observed.stale.length,terminalRecovered:true,
        note:'Initial connection abort; not prolonged midstream latency measurement.'
      })
    }
    if(scenario.outage && accepted.resumed) evidence.record('Initial SSE interruption','partial',{runId:accepted.id,terminalRecovered:true,resumed:true,note:'Previously accepted run recovered without duplicate. Old harness intercepted its separate replay request; the prolonged interruption needs joint evidence.'})
    return {id:accepted.id,files,versionId:version.id}
  }finally{if(!outageStopped)await outage?.stop()}
}

test('FE 2.0 R2 connected acceptance: four CSV, two IMAGE, saved graph, SSE and owner isolation',{
  skip:!enabled,timeout:850_000,
},async()=>{
  assert.ok(process.env.VCP_R2_EVIDENCE_DIR&&isAbsolute(process.env.VCP_R2_EVIDENCE_DIR),'Use an absolute evidence directory.')
  const accounts=await credentials()
  const [owner,viewer]=accounts
  const evidence=createEvidence(accounts,process.env.VCP_R2_EVIDENCE_DIR)
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  try{
    evidence.report.browserVersion=browser.version()
    const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
    page.setDefaultTimeout(30_000)
    await installWireObservation(page)
    const capabilities=await login(page,owner)
    assert.ok(capabilities.supported_input_kinds.includes('IMAGE'))
    const unexpected=[]
    page.on('request',request=>{if(request.url().includes('/api/v1/')&&(!request.url().startsWith(endpoint('/'))||request.url().includes('/api/v1/mock/')))unexpected.push(new URL(request.url()).pathname)})
    const csv=await publish(page,'CSV',evidence)
    validateVersion(csv,'CSV')
    const results=[]
    for(const scenario of [
      {label:'csv-valid',input:'input-valid.csv',expected:'expected-output.csv',resize:true},
      {label:'csv-repeat',input:'input-repeat.csv',expected:'expected-repeat.csv'},
      {label:'csv-empty',input:'input-empty-result.csv',expected:'expected-empty-output.csv',outage:true},
      {label:'csv-invalid',input:'input-invalid.csv',failed:true},
    ])results.push(await runCase(page,csv,scenario,evidence))
    await page.getByRole('button',{name:'Workflows',exact:true}).click()
    const image=await publish(page,'IMAGE',evidence)
    validateVersion(image,'IMAGE')
    for(const scenario of [
      {label:'image-landscape',input:'image/landscape.png',dimensions:[800,600]},
      {label:'image-portrait',input:'image/portrait.jpg',dimensions:[300,600]},
    ])results.push(await runCase(page,image,scenario,evidence))
    assert.deepEqual(unexpected,[])
    const other=await browser.newPage()
    await login(other,viewer)
    let denied=0
    for(const run of [results[0],results[4]]){
      for(const path of ['/workflow-versions/'+run.versionId,'/runs/'+run.id,...run.files.map(id=>'/uploads/'+id+'/download')]){
        assert.equal((await deniedStatus(other,path)).status,404)
        denied++
      }
    }
    const guest=await browser.newPage()
    assert.equal((await guest.request.get(endpoint('/runs/'+results[0].id))).status(),401)
    await guest.close()
    await other.close()
    await page.getByRole('button',{name:'Profile'}).click()
    await page.getByRole('menuitem',{name:'Log out'}).click()
    await page.getByRole('heading',{name:'Welcome back'}).waitFor()
    evidence.record('Owner isolation and guest','passed',{denied404:denied,guest401:true})
  }catch(error){
    evidence.record('R2 acceptance','failed',{reason:evidence.redact(error.message)})
    throw new Error(evidence.redact(error.message))
  }finally{evidence.finish();await browser.close()}
})
