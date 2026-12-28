import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'

const origin=process.env.VCP_HTTP_TEST_URL??'http://127.0.0.1:5187'
if(!['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname))throw Error('Local HTTP fixture origin required')
const fixtures=JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json',import.meta.url),'utf8'))
const scenario=id=>fixtures.scenarios.find(s=>s.id===id).response
const saved=fixtures.save_response
const path='/workflows/'+saved.workflow.id+'/versions/'+saved.version.id+'/launch'
const raw=Buffer.from('\uFEFF [{"item":"B","price":15.00}]\n')
const converted=Buffer.from('item,price\nB,15.00\n')
const dto={...fixtures.upload,original_name:'prices.json.csv',size_bytes:converted.length}
const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}
async function open(t,flag){
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'})
  const uploads=[],lookups=[],forecasts=[],unexpected=[]
  let behavior='accept'
  const late=Promise.withResolvers()
  const firstStarted=Promise.withResolvers()
  const lateFinished=Promise.withResolvers()
  t.after(()=>late.resolve())
  await page.context().route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),p=u.pathname,m=req.method()
    if(!p.startsWith('/api/v1/'))return u.origin===origin?route.continue():route.abort()
    const reply=(json,status=200)=>route.fulfill({json,status,headers:cors})
    const error=(code,status)=>reply({error:{code,message:code,field_errors:[]}},status)
    if(m==='OPTIONS')return route.fulfill({status:204,headers:cors})
    if(p==='/api/v1/auth/session'){
      const session=structuredClone(scenario('session-active'))
      if(flag!==undefined)session.capabilities.json_to_csv=flag
      return reply(session)
    }
    if(p==='/api/v1/workflows/'+saved.workflow.id)return reply({...saved.workflow,latest_version:saved.version,input_kind:'CSV'})
    if(p==='/api/v1/workflow-versions/'+saved.version.id)return reply({...saved.version,graph:saved.graph,operations:fixtures.operations.items})
    if(p==='/api/v1/operations')return reply(fixtures.operations)
    if(p==='/api/v1/uploads'&&m==='POST'){
      const form=await new Request('http://127.0.0.1/upload',{method:'POST',headers:{'Content-Type':req.headers()['content-type']},body:req.postDataBuffer()}).formData()
      const file=form.get('file')
      uploads.push({name:file.name,bytes:Buffer.from(await file.arrayBuffer()),key:form.get('upload_request_key')})
      if(behavior==='invalid')return error('INVALID_JSON',422)
      if(behavior==='too-large')return error('UPLOAD_TOO_LARGE',413)
      if(behavior==='lost'){behavior='accept';return route.abort()}
      if(behavior==='late'){behavior='accept';firstStarted.resolve();await late.promise;return reply({...dto,id:'late-upload',original_name:'old.json.csv'},201).catch(()=>{}).finally(lateFinished.resolve)}
      return reply(dto,201)
    }
    if(p.startsWith('/api/v1/uploads/by-request/')){lookups.push(p.split('/').at(-1));return error('RESOURCE_UNAVAILABLE',404)}
    if(p==='/api/v1/workflow-versions/'+saved.version.id+'/forecasts'&&m==='POST'){
      forecasts.push(req.postDataJSON())
      return reply({...scenario('forecast-limited'),expires_at:new Date(Date.now()+600_000).toISOString()},200)
    }
    if(p==='/api/v1/workflows')return reply({items:[],next_cursor:null})
    unexpected.push(m+' '+p);return error('RESOURCE_UNAVAILABLE',404)
  })
  await page.goto(origin+path)
  await page.getByRole('heading',{name:'Input file'}).waitFor()
  return {page,input:page.getByRole('region',{name:'Input file'}).locator('input[type=file]'),uploads,lookups,forecasts,unexpected,setBehavior:next=>{behavior=next},firstStarted:firstStarted.promise,releaseLate:late.resolve,lateFinished:lateFinished.promise}
}

test('Connected JSON import stays disabled for absent, false, and nonboolean capability',async t=>{
  for(const flag of [undefined,false,'true']){
    const {page,input,uploads}=await open(t,flag)
    await page.getByRole('button',{name:'Choose CSV',exact:true}).waitFor()
    assert.equal(await input.getAttribute('accept'),'.csv,text/csv')
    await input.setInputFiles({name:'prices.json',mimeType:'application/json',buffer:raw})
    await page.getByRole('alert').getByText('Choose a file with the .csv extension.',{exact:true}).waitFor()
    assert.equal(uploads.length,0)
    assert.ok(await page.getByRole('button',{name:'Run workflow'}).isDisabled())
  }
})

test('Connected JSON import sends raw bytes, handles 422/413, and retries original source and key after uncertain response',async t=>{
  const {page,input,uploads,lookups,forecasts,setBehavior}=await open(t,true)
  await page.getByRole('button',{name:'Choose CSV or JSON',exact:true}).waitFor()
  assert.match(await input.getAttribute('accept'),/\.json,application\/json/)
  const load=()=>input.setInputFiles({name:'prices.JSON',mimeType:'application/json',buffer:raw})
  const run=page.getByRole('button',{name:'Run workflow'})
  setBehavior('invalid');await load()
  await page.getByRole('alert').getByText(/nonempty JSON array/).waitFor()
  assert.equal(uploads.length,1);assert.deepEqual(uploads[0].bytes,raw);assert.equal(forecasts.length,0);assert.ok(await run.isDisabled())
  setBehavior('too-large');await load()
  await page.getByRole('alert').getByText('The JSON file or the converted CSV exceeds the upload limit. Choose a smaller file.',{exact:true}).waitFor()
  assert.equal(uploads.length,2);assert.equal(forecasts.length,0);assert.ok(await run.isDisabled())
  setBehavior('lost');await load()
  const retry=page.getByRole('button',{name:'Retry upload',exact:true});await retry.waitFor()
  assert.deepEqual(lookups,[uploads[2].key]);assert.equal(forecasts.length,0)
  await retry.click()
  await page.getByText('prices.json.csv',{exact:true}).waitFor()
  await page.getByText(/The server converted your JSON to CSV/).waitFor()
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  assert.equal(uploads.length,4)
  assert.deepEqual(uploads[2],uploads[3]);assert.equal(uploads[3].name,'prices.JSON');assert.deepEqual(uploads[3].bytes,raw)
  assert.deepEqual(forecasts,[{input_upload_id:dto.id}])
  await page.getByText('CSV · '+converted.length+' bytes',{exact:false}).waitFor()
  assert.ok(await run.isEnabled())
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
})

test('Replacing JSON while its upload is in flight rejects late receipts and never labels a CSV as converted JSON',{timeout:25_000},async t=>{
  const {page,input,uploads,forecasts,setBehavior,firstStarted,releaseLate,lateFinished}=await open(t,true)
  setBehavior('late')
  await input.setInputFiles({name:'old.json',mimeType:'application/json',buffer:raw})
  await firstStarted
  assert.ok(await page.getByRole('button',{name:'Run workflow'}).isDisabled())
  await input.setInputFiles({name:'prices.json.csv',mimeType:'text/csv',buffer:converted})
  await page.getByText('prices.json.csv',{exact:true}).waitFor()
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  releaseLate()
  await lateFinished
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)))
  assert.equal(uploads.length,2)
  assert.deepEqual(forecasts,[{input_upload_id:dto.id}])
  assert.equal(await page.getByText(/The server converted your JSON/).count(),0)
  assert.equal(await page.getByText('old.json.csv',{exact:true}).count(),0)
  assert.ok(await page.getByRole('button',{name:'Run workflow'}).isEnabled())
})
