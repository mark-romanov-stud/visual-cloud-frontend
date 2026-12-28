import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
const fixture = JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json', import.meta.url), 'utf8')).scenarios.find(item => item.id === 'session-active').response
const user = { id: '54f00000-0000-4000-8000-000000000001', username: 'fixture_owner', email: 'owner@example.invalid' }
const session = { user, capabilities: { ...fixture.capabilities, profile_editing: true } }
const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' }
const apiError = (code, message = code) => ({ error: { code, message, field_errors: [] } })
let browser
before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

function fakeServer(initial = session) {
  const state = structuredClone(initial)
  const writes = [], timeline = []
  let beforeWrite, beforeRead
  function apply(patch) {
    for (const [field, value] of Object.entries(patch)) {
      if (value === null) delete state.user[field]
      else state.user[field] = value
    }
    return structuredClone(state)
  }
  async function routeApi(route) {
    const req = route.request(), path = new URL(req.url()).pathname
    const reply = (answer) => route.fulfill({ ...answer, headers: { ...cors, ...answer.headers } })
    if (req.method() === 'OPTIONS') return reply({ status: 204 })
    if (path.endsWith('/auth/session')) {
      timeline.push('GET')
      const answer = await beforeRead?.(route, state)
      if (answer !== undefined) return reply(answer)
      return reply({ json: state })
    }
    if (path.endsWith('/auth/profile')) {
      const patch = req.postDataJSON()
      writes.push(patch)
      timeline.push('POST')
      if (beforeWrite) {
        const answer = await beforeWrite(route, patch, apply)
        if (answer === null) return
        if (answer !== undefined) return reply(answer)
      }
      return reply({ json: apply(patch) })
    }
    if (path.endsWith('/auth/registration')) return reply({ json: { enabled: false } })
    if (path.endsWith('/workflows')) return reply({ json: { items: [], next_cursor: null } })
    return reply({ status: 404, json: apiError('RESOURCE_UNAVAILABLE') })
  }
  return { writes, timeline, routeApi, apply,
    write(handler) { beforeWrite = handler }, read(handler) { beforeRead = handler } }
}

async function open(t, server, viewport = { width: 1440, height: 900 }) {
  const page = await browser.newPage({ viewport, colorScheme: 'light' }); t.after(() => page.close())
  await page.route('**/api/v1/**', server.routeApi)
  await page.goto(origin + '/workflows')
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
  return page
}
async function dialog(page) {
  await page.getByRole('button', { name: 'Profile', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Profile', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Profile', exact: true })
  await modal.waitFor()
  return modal
}
async function save(modal) {
  await modal.getByRole('button', { name: 'Save changes', exact: true }).click()
}
async function closed(modal) { await modal.waitFor({ state: 'hidden' }) }
async function navName(page, name) {
  assert.equal(await page.locator('.account-name').getAttribute('title'), name)
}
async function avatarColor(page) {
  return page.locator('.account-trigger .avatar').evaluate(node => getComputedStyle(node).backgroundColor)
}

test('legacy profile is read-only and defaults to violet without any mutation', async t => {
  const initial = structuredClone(session)
  delete initial.capabilities.profile_editing
  const server = fakeServer(initial), page = await open(t, server)
  const modal = await dialog(page)
  assert.equal(await modal.getByText(user.email, { exact: true }).count(), 1)
  assert.equal(await modal.getByText('@' + user.username, { exact: true }).count(), 1)
  assert.equal(await modal.getByRole('textbox').count(), 0)
  assert.equal(await modal.getByRole('button', { name: 'Save changes' }).count(), 0)
  assert.equal(await avatarColor(page), 'rgb(227, 220, 255)')
  await modal.getByRole('button', { name: 'Close', exact: true }).click()
  await closed(modal)
  await page.getByRole('button', { name: 'Profile', exact: true }).click()
  assert.equal(await page.getByRole('menuitem', { name: /Switch to .*theme/ }).count(),0)
  await page.getByRole('menuitem',{name:'Profile',exact:true}).click()
  const appearance=page.getByRole('dialog',{name:'Profile',exact:true})
  await appearance.getByRole('radio',{name:'Dark',exact:true}).check()
  await save(appearance);await closed(appearance)
  assert.equal(await avatarColor(page), 'rgb(64, 54, 85)')
  assert.deepEqual(server.writes, [])
})

