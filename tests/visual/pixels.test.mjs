import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { comparePixels } from './pixels.mjs'

test('visual comparator fails one changed pixel and dimensions, accepts identical decoded PNGs', async t=>{
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const png=async (width,height,changed)=>Buffer.from(await page.evaluate(({width,height,changed})=>{
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height)
    if(changed){ctx.fillStyle='#000';ctx.fillRect(0,0,1,1)}
    return canvas.toDataURL('image/png').split(',')[1]
  },{width,height,changed}),'base64')
  const base=await png(2,2,false)
  assert.equal((await comparePixels(page,base,base)).equal,true)
  const different=await comparePixels(page,base,await png(2,2,true))
  assert.equal(different.equal,false);assert.equal(different.changed,1);assert.equal(different.total,4)
  assert.ok(different.diff.length>0)
  assert.equal((await comparePixels(page,base,await png(3,2,false))).equal,false)
})
