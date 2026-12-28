import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5173'
const endpoints = {
  session: origin + '/api/v1/auth/session',
  login: origin + '/api/v1/auth/login',
  logout: origin + '/api/v1/auth/logout',
}
const fixtures = JSON.parse(await readFile(new URL(
  '../fixtures/ui-scenarios.json', import.meta.url,
), 'utf8'))
const sessionFixture = fixtures.scenarios.find(scenario => scenario.id === 'session-active').response
const running = fixtures.scenarios.find(scenario => scenario.id === 'run-running').response
let browser

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
})

after(async () => {
  await browser?.close()
})

function expectResponse(page, url, method) {
  return page.waitForResponse(response => response.url() === url && response.request().method() === method)
}

async function openPage(t) {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  return page
}

async function submitLogin(page, password = 'demo-password') {
  await page.getByLabel('Email').fill(sessionFixture.user.email)
  await page.getByLabel('Password').fill(password)
  const response = expectResponse(page, endpoints.login, 'POST')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  return response
}

test('A01 · protected return, safe credentials error, reload and confirmed logout', async t => {
  const page = await openPage(t)
  const protectedUrl = origin + '/workflows/new'
  const session = expectResponse(page, endpoints.session, 'GET')
  await page.goto(protectedUrl)
  assert.equal((await session).status(), 401)
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(page.url(), protectedUrl)
  assert.equal(await page.getByRole('navigation', { name: 'Workspace' }).count(), 0)

  assert.equal((await submitLogin(page, 'invalid-test-password')).status(), 401)
  const error = page.getByRole('alert')
  await error.waitFor()
  assert.equal(await error.textContent(), 'Email or password is incorrect.')
  assert.equal(await page.getByLabel('Password').getAttribute('aria-invalid'), 'true')

  const accepted = await submitLogin(page)
  assert.equal(accepted.status(), 200)
  assert.deepEqual(await accepted.json(), sessionFixture)
  await page.getByRole('heading', { name: 'New workflow' }).waitFor()
  assert.equal(page.url(), protectedUrl)

  const restored = expectResponse(page, endpoints.session, 'GET')
  await page.reload()
  assert.equal((await restored).status(), 200)
  await page.getByRole('heading', { name: 'New workflow' }).waitFor()
  assert.equal(page.url(), protectedUrl)

  await page.getByLabel('Workflow name').fill('Unsaved A01 draft')
  const back=page.getByRole('button',{name:'Workflows',exact:true})
  assert.equal(await page.getByRole('button',{name:'Workspace menu'}).count(),0)
  await back.click()
  const confirmation = page.getByRole('dialog', { name: 'Discard unsaved changes?' })
  await confirmation.getByRole('button', { name: 'Keep editing' }).click()
  await confirmation.waitFor({state:'hidden'})
  assert.equal(await page.getByLabel('Workflow name').inputValue(), 'Unsaved A01 draft')
  assert.equal(page.url(), protectedUrl)

  await back.focus();await page.keyboard.press('Enter')
  await confirmation.getByRole('button', { name: 'Discard changes' }).click()
  await page.waitForURL(origin+'/workflows')
  const logout = expectResponse(page, endpoints.logout, 'POST')
  await page.getByRole('button',{name:'Profile',exact:true}).click()
  await page.getByRole('menuitem',{name:'Log out',exact:true}).click()
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal((await logout).status(), 204)
  assert.equal(page.url(), origin + '/login')
  assert.equal(await page.getByLabel('Workflow name').count(), 0)
  assert.equal((await page.request.get(endpoints.session)).status(), 401)

  assert.equal((await submitLogin(page)).status(), 200)
  await page.waitForURL(origin + '/workflows')
  await page.getByRole('navigation', { name: 'Workspace' }).waitFor()
  assert.equal(await page.getByText('Unsaved A01 draft', { exact: true }).count(), 0)
})

