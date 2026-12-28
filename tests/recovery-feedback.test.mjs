import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_MOCK_PARITY_URL ?? process.env.VCP_HTTP_TEST_URL ?? process.env.VCP_TEST_URL
if (origin && !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname)) throw Error('A loopback mock-parity URL is required')
const fixtures = JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json', import.meta.url), 'utf8'))
const scenario = id => structuredClone(fixtures.scenarios.find(item => item.id === id).response)
const output = new URL('../test-results/loading-errors/recovery/', import.meta.url)
const button = (page, name) => page.getByRole('button', { name, exact: true })
const failure = { error: { code: 'SERVICE_UNAVAILABLE', message: 'Unavailable', field_errors: [], retryable: true } }
async function open(t, options = {}) {
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block', ...options })
  const external = [], errors = []
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) { external.push(url.origin); return route.abort() }
    return route.continue()
  })
  const page = await context.newPage(); page.setDefaultTimeout(12_000)
  page.on('pageerror', error => errors.push(String(error)))
  t.after(() => { assert.deepEqual(external, [], 'No external browser requests'); assert.deepEqual(errors, [], 'No browser exceptions') })
  await page.goto(origin + '/login')
  await button(page, 'Fill demo data').click(); await button(page, 'Sign in').click()
  await button(page, 'Open CSV price processing').waitFor()
  await mkdir(output, { recursive: true })
  return page
}
async function capture(page, name) {
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'No root overflow')
  await page.screenshot({ path: new URL(name + '.png', output).pathname, fullPage: true, animations: 'disabled' })
}
async function newDraft(page) {
  await page.goto(origin + '/workflows/new')
  const title = 'Recovery check ' + randomUUID().slice(0, 8)
  await page.getByLabel('Workflow name', { exact: true }).fill(title)
  await button(page, 'Add first node').press('Enter')
  await page.getByRole('menuitem', { name: 'Add Validate block', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Block settings', exact: true })
  await settings.waitFor(); await settings.getByRole('button', { name: 'Done', exact: true }).click()
  await settings.waitFor({ state: 'hidden' })
  return title
}

test('Lost Save response preserves draft, announces receipt reconciliation and never replays a committed save', { skip: !origin, timeout: 45_000 }, async t => {
  const page = await open(t)
  const title = await newDraft(page)
  const posts = [], lookups = []
  const gate = Promise.withResolvers(); t.after(() => gate.resolve())
  let available = false
  await page.route('**/api/v1/workflows', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    posts.push(route.request().postDataJSON())
    const response = await route.fetch(); assert.equal(response.status(), 201)
    return route.abort()
  })
  await page.route('**/api/v1/workflow-saves/*', async route => {
    lookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    if (available) return route.continue()
    await gate.promise
    return route.fulfill({ status: 503, json: failure })
  })
  const createBounds = await button(page, 'Create').boundingBox()
  await button(page, 'Create').click()
  await page.getByRole('status').getByText('Checking whether the save completed…', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('Workflow name', { exact: true }).inputValue(), title)
  assert.equal(await button(page, 'Saving…').locator('.shared-pending-indicator').count(), 1)
  assert.deepEqual(await button(page, 'Saving…').boundingBox(), createBounds, 'Pending Save preserves the action geometry')
  await capture(page, 'save-checking-receipt-desktop-dark')
  gate.resolve()
  await page.getByRole('alert').getByText('The save could not be confirmed. Your edits are here. Save again to check its status.', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('Workflow name', { exact: true }).inputValue(), title)
  assert.equal(posts.length, 1)
  await capture(page, 'save-uncertain-desktop-dark')
  available = true
  await button(page, 'Create').click(); await page.waitForURL('**/workflows')
  assert.equal(posts.length, 1, 'Committed save recovered by receipt without another POST')
  assert.deepEqual(lookups, [posts[0].request_key, posts[0].request_key])
  const records = await (await page.request.get(origin + '/api/v1/workflows?q=' + encodeURIComponent(title))).json()
  assert.equal(records.items.filter(item => item.name === title).length, 1)
})

test('Lost Launch response only permits exact same-key retry after authoritative missing receipt', { skip: !origin, timeout: 45_000 }, async t => {
  const page = await open(t, { viewport: { width: 390, height: 844 }, colorScheme: 'light', hasTouch: true })
  await button(page, 'Open CSV price processing').click()
  await button(page, 'Use sample CSV').click()
  await page.getByText('Approximate whole-workflow estimate', { exact: true }).waitFor()
  const posts = [], lookups = []
  const gate = Promise.withResolvers(); t.after(() => gate.resolve())
  let held = true
  await page.route('**/api/v1/runs', route => {
    posts.push(route.request().postDataJSON())
    return posts.length === 1 ? route.abort() : route.continue()
  })
  await page.route('**/api/v1/workflow-versions/*/runs/by-request/*', async route => {
    lookups.push(new URL(route.request().url()).pathname.split('/').at(-1))
    if (held) await gate.promise
    return route.continue()
  })
  await button(page, 'Run workflow').click()
  await page.getByRole('status').getByText('Checking whether the run started…', { exact: true }).waitFor()
  assert.equal(await button(page, 'Run workflow').isDisabled(), true)
  assert.equal(await button(page, 'Run workflow').locator('.shared-pending-indicator').count(), 1)
  await capture(page, 'launch-checking-receipt-phone-light')
  gate.resolve(); held = false
  await button(page, 'Retry the same request').waitFor()
  assert.equal(posts.length, 1)
  assert.equal(await page.getByText('sample.csv', { exact: true }).count(), 1)
  await capture(page, 'launch-safe-retry-phone-light')
  await button(page, 'Retry the same request').click()
  await page.waitForURL(/\/runs\/[a-f\d-]+$/)
  assert.equal(posts.length, 2)
  assert.deepEqual(posts[1], posts[0], 'Only the immutable payload with its original key is replayed')
  assert.ok(lookups.length >= 2)
  assert.ok(lookups.every(key => key === posts[0].request_key))
  await page.getByRole('status', { name: 'Run status' }).getByText('Completed', { exact: true }).waitFor({ timeout: 30_000 })
  await capture(page, 'launch-recovered-result-phone-light')
  await writeFile(new URL('launch-key-evidence.json', output), JSON.stringify({ postCount: posts.length, samePayload: JSON.stringify(posts[0]) === JSON.stringify(posts[1]), lookups: lookups.length }, null, 2))
})

async function streams(page) {
  await page.addInitScript(() => {
    window.feedbackStreams = []
    window.EventSource = class extends EventTarget {
      constructor(url) { super(); this.url = String(url); this.readyState = 0; window.feedbackStreams.push(this) }
      close() { this.readyState = 2 }
      open() { this.readyState = 1; this.onopen?.(new Event('open')) }
      interrupt() { this.readyState = 2; this.onerror?.(new Event('error')) }
      frame(snapshot) { this.dispatchEvent(new MessageEvent('run_snapshot', { data: JSON.stringify(snapshot), lastEventId: String(snapshot.revision) })) }
    }
  })
}
const waitRevision = (page, revision) => page.waitForFunction(revision => document.querySelector('.run-page[data-revision]')?.dataset.revision === String(revision), revision)

test('SSE disconnect retains graph and revision, reconnects at the cursor and ends only on authoritative terminal snapshot', { skip: !origin, timeout: 45_000 }, async t => {
  const page = await open(t, { viewport: { width: 834, height: 1194 }, colorScheme: 'dark' })
  await streams(page)
  const initial = scenario('run-running')
  const completed = scenario('run-completed')
  completed.run.id = initial.run.id; completed.revision = initial.revision + 1
  let latest = initial
  await page.route('**/api/v1/runs/' + initial.run.id, route => route.fulfill({ json: latest }))
  await page.goto(origin + '/runs/' + initial.run.id); await waitRevision(page, initial.revision)
  await page.waitForFunction(() => window.feedbackStreams.length === 1)
  const before = await page.locator('.run-step-chain').textContent()
  const activityBefore = await page.locator('.run-progress-card').boundingBox()
  await page.evaluate(() => { window.feedbackStreams[0].open(); window.feedbackStreams[0].interrupt() })
  await page.getByText(/Connection interrupted\. Last observed/).waitFor()
  assert.equal(await page.locator('.run-page').getAttribute('data-revision'), String(initial.revision))
  assert.equal(await page.locator('.run-step-chain').textContent(), before)
  assert.deepEqual(await page.locator('.run-progress-card').boundingBox(), activityBefore, 'The reconnect warning uses reserved space without shifting the activity card')
  assert.equal(await page.getByRole('status', { name: 'Run status' }).getByText('Running', { exact: true }).count(), 1)
  await capture(page, 'sse-disconnected-tablet-dark')
  await page.waitForFunction(revision => window.feedbackStreams.length === 2 && window.feedbackStreams[1].url.endsWith('after_revision=' + revision), initial.revision)
  await page.evaluate(() => window.feedbackStreams[1].open())
  assert.equal(await page.locator('.run-page').getAttribute('data-revision'), String(initial.revision), 'Transport open is not an authoritative new result')
  latest = completed
  await page.evaluate(snapshot => window.feedbackStreams[1].frame(snapshot), completed)
  await waitRevision(page, completed.revision)
  await page.getByRole('status', { name: 'Run status' }).getByText('Completed', { exact: true }).waitFor()
  assert.equal(await page.getByText(/Connection interrupted\. Last observed/).count(), 0)
  assert.equal(await page.evaluate(() => window.feedbackStreams[1].readyState), 2)
  await capture(page, 'sse-authoritative-terminal-tablet-dark')
})


function relativeLuminance(color) {
  const rgb=color.match(/\d+(?:\.\d+)?/g).slice(0,3).map(Number).map(value=>{value/=255;return value<=.04045?value/12.92:((value+.055)/1.055)**2.4})
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]
}
function contrast(a,b) {const x=relativeLuminance(a),y=relativeLuminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}

