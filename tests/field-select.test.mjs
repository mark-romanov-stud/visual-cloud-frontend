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