test('separate devices send only changed profile fields and replace the whole session', async t => {
  const server = fakeServer({ ...session, user: { ...user, display_name: 'Original', avatar_color: 'mint' } })
  const a = await open(t, server), b = await open(t, server, { width: 390, height: 844 })
  const first = await dialog(a), second = await dialog(b)
  await first.getByLabel('Display name', { exact: true }).fill('New name')
  await second.getByRole('radio', { name: /^blue$/i }).check()
  await save(first); await closed(first)
  await navName(a, 'New name')
  await save(second); await closed(second)
  await navName(b, 'New name')
  assert.deepEqual(server.writes, [{ display_name: 'New name' }, { avatar_color: 'blue' }])
  assert.equal(await avatarColor(b), 'rgb(213, 233, 255)')
  await a.reload()
  const modal = await dialog(a)
  assert.equal(await modal.getByLabel('Display name', { exact: true }).inputValue(), 'New name')
  assert.equal(await modal.getByRole('radio', { name: /^blue$/i }).isChecked(), true)
  await modal.getByRole('button', { name: 'Reset display name', exact: true }).click()
  await save(modal); await closed(modal)
  assert.deepEqual(server.writes.at(-1), { display_name: null })
  await navName(a, user.username)
  assert.equal(await avatarColor(a), 'rgb(213, 233, 255)')
  const last = await dialog(a)
  await last.getByRole('button', { name: 'Reset avatar color', exact: true }).click()
  await save(last); await closed(last)
  assert.deepEqual(server.writes.at(-1), { avatar_color: null })
  assert.equal(await avatarColor(a), 'rgb(227, 220, 255)')
})

test('mobile profile has reachable form controls, cancellation and draft validation', async t => {
  const server = fakeServer(), page = await open(t, server, { width: 320, height: 700 })
  let modal = await dialog(page)
  await modal.getByLabel('Display name', { exact: true }).fill(' ')
  assert.equal(await modal.getByRole('button', { name: 'Save changes' }).isDisabled(), true)
  await modal.getByText('Enter a single-line name', { exact: false }).waitFor()
  await modal.getByLabel('Display name', { exact: true }).fill('Mobile name')
  await modal.getByRole('radio', { name: /^rose$/i }).check()
  assert.equal(await modal.getByRole('button', { name: 'Save changes' }).isEnabled(), true)
  assert.ok(await modal.evaluate(node => node.scrollWidth <= node.clientWidth + 1))
  const dimensions = await modal.locator('.profile-swatch').evaluateAll(nodes => nodes.map(node => {
    const rect = node.getBoundingClientRect(); return [rect.width, rect.height]
  }))
  assert.ok(dimensions.every(([w, h]) => w >= 44 && h >= 44))
  await modal.getByRole('button', { name: 'Cancel', exact: true }).click()
  await closed(modal)
  assert.deepEqual(server.writes, [])
  modal = await dialog(page)
  assert.equal(await modal.getByLabel('Display name', { exact: true }).inputValue(), '')
  assert.ok(await modal.getByRole('radio', { name: /^violet$/i }).isChecked())
})

test('400 and 403 preserve local edits; 401 expires the account', async t => {
  const server = fakeServer(), page = await open(t, server)
  const modal = await dialog(page)
  await modal.getByLabel('Display name', { exact: true }).fill('Retained draft')
  server.write(() => ({ status: 400, json: apiError('INVALID_REQUEST', 'Invalid display name') }))
  await save(modal)
  await modal.getByRole('alert').filter({ hasText: 'Invalid display name' }).waitFor()
  assert.equal(await modal.getByLabel('Display name', { exact: true }).inputValue(), 'Retained draft')
  server.write(() => ({ status: 403, json: apiError('ORIGIN_FORBIDDEN') }))
  await save(modal)
  await modal.getByRole('alert').filter({ hasText: 'The service does not allow this origin' }).waitFor()
  assert.equal(await modal.getByLabel('Display name', { exact: true }).inputValue(), 'Retained draft')
  server.write(() => ({ status: 401, json: apiError('AUTH_REQUIRED') }))
  await save(modal)
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(await page.locator('.account-name').count(), 0)
})

test('lost response checks the authoritative session without replaying POST', async t => {
  const server = fakeServer(), page = await open(t, server)
  const modal = await dialog(page)
  await modal.getByLabel('Display name', { exact: true }).fill('Confirmed by read')
  server.write(async (route, patch, apply) => { apply(patch); await route.abort(); return null })
  await save(modal)
  await closed(modal)
  await navName(page, 'Confirmed by read')
  assert.deepEqual(server.timeline, ['GET', 'POST', 'GET'])
})

