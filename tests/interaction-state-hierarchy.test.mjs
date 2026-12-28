import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { states } from './visual/states.mjs'
import { installVisualFixtures } from './visual/fixtures.mjs'

const origin=process.env.VCP_HTTP_TEST_URL??'http://127.0.0.1:5187'
function luminance(rgb){const components=rgb.match(/\d+(?:\.\d+)?/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return .2126*components[0]+.7152*components[1]+.0722*components[2]}
function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
async function background(locator){return locator.evaluate(el=>getComputedStyle(el).backgroundColor)}
async function hierarchy(surface,selected,hover,label){
  await hover.hover()
  await hover.evaluate(async el=>{await Promise.allSettled(el.getAnimations().map(a=>a.finished));await new Promise(r=>requestAnimationFrame(r))})
  const base=await background(surface),active=await background(selected),over=await background(hover)
  assert.ok(contrast(active,base)>contrast(over,base),`${label}: active ${active} hovered ${over} against ${base}`)
  await selected.hover();assert.equal(await background(selected),active,label+' hover cannot overwrite selection')
}
const button=(page,name)=>page.getByRole('button',{name,exact:true})

test('Selected states remain more prominent than neutral pointer hover in navigation, view, sort, Research and priority',{timeout:120_000},async t=>{
 const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE});t.after(()=>browser.close())
 async function open(theme,id,viewport={width:1440,height:900}){const page=await browser.newPage({colorScheme:theme,viewport,reducedMotion:'reduce'});page.setDefaultTimeout(7500);await page.clock.setFixedTime(new Date("2026-11-24T09:04:00Z"));const state=states.find(s=>s.id===id),fx=await installVisualFixtures(page,origin,state);await state.setup({page,go:path=>page.goto(origin+path),...fx,noArchive:state.noArchive});return {page,fx}}
 for(const theme of ['dark','light']){
  const {page,fx}=await open(theme,'06');try{
   const sidebar=page.locator('.sidebar'),active=sidebar.getByRole('link',{name:'My workflows',exact:true}),research=sidebar.getByRole('link',{name:'Research',exact:true});assert.equal(await active.getAttribute('aria-current'),'page')
   await hierarchy(sidebar,active,research,theme+' desktop nav')
   const view=page.getByRole('group',{name:'View',exact:true}),grid=button(page,'Grid view'),list=button(page,'List view');assert.equal(await grid.getAttribute('aria-pressed'),'true');await hierarchy(view,grid,list,theme+' view switch')
   await button(page,'Sort workflows').click();const menu=page.getByRole('menu'),newest=menu.getByRole('menuitemradio',{name:'Newest first',exact:true}),oldest=menu.getByRole('menuitemradio',{name:'Oldest first',exact:true});assert.equal(await newest.getAttribute('aria-checked'),'true');await hierarchy(page.locator('.wf-sort-menu.MuiPaper-root'),newest,oldest,theme+' sort')
   await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'})
   await sidebar.getByRole('link',{name:'Pinned',exact:true}).click();await page.getByRole('heading',{name:'Pinned workflows',exact:true}).waitFor();await hierarchy(sidebar,sidebar.locator('.pinned-navigation-controls'),research,theme+' pinned active rail')
   await button(page,'Collapse navigation').click();await button(page,'Expand navigation').waitFor();const pins=sidebar.getByRole('button',{name:'Pinned',exact:true});await pins.click();await sidebar.getByRole('link',{name:'Open pinned library',exact:true}).waitFor();await hierarchy(sidebar,pins,research,theme+' expanded compact pins')
   await page.goto(origin+'/research');await page.getByRole('table',{name:'Final full-cost B1 by workload',exact:true}).waitFor();const filters=page.getByRole('group',{name:'Filter B1 by format',exact:true}),all=filters.getByRole('button',{name:'All',exact:true}),csv=filters.getByRole('button',{name:'CSV',exact:true});assert.equal(await all.getAttribute('aria-pressed'),'true');await hierarchy(filters,all,csv,theme+' Research filter')
   assert.deepEqual(fx.unexpected,[])
  }finally{await page.close()}
  const launch=await open(theme,'19');try{const menu=launch.page.getByRole('menu',{name:'Run mode',exact:true}),selected=menu.getByRole('menuitemradio',{checked:true}),other=menu.getByRole('menuitemradio',{checked:false}).filter({hasText:'Cheapest'});await selected.waitFor();await other.waitFor();await hierarchy(launch.page.locator('.launch-priority-paper.MuiPaper-root'),selected,other,theme+' priority');assert.deepEqual(launch.fx.unexpected,[])}finally{await launch.page.close()}
  // The actual mobile dock intentionally has no selected/hover pills: native
  // design uses accent icon and label for the selected route. Hover must not
  // imitate that accent or add a background to an inactive touch control.
  const phone=await open(theme,'06',{width:390,height:844});try{const nav=phone.page.locator('.sidebar'),active=nav.getByRole('link',{name:'My workflows',exact:true}),research=nav.getByRole('link',{name:'Research',exact:true});await research.hover();const fg=locator=>locator.evaluate(el=>getComputedStyle(el).color);assert.notEqual(await fg(active),await fg(research));assert.equal(await background(active),'rgba(0, 0, 0, 0)');assert.equal(await background(research),'rgba(0, 0, 0, 0)');assert.deepEqual(phone.fx.unexpected,[])}finally{await phone.page.close()}
 }
})
