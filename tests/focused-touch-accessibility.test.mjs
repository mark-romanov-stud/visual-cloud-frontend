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

// A visible graph is not enough: fixed Add/zoom controls can intercept touch
// after rotating an already-initialized canvas, even when nothing overflows.
async function openFirstBlockByTouch(page) {
  const block = page.getByRole('button', { name: 'Configure Check columns', exact: true })
  await until(() => block.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
    return { reachable: element.contains(hit), target: hit?.closest('button')?.getAttribute('aria-label') }
  }), result => result.reachable, 'First node center after resize')
  const box = await block.boundingBox()
  assert.ok(box)
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  const settings = page.getByRole('dialog', { name: 'Block settings' })
  await settings.waitFor()
  assert.equal(await settings.getByLabel('Display name').inputValue(), 'Check columns')
  // The keyboard must be able to reach parameters inside the scrolling body.
  await settings.getByLabel('Display name').focus()
  await page.keyboard.press('Tab')
  const required = settings.getByLabel('Required columns (comma-separated)')
  assert.equal(await required.inputValue(), 'paid,total_eur')
  await until(() => required.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return document.activeElement === element && element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
  }), focusedAndReachable => focusedAndReachable, 'Required columns remains reachable')

  // A locator.tap could auto-scroll the paper, masking clipped actions.
  // Measure the full touch target and send a physical coordinate tap.
  const done = settings.getByRole('button', { name: 'Done', exact: true })
  await until(() => done.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const paper = element.closest('[role="dialog"]').getBoundingClientRect()
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
    return { full: rect.top >= paper.top && rect.bottom <= Math.min(paper.bottom, innerHeight) &&
      rect.left >= 0 && rect.right <= innerWidth, height: rect.height, hit: element.contains(hit) }
  }), geometry => geometry.full && geometry.height >= 43.9 && geometry.hit, 'Done fully visible and reachable')
  const doneBox = await done.boundingBox()
  assert.ok(doneBox)
  await page.touchscreen.tap(doneBox.x + doneBox.width / 2, doneBox.y + doneBox.height / 2)
  await settings.waitFor({ state: 'hidden' })
}

function viewportTransform(page) {
  return page.locator('.react-flow__viewport').evaluate(element => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform)
    return { x: matrix.e, y: matrix.f, zoom: matrix.a }
  })
}

async function settleResize(page) {
  await page.evaluate(() => new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  }))
}

test('QA-05: rotated editor opens covered node settings by touch in both themes and preserves unobstructed views', { timeout: 120_000 }, async t => {
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  t.after(() => browser.close())
  const editorState = states.find(state => state.id === '14')
  for (const colorScheme of ['dark', 'light']) {
    for (const [width, portraitHeight, landscapeHeight] of [[690, 900, 320], [768, 1024, 390]]) {
      const page = await browser.newPage({ hasTouch: true, colorScheme, reducedMotion: 'reduce', viewport: { width, height: portraitHeight } })
      try {
        const fixtures = await installVisualFixtures(page, origin, { editorDesign: true })
        const writes = []
        page.on('request', request => {
          if (request.method() !== 'GET' && new URL(request.url()).pathname.startsWith('/api/v1/workflows')) writes.push(request.url())
        })
        await editorState.setup({ page, go: path => page.goto(origin + path), ...fixtures })
        await until(() => viewportTransform(page), transform => transform.zoom < 0.99, 'Graph initial fit')
        await settleResize(page)
        const portrait = await viewportTransform(page)
        await page.setViewportSize({ width, height: landscapeHeight })
        await openFirstBlockByTouch(page)
        const landscape = await viewportTransform(page)
        assert.ok(Math.abs(landscape.x - portrait.x) < 0.01, 'Recovery must preserve horizontal pan when room permits')
        assert.ok(Math.abs(landscape.zoom - portrait.zoom) < 0.00001, 'Recovery must preserve zoom when room permits')

        // Direct landscape entry must also remain usable.
        await editorState.setup({ page, go: path => page.goto(origin + path), ...fixtures })
        await until(() => viewportTransform(page), transform => transform.zoom < 0.99, 'Landscape initial fit')
        await openFirstBlockByTouch(page)

        // User-selected zoom and pan must not be reset on a harmless resize.
        await page.setViewportSize({ width, height: portraitHeight })
        await page.getByRole('button', { name: 'Fit view', exact: true }).tap()
        const fitted = await viewportTransform(page)
        await page.getByRole('button', { name: 'Zoom in', exact: true }).tap()
        await until(() => viewportTransform(page), transform => transform.zoom > fitted.zoom + 0.01, 'User zoom')
        const zoomed = await viewportTransform(page)
        await page.mouse.move(width / 2, portraitHeight - 240)
        await page.mouse.down()
        await page.mouse.move(width / 2 + 25, portraitHeight - 260, { steps: 4 })
        await page.mouse.up()
        await until(() => viewportTransform(page), transform => Math.abs(transform.x - zoomed.x) > 10, 'User pan')
        const userView = await viewportTransform(page)
        await page.setViewportSize({ width, height: portraitHeight - 30 })
        await settleResize(page)
        assert.deepEqual(await viewportTransform(page), userView, 'Unobstructed user view must remain unchanged')
        assert.deepEqual(writes, [], 'Resizing and opening settings never save the graph')
        assert.deepEqual(fixtures.unexpected, [], 'No unexpected API routes')
      } finally { await page.close() }
    }
  }
})