for (const endSession of ['logout', 'expired']) {
  test('A01 · ' + endSession + ' clears protected run and closes its stream', async t => {
    const page = await openPage(t)
    const runUrl = origin + '/runs/' + running.run.id
    const snapshotUrl = origin + '/api/v1/runs/' + running.run.id
    const releaseStream = Promise.withResolvers()
    t.after(() => releaseStream.resolve())
    let expires = false
    await page.addInitScript(() => {
      const NativeEventSource = window.EventSource
      window.a01Streams = []
      window.EventSource = class extends NativeEventSource {
        constructor(url, options) {
          super(url, options)
          window.a01Streams.push(this)
        }
      }
    })
    await page.route(snapshotUrl, route => route.fulfill(expires
      ? { status: 401, json: { error: { code: 'AUTH_REQUIRED', message: 'Session expired', field_errors: [] } } }
      : { json: running }))
    await page.route(snapshotUrl + '/events?*', async route => {
      await releaseStream.promise
      await route.abort().catch(() => {})
    })

    await page.goto(origin)
    assert.equal((await submitLogin(page)).status(), 200)
    await page.waitForURL(origin + '/workflows')
    await page.goto(runUrl)
    await page.getByRole('status', { name: 'Run status' }).getByText('Running', { exact: true }).waitFor()
    await page.waitForFunction(() => window.a01Streams.length === 1 &&
      window.a01Streams[0].readyState !== EventSource.CLOSED)

    if (endSession === 'logout') {
      await page.getByRole('button', { name: 'Workflows', exact: true }).click()
      await page.waitForURL(origin + '/workflows')
      await page.waitForFunction(() => window.a01Streams.length === 1 &&
        window.a01Streams.every(stream => stream.readyState === EventSource.CLOSED))
      const logout = expectResponse(page, endpoints.logout, 'POST')
      await page.getByRole('button', { name: 'Profile', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Log out' }).click()
      assert.equal((await logout).status(), 204)
    } else {
      const probe = expectResponse(page, snapshotUrl, 'GET')
      expires = true
      releaseStream.resolve()
      assert.equal((await probe).status(), 401)
      await page.getByText('Your session ended. Sign in to continue.', { exact: true }).waitFor()
      assert.equal(page.url(), runUrl)
    }

    await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
    assert.equal(await page.getByRole('status', { name: 'Run status' }).count(), 0)
    assert.equal(await page.getByRole('navigation', { name: 'Workspace' }).count(), 0)
    await page.waitForFunction(() => window.a01Streams.length === 1 &&
      window.a01Streams.every(stream => stream.readyState === EventSource.CLOSED))
  })
}

test('FE-2.2 navigation collapses on library, focused editor preserves draft and profile focus', {timeout: 30_000}, async t => {
  const page = await openPage(t)
  await page.setViewportSize({width: 1440, height: 900})
  await page.goto(origin + '/workflows')
  assert.equal((await submitLogin(page)).status(), 200)
  await page.getByRole('heading', {name: 'My workflows'}).waitFor()
  await page.getByRole('button', {name: 'Collapse navigation'}).click()
  assert.equal(await page.getByRole('button', {name: 'Expand navigation'}).getAttribute('aria-expanded'), 'false')
  await page.getByRole('link', {name:'Research', exact:true}).focus()
  await page.getByRole('button', {name:'Profile'}).click()
  await page.getByRole('menuitem', {name:'Profile'}).waitFor()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Profile')
  for(const width of [690,689,390,1440]){
    await page.setViewportSize({width,height:900})
    assert.match(page.url(), /\/workflows$/)
    const sidebar=await page.locator('.sidebar').evaluate(el=>({position:getComputedStyle(el).position,overflow:document.documentElement.scrollWidth>innerWidth}))
    assert.equal(sidebar.position,width<690?'fixed':'sticky')
    assert.equal(sidebar.overflow, false, 'No document overflow at ' + width + 'px')
  }
  await page.getByRole('button',{name:'New workflow'}).click()
  await page.getByRole('dialog',{name:'New workflow'}).getByLabel('Workflow name').fill('Responsive draft')
  await page.getByRole('button',{name:'Continue'}).click()
  await page.waitForURL(/\/workflows\/new$/)
  const draft=page.getByLabel('Workflow name')
  for(const width of [690,689,390,1440]){
    await page.setViewportSize({width,height:900})
    assert.equal(await draft.inputValue(), 'Responsive draft')
    assert.equal(await page.locator('.sidebar').count(),0,'Focused editor has no persistent navigation rail')
    assert.equal(await page.getByRole('button',{name:'Workspace menu'}).count(),0)
    await page.getByRole('button',{name:'Workflows',exact:true}).waitFor()
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  }
  const back=page.getByRole('button',{name:'Workflows',exact:true})
  await back.focus();await page.keyboard.press('Enter')
  const discard=page.getByRole('dialog',{name:'Discard unsaved changes?'})
  await discard.getByRole('button',{name:'Keep editing'}).click();await discard.waitFor({state:'hidden'})
  assert.equal(await draft.inputValue(),'Responsive draft')
  assert.equal(await back.evaluate(el=>document.activeElement===el),true)
  await page.keyboard.press('Enter')
  await discard.getByRole('button',{name:'Discard changes'}).click()
  await page.waitForURL(origin+'/workflows')
  const profile=page.getByRole('button',{name:'Profile',exact:true})
  await profile.click();await page.getByRole('menuitem',{name:'Profile',exact:true}).waitFor();await page.keyboard.press('Escape')
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Profile')
  await profile.click();await page.getByRole('menuitem',{name:'Profile',exact:true}).click()
  await page.getByRole('dialog',{name:'Profile'}).waitFor()
  await page.getByText('Account editing is not available yet.').waitFor()
  await page.getByRole('button',{name:'Close',exact:true}).click()
})

test('FVA auth · local demo fill is explicit and password visibility does not submit', async t => {
  const page = await openPage(t)
  await page.setViewportSize({ width: 390, height: 844 })
  const logins = []
  page.on('request', request => { if (request.url() === endpoints.login && request.method() === 'POST') logins.push(request) })
  await page.goto(origin + '/login')
  await page.getByRole('button', { name: 'Fill demo data' }).waitFor()
  await page.getByText('Interactive demo · Use sample credentials only', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Fill demo data' }).click()
  assert.equal(await page.getByLabel('Email', { exact: true }).inputValue(), 'demo@example.test')
  const password = page.getByLabel('Password', { exact: true })
  assert.equal(await password.inputValue(), 'demo-password')
  await page.getByRole('button', { name: 'Show characters', exact: true }).click()
  assert.equal(await password.getAttribute('type'), 'text')
  assert.equal(await page.getByRole('button', { name: 'Hide characters' }).getAttribute('aria-pressed'), 'true')
  await page.getByRole('button', { name: 'Hide characters', exact: true }).click()
  assert.equal(await password.getAttribute('type'), 'password')
  assert.deepEqual(logins, [])
  const input = await page.getByLabel('Email', { exact: true }).boundingBox()
  assert.ok(input && Math.abs(input.width - 346) < 1 && input.height >= 48)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
})
