import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { installVisualFixtures } from './visual/fixtures.mjs'
import { states } from './visual/states.mjs'

const origin=process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5187'
function luminance(color) {
  const rgb=color.match(/\d+(?:\.\d+)?/g).slice(0,3).map(Number)
    .map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]
}
function contrast(a,b) {const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
// Media-query updates, layout and MUI keyboard focus can settle on the next
// frame (particularly on headless Linux). Wait for the real measured condition,
// preserving exactly the same 44px/overflow/contrast thresholds.
async function until(read,valid,label) {
  const expires=Date.now()+2000
  let measured=await read()
  while(!valid(measured)&&Date.now()<expires) {
    await new Promise(resolve=>setTimeout(resolve,25))
    measured=await read()
  }
  assert.ok(valid(measured),`${label}: ${JSON.stringify(measured)}`)
}
async function dimensions(locator,label) {
  await locator.waitFor({state:'visible'})
  await until(()=>locator.boundingBox(),box=>box && box.width>=43.9 && box.height>=43.9,label)
}
async function overflow(page,label) {
  await until(()=>page.evaluate(()=>({viewport:innerWidth,scroll:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)})),
    sizes=>sizes.scroll<=sizes.viewport+1,label)
}

test('Focused routes: touch toolbar, contrasting filled-button focus and narrow/landscape fit in both themes',{timeout:120_000},async t=>{
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  t.after(()=>browser.close())
  for(const colorScheme of ['dark','light']) {
    const page=await browser.newPage({hasTouch:true,colorScheme,reducedMotion:'reduce',viewport:{width:834,height:1194}})
    try {
      await page.clock.setFixedTime(new Date('2026-11-24T09:04:00Z'))
      const fixtures=await installVisualFixtures(page,origin)
      await page.goto(origin+'/workflows/new')
      await page.getByLabel('Workflow name').fill('New accessibility fixture')
      const save=page.getByRole('button',{name:'Create',exact:true})
      await dimensions(page.getByLabel('Input format'),`${colorScheme} tablet format`)
      await dimensions(save,`${colorScheme} tablet create`)
      await page.keyboard.press('Tab')
      await save.focus()
      await until(()=>save.evaluate(el=>{const s=getComputedStyle(el);return {focused:document.activeElement===el,outline:s.outlineColor,background:s.backgroundColor,width:parseFloat(s.outlineWidth),style:s.outlineStyle,inset:parseFloat(s.outlineOffset)<0}}),
        ring=>ring.focused && ring.inset && ring.width>=2 && ring.style==='solid' && contrast(ring.outline,ring.background)>=3,`${colorScheme} focus contrast`)
      for(const [width,height] of [[320,568],[844,390]]) {
        await page.setViewportSize({width,height})
        await dimensions(save,`${colorScheme} ${width} create`)
        await overflow(page,`${colorScheme} ${width} editor`)
        for(const id of ['17','22']) {
          const state=states.find(s=>s.id===id)
          await state.setup({page,go:path=>page.goto(origin+path),...fixtures})
          await overflow(page,`${colorScheme} ${width} ${state.name}`)
          const back=page.getByRole('button',{name:'Workflows',exact:true})
          await dimensions(back,`${colorScheme} ${width} ${state.name} nav`)
          if(id==='17') {
            await dimensions(page.getByRole('button',{name:'Choose CSV',exact:true}),`${colorScheme} ${width} upload`)
            await dimensions(page.getByRole('button',{name:/^Step 1:/}),`${colorScheme} ${width} launch step`)
          } else {
            await dimensions(page.getByRole('button',{name:/^Preview /}).first(),`${colorScheme} ${width} preview`)
            await dimensions(page.getByRole('button',{name:/^Download /}).first(),`${colorScheme} ${width} download`)
          }
        }
        await page.goto(origin+'/workflows/new')
        await page.getByLabel('Workflow name').fill('New accessibility fixture')
      }
    } finally {await page.close()}
  }
})
