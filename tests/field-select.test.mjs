import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { installVisualFixtures } from './visual/fixtures.mjs'
import { states } from './visual/states.mjs'

const origin=process.env.VCP_HTTP_TEST_URL??'http://127.0.0.1:5187'

test('FieldSelect in editor: one accessible combobox, keyboard listbox, focus restoration and exact selection', {timeout:60_000}, async t=>{
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  t.after(()=>browser.close())
  for(const [colorScheme,width,height] of [['dark',1440,900],['light',390,844]]){
    const page=await browser.newPage({colorScheme,viewport:{width,height},hasTouch:width<690,reducedMotion:'reduce'});page.setDefaultTimeout(7500)
    try{
      const state=states.find(s=>s.id==='16')
      const fixture=await installVisualFixtures(page,origin,state)
      await state.setup({page,go:target=>page.goto(origin+target),...fixture})
      const panel=page.getByRole('dialog'),select=panel.getByRole('combobox',{name:'Operator',exact:true})
      await select.waitFor();assert.equal(await select.count(),1);assert.equal(await select.textContent(),'>')
      if(width<690){const box=await select.boundingBox();assert.ok(box.width>=44&&box.height>=44,JSON.stringify(box))}
      await select.focus();await page.keyboard.press('Enter')
      const options=page.getByRole('listbox');await options.waitFor()
      const greater=options.getByRole('option',{name:'Greater than',exact:true});await greater.waitFor()
      assert.equal(await greater.getAttribute('aria-selected'),'true')
      const less=options.getByRole('option',{name:'Less than',exact:true});await less.waitFor()
      const equal=options.getByRole('option',{name:'Equal to',exact:true});await equal.waitFor()
      await page.keyboard.press('Escape');await options.waitFor({state:'hidden'});await select.waitFor()
      assert.equal(await select.evaluate(el=>document.activeElement===el),true,'Escape restores focus and leaves settings open')
      await page.keyboard.press('Enter');await options.waitFor();await page.keyboard.press('End');await page.keyboard.press('Enter')
      await options.waitFor({state:'hidden'});assert.equal(await select.textContent(),'=')
      assert.equal(await select.evaluate(el=>document.activeElement===el),true)
      await select.click();await options.waitFor();assert.equal(await equal.getAttribute('aria-selected'),'true');await less.click();await options.waitFor({state:'hidden'});assert.equal(await select.textContent(),'<')
      assert.deepEqual(fixture.unexpected,[])
    }finally{await page.close()}
  }
})

test('FieldSelect in Research: neutral pointer hover, persistent selected check, and inset keyboard focus', {timeout:60_000}, async t=>{
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  t.after(()=>browser.close())
  for(const [colorScheme,width,height] of [['dark',1440,900],['light',1440,900],['dark',390,844],['light',390,844]]){
    const page=await browser.newPage({colorScheme,viewport:{width,height},hasTouch:width<690,reducedMotion:'reduce'});page.setDefaultTimeout(7500)
    try{
      const state=states.find(s=>s.id==='27'),fixture=await installVisualFixtures(page,origin,state)
      await state.setup({page,go:target=>page.goto(origin+target),...fixture})
      const select=page.getByRole('combobox',{name:'Input format',exact:true});await select.waitFor();assert.equal(await select.textContent(),'CSV')
      await select.click();const list=page.getByRole('listbox');await list.waitFor()
      const csv=list.getByRole('option',{name:'CSV',exact:true}),image=list.getByRole('option',{name:'Image',exact:true})
      await csv.waitFor();await image.waitFor()
      const styles=el=>el.evaluate(node=>{const s=getComputedStyle(node);return {background:s.backgroundColor,radius:s.borderRadius,outline:s.outlineStyle,width:s.outlineWidth,offset:s.outlineOffset,outlineColor:s.outlineColor}})
      const selected=colorScheme==='dark'?'rgb(50, 50, 50)':'rgb(240, 240, 240)',hover=colorScheme==='dark'?'rgb(44, 44, 44)':'rgb(247, 247, 247)'
      assert.equal(await csv.getAttribute('aria-selected'),'true');assert.equal((await styles(csv)).background,selected)
      assert.equal((await styles(csv)).radius,'6px');assert.equal(await csv.locator('.shared-field-select-check').count(),1)
      if(width>=690){await image.hover();assert.equal((await styles(image)).background,hover);assert.equal((await styles(csv)).background,selected);assert.equal((await styles(image)).outline,'none');assert.equal((await styles(csv)).outline,'none')}
      else {
        // MUI Grow animates portal scale: measure the settled actual touch target.
        await page.waitForFunction(()=>Array.from(document.querySelectorAll(".shared-field-select-list [role=option]")).every(el=>el.getBoundingClientRect().height>=44&&el.getBoundingClientRect().width>=44))
        for(const option of [csv,image]){const box=await option.boundingBox();assert.ok(box.width>=44&&box.height>=44,JSON.stringify(box))}
      }
      await page.keyboard.press('Escape');await list.waitFor({state:'hidden'})
      await select.focus();await page.keyboard.press('Enter');await list.waitFor();await page.keyboard.press('ArrowDown')
      const focus=await styles(image);assert.equal(focus.outline,'solid');assert.equal(focus.width,'2px');assert.equal(focus.offset,'-2px');assert.equal(await image.evaluate(el=>document.activeElement===el),true)
      await page.keyboard.press('Enter');await list.waitFor({state:'hidden'});assert.equal(await select.textContent(),'Image')
      assert.deepEqual(fixture.unexpected,[])
    }finally{await page.close()}
  }
})
