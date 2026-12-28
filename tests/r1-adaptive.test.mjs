import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'

const origin=process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5187'
const fixture=JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json',import.meta.url),'utf8'))
const session=fixture.scenarios.find(item=>item.id==='session-active').response
const time='2026-12-27T00:00:00Z'
const cards=[
  {id:'orders',name:'Orders with a very long workflow name for adaptive checks',created_at:time,archived_at:null,latest_version:{id:'version-1',version:1,created_at:time},input_kind:'CSV',node_count:8,operation_codes:['validate','filter','filter','transform','filter','filter','transform','export']},
  {id:'empty',name:'Empty draft',created_at:time,archived_at:null,latest_version:null,input_kind:null,node_count:0,operation_codes:[]},
]
const viewports=[
  [320,568],[375,667],[689,900],[690,900],[768,1024],[1024,768],[1440,900],
  [667,375],[844,390],
]

async function noOverflow(page,description) {
  const size=await page.evaluate(async()=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    return {width:innerWidth,scroll:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)}
  })
  assert.ok(size.scroll<=size.width+1,description+' overflow: '+JSON.stringify(size))
}
async function target(locator,description) {
  const box=await locator.boundingBox()
  assert.ok(box && box.width>=43.9 && box.height>=43.9,description+' touch target: '+JSON.stringify(box))
}

test('R1 adaptive matrix: both themes, 9 viewport/orientation pairs, auth/library/Research', {timeout: 180_000}, async t=>{
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  t.after(()=>browser.close())
  for(const mode of ['light','dark']){
    const page=await browser.newPage({colorScheme:mode,hasTouch:true,reducedMotion:'reduce'})
    let signedIn=false
    const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'GET, OPTIONS'}
    const mutations=[]
    await page.route('**/api/v1/**',route=>{
      const req=route.request(), pathname=new URL(req.url()).pathname
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors})
      if(req.method()!=='GET')mutations.push(pathname)
      if(pathname.endsWith('/auth/session'))return route.fulfill({status:signedIn?200:401,json:signedIn?session:{error:{code:'AUTH_REQUIRED',message:'Sign in required'}},headers:cors})
      if(pathname.endsWith('/auth/registration'))return route.fulfill({json:{enabled:true},headers:cors})
      if(pathname.endsWith('/workflows'))return route.fulfill({json:{items:cards,next_cursor:null},headers:cors})
      return route.fulfill({status:404,headers:cors})
    })
    for(const [width,height] of viewports){
      await page.setViewportSize({width,height})
      const description=mode+' '+width+'×'+height
      signedIn=false
      await page.goto(origin+'/login')
      await page.getByRole('heading',{name:'Welcome back'}).waitFor()
      assert.equal(await page.locator('html').getAttribute('data-theme'),mode)
      await noOverflow(page,description+' login')
      await target(page.getByRole('button',{name:'Sign in',exact:true}),description+' signin')
      await target(page.getByLabel('Password',{exact:true}),description+' password')
      await page.getByRole('link',{name:'Sign up'}).click()
      await page.getByRole('heading',{name:'Create your account'}).waitFor()
      await noOverflow(page,description+' registration')
      await target(page.getByRole('button',{name:'Create account',exact:true}),description+' register')
      signedIn=true
      await page.goto(origin+'/workflows')
      await page.getByRole('button',{name:'Open '+cards[0].name,exact:true}).waitFor()
      await noOverflow(page,description+' library list')
      await target(page.getByRole('link',{name:'My workflows',exact:true}),description+' navigation')
      await target(page.getByRole('button',{name:'New workflow',exact:true}),description+' new workflow')
      await target(page.getByRole('button',{name:'Open '+cards[0].name,exact:true}),description+' play')
      await target(page.getByLabel('Search workflows'),description+' search')
      assert.equal(await page.locator('.sidebar').evaluate(el=>getComputedStyle(el).position),width<690?'fixed':'sticky')
      if(width>=690) {
        const rail=await page.locator('.sidebar').boundingBox()
        assert.ok(Math.abs(rail.width-(width<=885?196:218))<1,description+' expanded sidebar width')
        const transition=await page.locator('.nav-collapse svg').evaluate(el=>getComputedStyle(el).transitionDuration)
        assert.equal(transition,'0s',description+' reduced motion')
      }
      if(width<690) {
        const rail=await page.locator('.sidebar').boundingBox()
        assert.ok(Math.abs(rail.height-73)<1,description+' dock height')
        const dock=await page.locator('.sidebar').evaluate(el=>Array.from(el.querySelectorAll('nav .workspace-link, .account-trigger')).map(node=>({width:node.getBoundingClientRect().width,height:node.getBoundingClientRect().height})))
        assert.equal(dock.length,4,description+' four dock controls')
        assert.ok(dock.every(box=>Math.abs(box.width-dock[0].width)<1 && box.width>=44 && box.height>=44),description+' equal touch targets')
      }
      const grid=page.getByRole('button',{name:'Grid view',exact:true})
      const list=page.getByRole('button',{name:'List view',exact:true})
      // On phones only the alternate view is a visible 44px action. Exercise both
      // transitions even when a fresh/persisted library is already in Grid.
      if(await grid.getAttribute('aria-pressed')==='true'){
        await target(list,description+' list toggle')
        await list.click()
        await page.waitForFunction(()=>document.querySelector('[aria-label="List view"]')?.getAttribute('aria-pressed')==='true')
      }
      await target(grid,description+' grid toggle')
      await grid.click()
      await page.getByRole('article',{name:cards[0].name,exact:true}).waitFor()
      assert.equal(await grid.getAttribute('aria-pressed'),'true')
      await noOverflow(page,description+' grid')
      await target(list,description+' list toggle')
      await list.click()
      await page.waitForFunction(()=>document.querySelector('[aria-label="List view"]')?.getAttribute('aria-pressed')==='true')
      await page.goto(origin+'/research')
      await page.getByRole('heading',{name:'Final B1 result'}).waitFor()
      await noOverflow(page,description+' Research')
      await target(page.getByRole('button',{name:'Export B1 results'}),description+' B1 export')
      await target(page.getByRole('group',{name:'Filter B1 by format',exact:true}).getByRole('button',{name:'All',exact:true}),description+' B1 filter')
    }
    assert.deepEqual(mutations,[])
    await page.close()
  }
})
