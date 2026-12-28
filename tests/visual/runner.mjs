import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import { chromium } from 'playwright'
import { comparePixels } from './pixels.mjs'
import { parseReferenceManifest, lookupReference } from './reference.mjs'
import { fixtureInputs, readCaptureReport, readCapturedScreenshot } from './capture-report.mjs'
import { states } from './states.mjs'
import { installVisualFixtures } from './fixtures.mjs'

const root=fileURLToPath(new URL('../..',import.meta.url))
const goldens=path.join(root,'tests/visual/goldens')
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const readJson=async file=>JSON.parse(await readFile(file,'utf8'))
const writeJson=(file,value)=>writeFile(file,JSON.stringify(value,null,2)+'\n')
const devices={desktop:{width:1440,height:900},tablet:{width:834,height:1194},phone:{width:390,height:844}}
const themes=['dark','light']
// Mac hardware-composited popover edges varied by 1–10 pixels between
// identical consecutive captures. Software rendering yielded 8/8 zero-diff
// observations on the same tablet settings screen. Pin this test environment
// (not product code), and keep the exact RGBA assertion unchanged.
const launchArgs=['--disable-gpu','--disable-gpu-compositing']
const args=process.argv.slice(2)
const command=args.shift()
function take(name,fallback) {
  const index=args.indexOf('--'+name)
  if(index<0)return fallback
  if(!args[index+1]||args[index+1].startsWith('--'))throw Error('Value required for --'+name)
  return args.splice(index,2)[1]
}
function flag(name){const index=args.indexOf('--'+name);if(index<0)return false;args.splice(index,1);return true}
const list=(raw,allowed,label)=>{
  const result=raw.split(',')
  if(!result.length||result.some(item=>!allowed.includes(item))||new Set(result).size!==result.length)throw Error('Invalid '+label+': '+raw)
  return result
}
function inside(base,relative) {
  const resolved=path.resolve(base,relative)
  if(!resolved.startsWith(path.resolve(base)+path.sep))throw Error('Path escapes its artifact directory')
  return resolved
}
function revision(){
  return execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()
}
function dirtySource(){
  // Reviewed goldens themselves are allowed to be staged/untracked after an
  // earlier approval, but all source and fixture inputs must be committed.
  return Boolean(execFileSync('git',['status','--porcelain','--untracked-files=normal','--','.',':(exclude)tests/visual/goldens'],{cwd:root,encoding:'utf8'}).trim())
}
const metadata=browser=>({browser:browser.version(),platform:os.platform(),arch:os.arch(),pixelScale:1,launchArgs,locale:'en-US',timezone:'UTC',fixedTime:'2026-11-24T09:04:00Z',fixtureHash:fixtureHash})
const fixtureHash=sha(Buffer.concat(await Promise.all(fixtureInputs.map(file=>readFile(path.join(root,file))))))
const keyPattern=/^(desktop|tablet|phone)-(dark|light)-\d{2}$/
function checkKey(key){if(!keyPattern.test(key))throw Error('Invalid baseline key '+key);return key}
async function readOrNull(file){try{return await readFile(file)}catch(error){if(error.code==='ENOENT')return null;throw error}}
async function renderReport(directory,report){
  await writeJson(path.join(directory,'report.json'),report)
  const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))
  const cards=report.results.map(entry=>'<article><h2>'+escape(entry.key)+' · '+escape(entry.status)+'</h2><p>'+escape(entry.error??(entry.changed!==undefined?entry.changed+' / '+entry.total+' pixels differ':''))+'</p><div>'+['actual','expected','diff'].filter(name=>entry[name]).map(name=>'<figure><figcaption>'+name+'</figcaption><img loading="lazy" src="'+escape(entry[name])+'" alt="'+name+' screenshot"></figure>').join('')+'</div></article>').join('')
  await writeFile(path.join(directory,'report.html'),'<!doctype html><meta charset="utf-8"><title>Visual regression report</title><style>body{font:14px system-ui;margin:24px;background:#eee;color:#222}article{padding:12px;background:white;margin:12px 0}article>div{display:flex;gap:12px;flex-wrap:wrap}figure{margin:0;max-width:31%}img{max-width:100%;height:auto}figcaption{font-weight:bold}</style><h1>'+escape(report.mode)+' · '+escape(report.revision)+'</h1><p>'+escape(report.note)+'</p>'+cards)
}
if(command==='inventory'){
  console.table(states.map(({id,name,mappingNote})=>({id,name,note:mappingNote??''})))
  if(args.length)throw Error('Unknown arguments: '+args.join(' '))
  process.exit(0)
}