test('Pending Save preserves responsive action bounds and exposes readable disabled progress in both themes', {skip:!origin,timeout:90_000},async t=>{
  const results=[]
  for(const colorScheme of ['dark','light'])for(const [width,height] of [[320,568],[390,844],[834,1194]]){
    const page=await open(t,{viewport:{width,height},colorScheme,hasTouch:true})
    const gate=Promise.withResolvers();t.after(()=>gate.resolve())
    try{
      await button(page,'Edit CSV price processing').click()
      await page.getByRole('button',{name:/^(Configure Filter|Edit Filter, step 2)$/i}).click()
      const settings=page.getByRole('dialog');await settings.getByLabel('Value',{exact:true}).fill('12')
      await settings.getByRole('button',{name:'Done',exact:true}).click();await settings.waitFor({state:'hidden'})
      const save=button(page,'Save');await save.waitFor();const before=await save.boundingBox()
      await page.route('**/api/v1/workflows/*/versions',async route=>{
        if(route.request().method()!=='POST')return route.fallback()
        await gate.promise;return route.abort().catch(()=>{})
      })
      await save.click();const pending=button(page,'Saving…');await pending.waitFor();const after=await pending.boundingBox()
      assert.deepEqual(after,before,'Pending Save remains in exactly the same place')
      assert.ok(after.width>=44&&after.height>=44)
      assert.equal(await pending.isDisabled(),true);assert.equal(await pending.getAttribute('aria-busy'),'true')
      const colors=await pending.evaluate(el=>{const style=getComputedStyle(el),spinner=getComputedStyle(el.querySelector('.shared-pending-indicator'));return {color:style.color,background:style.backgroundColor,opacity:style.opacity,spinner:spinner.borderTopColor}})
      assert.equal(colors.opacity,'1');assert.equal(colors.spinner,colors.color)
      const ratio=contrast(colors.color,colors.background);assert.ok(ratio>=4.5,`Pending Save contrast ${ratio}:1 (${JSON.stringify(colors)})`)
      await capture(page,`save-pending-${width}-${colorScheme}`)
      results.push({width,height,theme:colorScheme,before,after,contrast:ratio,colors})
    }finally{gate.resolve();await page.close()}
  }
  await writeFile(new URL('save-responsive-geometry-and-contrast.json',output),JSON.stringify(results,null,2))
})