test('failed reconciliation blocks write retry until a fresh session has been read', async t => {
  const server = fakeServer(), page = await open(t, server)
  const modal = await dialog(page)
  await modal.getByLabel('Display name', { exact: true }).fill('Retry explicitly')
  server.write(async route => { await route.abort(); return null })
  server.read(() => ({ status: 503, json: apiError('SERVICE_UNAVAILABLE') }))
  await save(modal)
  await modal.getByRole('alert').filter({ hasText: 'Could not confirm the previous save' }).waitFor()
  assert.equal(server.writes.length, 1)
  server.read(undefined)
  server.apply({ avatar_color: 'amber' })
  await save(modal)
  await modal.getByRole('alert').filter({ hasText: 'The previous save could not be confirmed' }).waitFor()
  assert.equal(server.writes.length, 1)
  assert.equal(await modal.getByLabel('Display name', { exact: true }).inputValue(), 'Retry explicitly')
  assert.ok(await modal.getByRole('radio', { name: /^amber$/i }).isChecked())
  server.write(undefined)
  await save(modal)
  await closed(modal)
  assert.deepEqual(server.writes, [{ display_name: 'Retry explicitly' }, { display_name: 'Retry explicitly' }])
  await navName(page, 'Retry explicitly')
  assert.equal(await avatarColor(page), 'rgb(255, 235, 206)')
})

test('foreign account update response never replaces the current profile', async t => {
  const server = fakeServer(), page = await open(t, server)
  const modal = await dialog(page)
  await modal.getByLabel('Display name', { exact: true }).fill('Attempt')
  server.write(() => ({ json: { ...session, user: { ...user, id: 'foreign-user', display_name: 'Foreign account' } } }))
  await save(modal)
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(await page.getByText('Foreign account', { exact: true }).count(), 0)
})


test('Profile appearance previews across the workspace, rolls back and saves only committed local preferences', async t => {
  const server = fakeServer({...session,capabilities:{...session.capabilities,workflow_management:true}}), page = await open(t, server)
  const theme = value => page.waitForFunction(mode=>document.documentElement.dataset.theme===mode,value)
  const storage = () => page.evaluate(()=>localStorage.getItem('vcp.theme'))
  const appearance = modal => modal.getByRole('group', {name:'Appearance'})
  const requests=[]
  page.on('request',request=>{if(new URL(request.url()).pathname.includes('/api/v1/'))requests.push(request.url())})
  const search=page.getByRole('searchbox',{name:'Search workflows'})
  await search.fill('preserved query')
  await page.getByText('No matching workflows.',{exact:true}).waitFor()
  const beforePreview=requests.length
  let modal = await dialog(page)
  assert.ok(await appearance(modal).getByRole('radio', {name:'System',exact:true}).isChecked())
  await theme('light')
  await appearance(modal).getByRole('radio',{name:'Dark',exact:true}).check()
  await theme('dark')
  assert.equal(await storage(),'system')
  await modal.getByRole('button',{name:'Cancel',exact:true}).click()
  await closed(modal); await theme('light')
  assert.equal(await storage(),'system')
  assert.equal(await search.inputValue(),'preserved query')
  assert.equal(new URL(page.url()).pathname,'/workflows')
  modal = await dialog(page)
  await appearance(modal).getByRole('radio',{name:'Dark',exact:true}).check()
  await theme('dark')
  await save(modal); await closed(modal)
  await theme('dark')
  assert.equal(await storage(),'dark')
  assert.equal(requests.length,beforePreview,'theme-only preview, cancel and save must not reissue API requests')
  await page.reload(); await page.getByRole('heading',{name:'My workflows'}).waitFor()
  await theme('dark')
  modal = await dialog(page)
  assert.ok(await appearance(modal).getByRole('radio',{name:'Dark',exact:true}).isChecked())
  await appearance(modal).getByRole('radio',{name:'System',exact:true}).check()
  await theme('light')
  await page.emulateMedia({colorScheme:'dark'}); await theme('dark')
  await page.emulateMedia({colorScheme:'light'}); await theme('light')
  assert.equal(await storage(),'dark')
  await page.keyboard.press('Escape'); await closed(modal); await theme('dark')
  modal = await dialog(page)
  await appearance(modal).getByRole('radio',{name:'System',exact:true}).check()
  await theme('light')
  await modal.getByRole('button',{name:'Close dialog',exact:true}).click(); await closed(modal); await theme('dark')
  modal = await dialog(page)
  await appearance(modal).getByRole('radio',{name:'System',exact:true}).check()
  await theme('light')
  await save(modal); await closed(modal)
  await theme('light')
  assert.equal(await storage(),'system')
  await page.emulateMedia({colorScheme:'dark'}); await theme('dark')
  await page.emulateMedia({colorScheme:'light'}); await theme('light')
  assert.deepEqual(server.writes,[])
})