if(command==='approve'){
  const candidate=path.resolve(take('candidate',''))
  const raw=take('keys','')
  if(!raw)throw Error('Explicit --keys is required; no bulk approval by default')
  const keys=raw.split(',').map(checkKey)
  if(new Set(keys).size!==keys.length)throw Error('Duplicate keys')
  if(!flag('confirm-reviewed'))throw Error('Review the screenshots first, then specify --confirm-reviewed')
  const replace=flag('replace')
  if(args.length)throw Error('Unknown arguments: '+args.join(' '))
  const report=await readJson(path.join(candidate,'report.json'))
  if(report.mode!=='capture')throw Error('Only capture reports are approvable')
  if(report.revision!==revision()||report.dirtySource!==false||dirtySource())throw Error('Candidate source must match the clean current HEAD; recapture after committing')
  await mkdir(goldens,{recursive:true})
  const pending=[]
  for(const key of keys){
    const entry=report.results.find(item=>item.key===key)
    if(!entry||entry.status!=='captured')throw Error('Not a captured candidate: '+key)
    const source=inside(candidate,entry.actual)
    const bytes=await readFile(source)
    if(sha(bytes)!==entry.actualSha256)throw Error('Candidate screenshot hash changed: '+key)
    if(!replace&&(await readOrNull(path.join(goldens,key+'.png'))||await readOrNull(path.join(goldens,key+'.json'))))throw Error('Golden exists; explicitly review and use --replace for '+key)
    pending.push({key,source,entry})
  }
  for(const {key,source,entry} of pending){
    await copyFile(source,path.join(goldens,key+'.png'))
    await writeJson(path.join(goldens,key+'.json'),{key,sha256:entry.actualSha256,sourceRevision:report.revision,state:entry.state,mappingIdentity:entry.mappingIdentity,environment:report.environment})
    console.log('Approved reviewed golden:',key)
  }
  process.exit(0)
}

if(!['capture','check','design'].includes(command))throw Error('Use inventory | capture | check | approve | design')
const selected=list(take('states',states.map(item=>item.id).join(',')),states.map(item=>item.id),'states')
const deviceNames=list(take('devices','desktop,phone'),Object.keys(devices),'devices')
const modes=list(take('themes','dark,light'),themes,'themes')
const origin=new URL(take('url',process.env.VCP_HTTP_TEST_URL??'http://127.0.0.1:5173')).origin
if(!['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname))throw Error('Use a local HTTP frontend only')
const output=path.resolve(take('output',path.join(root,'test-results','visual',new Date().toISOString().replaceAll(':','-')+'-'+command)))
const referenceArg=take('reference')
const capturedArg=take('from-capture')
if(capturedArg&&command!=='design')throw Error('--from-capture is only available for diagnostic Figma comparison')
const comparisonDir=take('comparison-dir')
if(comparisonDir&&command!=='check')throw Error('--comparison-dir is only for checking an explicitly supplied local golden directory')
const expectedDir=comparisonDir?path.resolve(comparisonDir):goldens
if(command==='design'&&!referenceArg)throw Error('Design mode needs --reference <export manifest.json>')
if(args.length)throw Error('Unknown arguments: '+args.join(' '))
await mkdir(output,{recursive:true})
const reference=referenceArg?parseReferenceManifest(await readFile(path.resolve(referenceArg))):null
const captured=capturedArg?await readCaptureReport(path.resolve(capturedArg),root):null
const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE,args:launchArgs})
const comparator=await browser.newPage()
const report={mode:command,revision:captured?.provenance.revision??revision(),sourceTree:captured?.provenance.sourceTree??execFileSync('git',['rev-parse','HEAD^{tree}'],{cwd:root,encoding:'utf8'}).trim(),
 dirtySource:captured?false:dirtySource(),environment:captured?.provenance.environment??metadata(browser),note:command==='design'?'Diagnostic only: Figma reference differs from actual data/behavior; pixels are not an acceptance threshold.':'Exact RGBA comparison. Capture never promotes goldens.',results:[]}
