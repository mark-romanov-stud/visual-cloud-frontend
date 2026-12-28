import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5174'
let browser

before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

async function mount(t, component) {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(8000)
  const requests = []
  await page.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== new URL(origin).origin ||
        url.pathname.startsWith('/api/') ||
        ['fetch', 'xhr'].includes(request.resourceType())) {
      requests.push(request.url())
      return route.abort()
    }
    return route.continue()
  })
  const url = new URL('/tests/component-harness/index.html', origin)
  url.searchParams.set('component', component)
  const response = await page.goto(url.href)
  assert.equal(response?.status(), 200)
  return { page, requests }
}

test('RunStatus renders a readable status and hides the decorative icon from assistive technology', { timeout: 20_000 }, async (t) => {
  const { page } = await mount(t, 'run-status')
  await page.getByText('Succeeded', { exact: true }).waitFor()
  assert.equal(await page.locator('#component-root [aria-hidden="true"]').textContent(), '✓')
})

test('FileDownload marks an expired file and hides both file actions', { timeout: 20_000 }, async (t) => {
  const { page } = await mount(t, 'file-download')
  await page.getByText('File expired.', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Download result.csv' }).count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Preview result.csv' }).count(), 0)
})

test('AdvancedInputPreview checks JSON and HTTPS syntax without making requests', { timeout: 20_000 }, async (t) => {
  const { page, requests } = await mount(t, 'advanced-input-preview')
  await page.getByText('Additional input preview', { exact: true }).click()
  const json = page.getByLabel('JSON file')
  await json.setInputFiles({ name: 'input.json', mimeType: 'application/json', buffer: Buffer.from('{') })
  await page.getByRole('alert').getByText('Invalid JSON syntax.', { exact: true }).waitFor()
  await json.setInputFiles({ name: 'input.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await page.getByRole('status').getByText('Valid JSON syntax.', { exact: true }).waitFor()

  const url = page.getByLabel('HTTPS URL')
  const check = page.getByRole('button', { name: 'Check HTTPS URL' })
  await url.fill('http://example.test')
  await check.click()
  await page.getByRole('alert').getByText('Enter a valid HTTPS URL.', { exact: true }).waitFor()
  await url.fill('https://example.test')
  await check.click()
  await page.getByRole('status').getByText('Valid HTTPS URL syntax.', { exact: true }).waitFor()
  assert.deepEqual(requests, [])
})


test('Shared UI preserves native landmarks, form labeling, validation and status announcements', { timeout: 20_000 }, async (t) => {
  const { page, requests } = await mount(t, 'shared-ui')
  const heading = page.getByRole('heading', { name: 'Shared UI' })
  await heading.waitFor()
  assert.equal(await heading.locator('..').evaluate(e => e.tagName), 'HEADER')
  assert.equal(await heading.locator('..').getAttribute('class'), 'page-header example-heading')
  const panel = page.getByRole('region', { name: 'Example settings' })
  assert.equal(await panel.evaluate(e => e.tagName), 'SECTION')
  assert.equal(await panel.getAttribute('class'), 'panel example-panel')
  const input = panel.getByLabel('Email')
  assert.equal(await input.getAttribute('type'), 'email')
  await page.getByText('Email', { exact: true }).click()
  assert.equal(await input.evaluate(e => document.activeElement === e), true)
  await input.fill('invalid')
  assert.equal(await input.evaluate(e => e.validity.typeMismatch), true)
  assert.equal(await input.getAttribute('class'), 'shared-labelled-input example-input')
  await page.setViewportSize({width:390,height:844})
  assert.ok((await input.boundingBox()).height >= 44, 'Standalone labelled input is touch-ready')
  assert.equal(await panel.getByRole('status').textContent(), 'Saving')
  assert.equal(await panel.getByRole('alert').textContent(), 'Could not save')
  assert.deepEqual(requests, [])
})


test('MUI controls expose a durable keyboard focus ring on desktop', { timeout: 20_000 }, async (t) => {
  const { page, requests } = await mount(t, 'mui-focus')
  const button = page.getByRole('button', { name: 'Open workflow' })
  await button.waitFor()
  await page.keyboard.press('Tab')
  const focus = await button.evaluate(element => {
    const style = getComputedStyle(element)
    return { focused: element === document.activeElement, focusVisible: element.matches(':focus-visible'),
      outlineStyle: style.outlineStyle, outlineWidth: parseFloat(style.outlineWidth), outlineColor: style.outlineColor, expectedColor: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() }
  })
  assert.equal(focus.focused, true)
  assert.equal(focus.focusVisible, true)
  assert.equal(focus.outlineStyle, 'solid')
  assert.ok(focus.outlineWidth >= 2)
  const hex = focus.expectedColor.slice(1)
  const rgb = [0, 2, 4].map(offset => parseInt(hex.slice(offset, offset + 2), 16)).join(', ')
  assert.equal(focus.outlineColor, 'rgb(' + rgb + ')')
  assert.deepEqual(requests, [])
})

test('FE-2.1 shared chain preserves duplicate operation order and file action slots', async t => {
  const { page, requests } = await mount(t, 'shared-chain-file')
  const chain = page.getByRole('img', {name:'Operations: validate, filter, filter, transform, resize, validate, filter, export'})
  await chain.waitFor()
  assert.equal(await chain.getByText('+3').count(),1)
  assert.equal(await page.getByRole('img').count(),1,'Decorative operation and file icons introduce no extra accessible image')
  assert.deepEqual(await chain.locator('.shared-operation-icon').evaluateAll(elements=>elements.map(element=>element.dataset.operation)),['validate','filter','filter','filter','export'])
  assert.equal(await chain.locator('.shared-step-connector').count(),5)
  const filter = chain.locator('[data-operation=filter]').first()
  const colors = await filter.evaluate(element=>({foreground:getComputedStyle(element).color, background:getComputedStyle(element).backgroundColor, hidden:element.getAttribute('aria-hidden')}))
  assert.notEqual(colors.background,'rgba(0, 0, 0, 0)','Operation tile has a visible tint')
  assert.notEqual(colors.foreground,colors.background)
  assert.equal(colors.hidden,'true')
  assert.deepEqual(await page.getByRole('list',{name:'Workflow steps'}).getByRole('listitem').allTextContents(),
    ['validate','filter','filter','transform','resize','validate','filter','export'])
  await page.getByText('sample.csv',{exact:true}).waitFor()
  assert.equal(await page.getByRole('button',{name:'Download sample'}).count(),1)
  assert.equal(await page.getByRole('status').textContent(),'Available')
  const file = page.locator('.shared-file-card').filter({hasText:'sample.csv'})
  assert.equal(await file.locator('.shared-file-icon').getAttribute('aria-hidden'),'true')
  assert.equal(await page.locator('.shared-file-card').filter({hasText:'legacy.csv'}).locator('.shared-file-icon').count(),0)
  assert.equal(await page.locator('.shared-file-card').filter({hasText:'legacy.csv'}).locator('.muted').textContent(),'0')
  assert.deepEqual(requests,[])
})

test('FE-2.1 anchored panel and mobile sheet close by Escape/backdrop and restore focus', {timeout: 30_000}, async t => {
  const { page, requests } = await mount(t, 'adaptive-panel')
  const trigger = page.getByRole('button',{name:'Settings'})
  await trigger.waitFor()
  for (const width of [1440,690,689,390]) {
    await page.setViewportSize({width,height:844})
    await trigger.focus()
    await page.keyboard.press('Enter')
    const panel = page.getByRole('dialog',{name:'Operation settings'})
    await panel.waitFor()
    const box = await panel.boundingBox()
    assert.ok(box.width <= width)
    if (width < 690) {
      assert.ok(Math.abs(box.y+box.height-844)<3,'Phone panel is a bottom sheet')
      assert.ok(await panel.evaluate(element=>element.classList.contains('shared-adaptive-panel--sheet')))
    }
    else assert.ok(box.y>=0&&box.y+box.height<844,'Desktop panel stays inside viewport')
    await page.keyboard.press('Escape')
    await panel.waitFor({state:'hidden'})
    await page.waitForFunction(element=>document.activeElement===element,await trigger.elementHandle())
    await trigger.click()
    await panel.waitFor()
    await page.mouse.click(width-2, 2)
    await panel.waitFor({state:'hidden'})
    await page.waitForFunction(element=>document.activeElement===element,await trigger.elementHandle())
  }
  assert.deepEqual(requests,[])
})