test('Mobile appearance preview with blocked storage rolls back and preserves partial profile edits until confirmed',async t=>{
  const server=fakeServer(),page=await browser.newPage({viewport:{width:390,height:844},colorScheme:'dark',hasTouch:true})
  t.after(()=>page.close())
  await page.addInitScript(()=>{
    const originalGet=Storage.prototype.getItem, originalSet=Storage.prototype.setItem
    Storage.prototype.getItem=function(key){if(key==='vcp.theme')throw new DOMException('Storage blocked','SecurityError');return originalGet.call(this,key)}
    Storage.prototype.setItem=function(key,value){if(key==='vcp.theme')throw new DOMException('Storage blocked','SecurityError');return originalSet.call(this,key,value)}
  })
  await page.route('**/api/v1/**',server.routeApi)
  await page.goto(origin+'/workflows')
  await page.getByRole('heading',{name:'My workflows'}).waitFor()
  const theme=value=>page.waitForFunction(mode=>document.documentElement.dataset.theme===mode,value)
  await theme('dark')
  let modal=await dialog(page)
  const input=modal.getByLabel('Display name',{exact:true})
  await input.fill('Mobile draft')
  await modal.getByRole('radio',{name:'Light',exact:true}).check()
  await theme('light')
  assert.equal(await input.inputValue(),'Mobile draft')
  server.write(()=>({status:403,json:apiError('ORIGIN_FORBIDDEN')}))
  await save(modal)
  await modal.getByRole('alert').getByText(/The service does not allow this origin\. Your edits are preserved\./).waitFor()
  assert.equal(await input.inputValue(),'Mobile draft')
  await theme('light')
  assert.deepEqual(server.writes,[{display_name:'Mobile draft'}])
  await modal.getByRole('button',{name:'Close dialog',exact:true}).click();await closed(modal);await theme('dark')
  modal=await dialog(page)
  assert.equal(await input.inputValue(),'')
  await modal.getByRole('radio',{name:'Light',exact:true}).check(); await theme('light')
  await save(modal);await closed(modal);await theme('light')
  // Inaccessible storage does not prevent an in-memory preference for this session.
  modal=await dialog(page)
  assert.ok(await modal.getByRole('radio',{name:'Light',exact:true}).isChecked())
  await modal.getByRole('radio',{name:'Dark',exact:true}).check();await theme('dark')
  await modal.getByRole('button',{name:'Cancel',exact:true}).click();await closed(modal);await theme('light')
  assert.deepEqual(server.writes,[{display_name:'Mobile draft'}])
  server.write(undefined)
  modal=await dialog(page)
  await input.fill('Confirmed mobile name')
  await modal.getByRole('radio',{name:'Dark',exact:true}).check();await theme('dark')
  await save(modal);await closed(modal);await theme('dark')
  await navName(page,'Confirmed mobile name')
  modal=await dialog(page)
  assert.ok(await modal.getByRole('radio',{name:'Dark',exact:true}).isChecked())
  assert.equal(await input.inputValue(),'Confirmed mobile name')
  await modal.getByRole('button',{name:'Close dialog',exact:true}).click();await closed(modal)
  assert.deepEqual(server.writes,[{display_name:'Mobile draft'},{display_name:'Confirmed mobile name'}])
})

test('Native mobile profile closes by Escape and logs out through the workspace callback', async t => {
  const server = fakeServer(), page = await open(t,server,{width:390,height:844})
  const trigger = page.getByRole('button',{name:'Profile',exact:true})
  let modal = await dialog(page)
  await page.keyboard.press('Escape'); await closed(modal)
  assert.ok(await trigger.evaluate(element=>element===document.activeElement))
  modal = await dialog(page)
  let logouts=0
  await page.route('**/api/v1/auth/logout',route=>{logouts++;return route.fulfill({status:204,headers:cors})})
  await modal.getByRole('button',{name:'Log out',exact:true}).click()
  await page.getByRole('heading',{name:'Welcome back',exact:true}).waitFor()
  assert.equal(logouts,1)
  assert.deepEqual(server.writes,[])
})

test('Profile write cooldown does not block saving an appearance-only local preference', async t => {
  const server = fakeServer(), page = await open(t, server)
  const modal = await dialog(page)
  const input = modal.getByLabel('Display name', { exact: true })
  await input.fill('Temporary edit')
  server.write(() => ({ status: 429, json: apiError('RATE_LIMITED'), headers: { 'Retry-After': '60', 'Access-Control-Expose-Headers': 'Retry-After' } }))
  await save(modal)
  await modal.getByRole('alert').filter({ hasText: 'Too many attempts' }).waitFor()
  await modal.getByRole('button', { name: 'Save changes', exact: true }).waitFor()
  assert.ok(await modal.getByRole('button', { name: 'Save changes', exact: true }).isDisabled())
  await modal.getByRole('button', { name: 'Reset display name', exact: true }).click()
  await modal.getByRole('radio', { name: 'Dark', exact: true }).check()
  await save(modal)
  await closed(modal)
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  assert.deepEqual(server.writes, [{ display_name: 'Temporary edit' }])
})
