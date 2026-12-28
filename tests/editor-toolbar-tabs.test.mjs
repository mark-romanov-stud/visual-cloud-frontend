import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { states } from './visual/states.mjs'
import { installVisualFixtures } from './visual/fixtures.mjs'

const origin=process.env.VCP_HTTP_TEST_URL??'http://127.0.0.1:5187'
const transparent='rgba(0, 0, 0, 0)'
const background=locator=>locator.evaluate(el=>getComputedStyle(el).backgroundColor)
const btn=(page,name)=>page.getByRole('button',{name,exact:true})
async function open(browser,theme,id,viewport,hasTouch){const page=await browser.newPage({colorScheme:theme,viewport,hasTouch,reducedMotion:'reduce'});page.setDefaultTimeout(7500);await page.clock.setFixedTime(new Date('2026-11-24T09:04:00Z'));const state=states.find(s=>s.id===id),fx=await installVisualFixtures(page,origin,state);await state.setup({page,go:path=>page.goto(origin+path),...fx,noArchive:state.noArchive});return {page,fx}}

test('Native tabs: both themes selected/hovered remain transparent and retain selected underline',{timeout:60_000},async t=>{
 const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE});t.after(()=>browser.close())
 for(const theme of ['dark','light']){const {page,fx}=await open(browser,theme,'06',{width:1440,height:900},false);try{
  const active=btn(page,'Active'),archived=btn(page,'Archived');assert.equal(await active.getAttribute('aria-current'),'page')
  const underline=loc=>loc.evaluate(el=>{const s=getComputedStyle(el,'::after');return [s.content,s.backgroundColor,s.height]})
  const initial=await underline(active);assert.equal(initial[2],'2px');assert.notEqual(initial[1],transparent)
  for(const tab of [archived,active]){await tab.hover();assert.equal(await background(tab),transparent);assert.deepEqual(await underline(active),initial)}
  await archived.click();await page.getByRole('heading',{name:'Archived workflows',exact:true}).waitFor();assert.equal(await archived.getAttribute('aria-current'),'page');await active.hover();assert.equal(await background(active),transparent);assert.equal((await underline(archived))[2],'2px')
  await page.goto(origin+'/research');await page.getByRole('table',{name:'Final full-cost B1 by workload',exact:true}).waitFor();const b1=btn(page,'B1 results'),historical=btn(page,'Historical model');assert.equal(await b1.getAttribute('aria-pressed'),'true');const border=locator=>locator.evaluate(el=>getComputedStyle(el).borderBottomColor);const color=await border(b1);assert.notEqual(color,transparent)
  for(const tab of [historical,b1]){await tab.hover();assert.equal(await background(tab),transparent);assert.equal(await border(b1),color)}
  await historical.click();await page.getByRole('table',{name:'Historical comparison by execution mode',exact:true}).waitFor();await b1.hover();assert.equal(await background(b1),transparent);await historical.evaluate(async el=>{await Promise.allSettled(el.getAnimations().map(a=>a.finished));await new Promise(r=>requestAnimationFrame(r))});assert.equal(await border(historical),color);assert.deepEqual(fx.unexpected,[])
 }finally{await page.close()}}
})

test('Native editor has no workspace overflow; populated fine-pointer Add node reveals on keyboard focus, touch and empty remain visible',{timeout:60_000},async t=>{
 const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE});t.after(()=>browser.close())
 for(const theme of ['dark','light'])for(const [width,height,touch] of [[1440,900,false],[834,1194,true],[390,844,true]]){const {page,fx}=await open(browser,theme,'14',{width,height},touch);try{
  assert.equal(await btn(page,'Workspace menu').count(),0);await btn(page,'Workflows').waitFor();const add=btn(page,'Add node');await add.waitFor()
  if(width>=690){const wrapper=page.locator('.wf-canvas-add'),opacity=()=>wrapper.evaluate(el=>getComputedStyle(el).opacity);assert.equal(await opacity(),touch?'1':'0');if(!touch){assert.equal(await wrapper.evaluate(el=>getComputedStyle(el).pointerEvents),'none');await add.focus();assert.equal(await opacity(),'1');assert.equal(await add.evaluate(el=>document.activeElement===el),true);await page.keyboard.press('Enter');await page.getByRole('menuitem',{name:'Add Filter block',exact:true}).waitFor();await page.keyboard.press('Escape')}}else{const box=await add.boundingBox();assert.ok(box.width>=44&&box.height>=44)}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true)
  if(!touch){await page.goto(origin+'/workflows/new');const first=btn(page,'Add first node');await first.waitFor();assert.equal(await page.locator('.wf-canvas-add--first').evaluate(el=>getComputedStyle(el).opacity),'1')}
  assert.deepEqual(fx.unexpected,[])
 }finally{await page.close()}}
})