if(captured){report.captureSource=captured.provenance;report.comparisonEnvironment=metadata(browser)}
if(comparisonDir) report.comparisonDirectory=expectedDir
if(reference)report.reference=reference.provenance
let failures=0
try{
 for(const name of deviceNames)for(const theme of modes)for(const state of states.filter(item=>selected.includes(item.id))){
  const key=name+'-'+theme+'-'+state.id
  const files={actual:key+'-actual.png',expected:key+'-expected.png',diff:key+'-diff.png'}
  const entry={key,state:state.name,mappingIdentity:state.mappingIdentity,frame:({phone:'M',tablet:'T',desktop:'D'}[name])+state.id,theme,viewport:devices[name],mappingNote:state.mappingNote}
  report.results.push(entry)
  let page=null
  try{
   let bytes
   if(captured){
    const original=await readCapturedScreenshot(captured,key,devices[name],theme,state)
    bytes=original.bytes
    entry.capturedState=original.entry.state
    entry.mappingNote=original.entry.mappingNote
    entry.unhandledFixtureRequests=original.entry.unhandledFixtureRequests
   }else{
    page=await browser.newPage({viewport:devices[name],colorScheme:theme,deviceScaleFactor:1,timezoneId:'UTC',locale:'en-US',reducedMotion:'reduce',hasTouch:name!=='desktop',serviceWorkers:'block'})
    page.setDefaultTimeout(7500)
    await page.clock.setFixedTime(new Date(report.environment.fixedTime))
    const fixtures=await installVisualFixtures(page,origin,state)
    const errors=[]
    page.on('pageerror',error=>errors.push(String(error)))
    const go=target=>page.goto(origin+target,{waitUntil:'domcontentloaded'})
    await state.setup({page,go,...fixtures,noArchive:state.noArchive})
    await page.evaluate(async()=>{ await document.fonts.ready; await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))) })
    assert.equal(await page.locator('html').getAttribute('data-theme'),theme,'Theme was not applied')
    assert.deepEqual(errors,[],'Browser page errors')
    await page.mouse.move(0,0)
    const shot=()=>page.screenshot({animations:'disabled',caret:'hide',scale:'css',fullPage:false})
    bytes=await shot()
    // Do not approve unstable captures. Compare consecutive screenshots by pixels.
    let stable=false
    for(let attempt=0;attempt<8;attempt++){
     await page.waitForTimeout(150)
     const next=await shot()
     if(sha(bytes)===sha(next)||(await comparePixels(comparator,bytes,next)).equal){bytes=next;stable=true;break}
     bytes=next
    }
    entry.unhandledFixtureRequests=fixtures.unexpected
    if(!stable)throw Error('Screenshot did not stabilize')
   }
   await writeFile(path.join(output,files.actual),bytes)
   entry.actual=files.actual;entry.actualSha256=sha(bytes)
   if(command==='capture'){entry.status='captured';continue}
   let baseline
   if(command==='check'){
    baseline=await readOrNull(path.join(expectedDir,key+'.png'))
    const manifest=await readOrNull(path.join(expectedDir,key+'.json'))
    if(!baseline||!manifest)throw Error('Missing reviewed golden; capture and explicitly approve this key')
    const expected=JSON.parse(manifest)
    if(expected.key!==key||sha(baseline)!==expected.sha256)throw Error('Golden manifest/hash mismatch')
    if(expected.state!==state.name||expected.mappingIdentity!==state.mappingIdentity)throw Error('Golden semantic mapping changed; recapture and review the exact state')
    if(JSON.stringify(expected.environment)!==JSON.stringify(report.environment))throw Error('Golden browser/OS/fixture environment mismatch; recapture in approved environment')
   }else{
    const frame=lookupReference(reference,entry.frame,theme)
    if(!frame&&name==='tablet'){entry.status='adaptive-no-exact-frame';continue}
    if(!frame)throw Error('Missing Figma reference '+entry.frame+' '+theme)
    baseline=await readFile(inside(path.dirname(path.resolve(referenceArg)),frame.file))
    const localSha256=sha(baseline)
    if(frame.sha256&&localSha256!==frame.sha256)throw Error('Figma reference hash mismatch')
    entry.reference={nodeId:frame.nodeId,name:frame.name,link:frame.link,sectionName:frame.sectionName,
      nativeSha256:frame.sha256??null,localSha256,exportedSize:frame.width&&frame.height?[frame.width,frame.height]:undefined}
   }
   await writeFile(path.join(output,files.expected),baseline);entry.expected=files.expected
   const pixels=await comparePixels(comparator,baseline,bytes)
   const {diff,...metrics}=pixels;Object.assign(entry,metrics)
   if(command==='design'&&entry.reference?.exportedSize&&entry.reference.exportedSize.some((value,index)=>value!==pixels.expectedSize[index]))throw Error('Figma PNG dimensions differ from exporter manifest')
   if(!pixels.equal){await writeFile(path.join(output,files.diff),diff);entry.diff=files.diff}
   entry.status=command==='design'?'diagnostic':pixels.equal?'passed':'mismatch'
   if(command==='check'&&!pixels.equal)failures++
  }catch(error){
   entry.status='failed';entry.error=String(error.message??error);failures++
   if(!entry.actual&&page){
    const failureShot=await page.screenshot({animations:'disabled',caret:'hide',scale:'css'}).catch(()=>null)
    if(failureShot){await writeFile(path.join(output,files.actual),failureShot);entry.actual=files.actual}
   }
  }
  finally{if(page)await page.close();console.log(entry.key,entry.status,entry.error??'');}
 }
}finally{
 await browser.close()
 await renderReport(output,report)
 console.log('Visual report:',path.join(output,'report.html'),'Failures:',failures)
}
process.exitCode=failures?1:0
