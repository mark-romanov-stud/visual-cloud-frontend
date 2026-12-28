import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, mkdir } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'

const configured=process.env.VCP_MOCK_PARITY_URL
const origin=configured?new URL(configured).origin:null
if(origin&&!['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname))throw Error('Loopback only')
const api=path=>origin+'/api/v1'+path
const source=Buffer.from('[{"item":"A","price":5},{"price":15,"item":"B"},{"item":"C","price":25}]')
const expected=await readFile(new URL('../../fixtures/input-valid.csv',import.meta.url))
const output=await readFile(new URL('../../fixtures/expected-output.csv',import.meta.url))

test('Actual local mock · JSON import stores CSV and binds original retry identity, then runs the existing CSV executor',{skip:!origin,timeout:70_000},async t=>{
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  t.after(()=>browser.close())
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block',acceptDownloads:true})
  const external=[]
  await context.route('**/*',route=>{
    if(new URL(route.request().url()).origin!==origin){external.push(route.request().url());return route.abort()}
    return route.continue()
  })
  const page=await context.newPage()
  const login=await page.request.post(api('/auth/login'),{headers:{origin},data:{email:'demo@example.test',password:'demo-password'}})
  assert.equal(login.status(),200)
  assert.equal((await login.json()).capabilities.json_to_csv,true)
  const upload=(name,buffer,key)=>page.request.post(api('/uploads'),{headers:{origin},multipart:{file:{name,mimeType:'application/json',buffer},upload_request_key:key}})
  const badKey=randomUUID()
  const malformed=await upload('bad.json',Buffer.from('[{"a":1,"\\u0061":2}]'),badKey)
  assert.equal(malformed.status(),422);assert.equal((await malformed.json()).error.code,'INVALID_JSON')
  assert.equal((await page.request.get(api('/uploads/by-request/'+badKey))).status(),404)
  const giant=await upload('big.json',Buffer.alloc(10*1024*1024+1),randomUUID())
  assert.equal(giant.status(),413);assert.equal((await giant.json()).error.code,'UPLOAD_TOO_LARGE')
  const key=randomUUID()
  const first=await upload('prices.JSON',source,key);assert.equal(first.status(),201)
  const dto=await first.json()
  assert.equal(dto.original_name,'prices.json.csv');assert.equal(dto.media_kind,'CSV');assert.equal(dto.size_bytes,expected.length)
  assert.deepEqual(await (await page.request.get(api('/uploads/'+dto.id+'/download'))).body(),expected)
  const retry=await upload('prices.JSON',source,key);assert.equal(retry.status(),201);assert.equal((await retry.json()).id,dto.id)
  for(const [name,bytes] of [['prices.JSON',Buffer.concat([source,Buffer.from(' ')])],['prices.json',source],['other.json',source],['prices.json.csv',expected]]){
    const changed=await upload(name,bytes,key);assert.equal(changed.status(),409);assert.equal((await changed.json()).error.code,'REQUEST_KEY_CONFLICT')
  }
  assert.equal((await (await page.request.get(api('/uploads/by-request/'+key))).json()).id,dto.id)
  await page.goto(origin+'/workflows')
  await page.getByRole('button',{name:'Actions for CSV price processing',exact:true}).click()
  const csvMenu=page.getByRole('menuitem',{name:'Run with new file…',exact:true})
  await csvMenu.getByText(/server converts JSON to CSV/).waitFor()
  const csvPicker=page.waitForEvent('filechooser');await csvMenu.click()
  const csvChoice=await csvPicker
  const csvAccept=await csvChoice.element().getAttribute('accept')
  assert.match(csvAccept,/\.json/);assert.doesNotMatch(csvAccept,/\.png/)
  await csvChoice.setFiles([])
  const session=await (await page.request.get(api('/auth/session'))).json()
  if(session.capabilities.supported_input_kinds.includes('IMAGE')){
    await page.getByRole('button',{name:'Actions for Image resize',exact:true}).click()
    const imageMenu=page.getByRole('menuitem',{name:'Run with new file…',exact:true})
    assert.equal(await imageMenu.getByText(/server converts JSON to CSV/).count(),0)
    const imagePicker=page.waitForEvent('filechooser');await imageMenu.click()
    const imageChoice=await imagePicker
    const imageAccept=await imageChoice.element().getAttribute('accept')
    assert.match(imageAccept,/\.png/);assert.doesNotMatch(imageAccept,/json|\.csv/)
    await imageChoice.setFiles([])
  }
  await page.getByRole('button',{name:'New workflow',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'New workflow',exact:true})
  await dialog.getByText(/You can also upload JSON/).waitFor()
  if(session.capabilities.supported_input_kinds.includes('IMAGE')){
    await dialog.getByRole('combobox',{name:'Input format',exact:true}).click()
    await page.getByRole('option',{name:'IMAGE',exact:true}).click()
    assert.equal(await dialog.getByText(/You can also upload JSON/).count(),0)
  }
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click()
  await page.getByRole('button',{name:'Open CSV price processing',exact:true}).click()
  const chooser=page.getByRole('button',{name:'Choose CSV or JSON',exact:true});await chooser.waitFor()
  const input=page.getByRole('region',{name:'Input file'}).locator('input[type=file]')
  assert.match(await input.getAttribute('accept'),/\.json/)
  const shots=process.env.VCP_JSON_IMPORT_SCREEN_DIR
  if(shots){await mkdir(shots,{recursive:true});await page.screenshot({path:shots+'/01-json-input.png'})}
  const uploaded=page.waitForResponse(r=>r.url()===api('/uploads')&&r.request().method()==='POST')
  const forecast=page.waitForResponse(r=>r.url().endsWith('/forecasts')&&r.request().method()==='POST')
  await input.setInputFiles({name:'prices.json',mimeType:'application/json',buffer:source})
  const response=await uploaded;assert.equal(response.status(),201)
  const converted=await response.json();assert.equal(converted.original_name,'prices.json.csv');assert.equal(converted.size_bytes,expected.length)
  const prediction=await forecast;assert.equal(prediction.status(),200);assert.equal((await prediction.json()).input_upload_id,converted.id)
  await page.getByText('prices.json.csv',{exact:true}).waitFor()
  await page.getByText(/The server converted your JSON to CSV/).waitFor()
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  assert.equal(await page.getByText('CSV · '+expected.length+' bytes',{exact:false}).count(),1)
  if(shots)await page.screenshot({path:shots+'/02-converted-ready.png'})
  await page.getByRole('button',{name:'Run workflow'}).click()
  await page.getByRole('status',{name:'Run status'}).getByText('Completed',{exact:true}).waitFor({timeout:60_000})
  const results=page.getByRole('region',{name:'Results',exact:true})
  const download=page.waitForEvent('download');await results.getByRole('button',{name:/^Download /}).click()
  assert.deepEqual(await readFile(await (await download).path()),output)
  if(shots)await page.screenshot({path:shots+'/03-json-csv-completed.png'})
  assert.deepEqual(external,[])
})

test('Actual local mock · export preserves standalone empty JSON string rows byte-for-byte',{skip:!origin,timeout:45_000},async t=>{
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  t.after(()=>browser.close())
  const page=await browser.newPage({serviceWorkers:'block',acceptDownloads:true})
  const login=await page.request.post(api('/auth/login'),{headers:{origin},data:{email:'demo@example.test',password:'demo-password'}})
  assert.equal(login.status(),200)
  const catalog=await page.request.get(api('/operations?input_kind=CSV'));assert.equal(catalog.status(),200)
  const operation=(await catalog.json()).items.find(op=>op.code==='export')
  assert.ok(operation)
  const created=await page.request.post(api('/workflows'),{headers:{origin},data:{request_key:randomUUID(),name:'Empty JSON rows '+randomUUID().slice(0,8),graph:{
    nodes:[{client_id:'export',operation_version_id:operation.id,title:'Export',parameters:{delimiter:','},position_x:0,position_y:0}],edges:[]}}})
  assert.equal(created.status(),201)
  const {workflow,version}=await created.json()
  await page.goto(origin+'/workflows/'+workflow.id+'/versions/'+version.id+'/launch')
  await page.getByRole('button',{name:'Choose CSV or JSON',exact:true}).waitFor()
  const raw=Buffer.from('[{"item":""},{"item":"x"},{"item":""}]')
  const expected=Buffer.from('item\n""\nx\n""\n')
  const pending=page.waitForResponse(r=>r.url()===api('/uploads')&&r.request().method()==='POST')
  await page.getByRole('region',{name:'Input file'}).locator('input[type=file]').setInputFiles({name:'empty-rows.json',mimeType:'application/json',buffer:raw})
  const upload=await pending;assert.equal(upload.status(),201)
  const converted=await upload.json()
  assert.deepEqual(await (await page.request.get(api('/uploads/'+converted.id+'/download'))).body(),expected)
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  await page.getByRole('button',{name:'Run workflow'}).click()
  await page.getByRole('status',{name:'Run status'}).getByText('Completed',{exact:true}).waitFor({timeout:30_000})
  const result=page.getByRole('region',{name:'Results',exact:true})
  const binary=page.waitForEvent('download')
  await result.getByRole('button',{name:/^Download /}).click()
  assert.deepEqual(await readFile(await (await binary).path()),expected)
})
