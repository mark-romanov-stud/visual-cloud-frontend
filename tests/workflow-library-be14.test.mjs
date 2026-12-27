import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const origin = process.env.VCP_HTTP_TEST_URL ?? 'http://127.0.0.1:5173'
const session = JSON.parse(await readFile(new URL('../fixtures/ui-scenarios.json', import.meta.url), 'utf8')).scenarios.find(item => item.id === 'session-active').response
const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, OPTIONS' }
const version = { id: 'version-1', version: 1, created_at: '2026-12-27T00:00:00Z' }
const card = (id, name, summary = { input_kind: 'CSV', node_count: 4, operation_codes: ['validate', 'filter', 'filter', 'export'] }) => ({ id, name, created_at: version.created_at, archived_at: null, latest_version: version, ...summary })
const orders = card('orders', 'Orders')
const photos = card('photos', 'Photos', { input_kind: 'IMAGE', node_count: 2, operation_codes: ['resize', 'export'] })
const empty = { ...card('empty', 'Empty', { input_kind: null, node_count: 0, operation_codes: [] }), latest_version: null }
const response = (items, next_cursor = null) => ({ json: { items, next_cursor } })
let browser
before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

async function open(t, responder) {
  const page = await browser.newPage(); t.after(() => page.close())
  const requests = []
  const unexpected = []
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url())
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (url.pathname.endsWith('/auth/session')) return route.fulfill({ json: session, headers: cors })
    if (url.pathname === '/api/v1/workflows') {
      const params = Object.fromEntries(url.searchParams)
      requests.push(params)
      const result = await responder(params)
      return route.fulfill({ headers: cors, ...result }).catch(() => {})
    }
    unexpected.push(url.pathname)
    return route.fulfill({ status: 404, headers: cors })
  })
  await page.goto(origin + '/workflows')
  return { page, requests, unexpected }
}
const row = (page, name) => page.getByRole('rowheader').filter({ hasText: name })

test('BE-14 reads summary without graph requests; search traverses whole server library and preserves query with opaque cursor', async t => {
  const cursor = 'opaque+/= $'
  const { page, requests, unexpected } = await open(t, params => {
    if (params.q === 'Orders') return params.cursor ? response([orders, photos]) : response([orders], cursor)
    return response([photos, empty], 'legacy-uuid')
  })
  await row(page, 'Photos').waitFor()
  await row(page, 'Empty').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Open Empty' }).isEnabled(), false)
  assert.equal(await row(page, 'Photos').getByText('IMAGE').count(), 1)
  assert.equal(await row(page, 'Photos').getByText('2 steps').count(), 1)
  await page.getByLabel('Search workflows').fill('Orders')
  await row(page, 'Orders').waitFor()
  assert.equal(await row(page, 'Photos').count(), 0)
  await row(page, 'Orders').getByRole('img', { name: 'Operations: validate, filter, filter, export' }).waitFor()
  await page.getByLabel('Sort workflows').selectOption('steps_desc')
  await row(page, 'Orders').waitFor()
  await page.getByRole('button', { name: 'Load more' }).click()
  await row(page, 'Photos').waitFor()
  assert.equal(await row(page, 'Orders').count(), 1)
  assert.deepEqual(requests.at(-1), { q: 'Orders', sort: 'steps_desc', cursor })
  assert.deepEqual(unexpected, [])
})

test('BE-14 discards stale response and restarts invalid cursor', async t => {
  const old = Promise.withResolvers(), requested = Promise.withResolvers()
  let first = 0
  t.after(() => old.resolve())
  const { page, requests } = await open(t, async params => {
    if (params.q === 'slow') { requested.resolve(); await old.promise; return response([orders]) }
    if (params.q === 'Photos' && params.cursor) return { status: 400, json: { error: { code: 'INVALID_REQUEST', message: 'Invalid cursor' } } }
    if (params.q === 'Photos') return response([photos], ++first === 1 ? 'bad-cursor' : null)
    return response([orders])
  })
  await row(page, 'Orders').waitFor()
  await page.getByLabel('Search workflows').fill('slow')
  await requested.promise
  await page.getByLabel('Search workflows').fill('Photos')
  await row(page, 'Photos').waitFor()
  old.resolve()
  const restarted = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/workflows' && url.searchParams.get('q') === 'Photos' &&
      !url.searchParams.has('cursor') && response.status() === 200
  })
  await page.getByRole('button', { name: 'Load more' }).click()
  await restarted
  await page.getByRole('button', { name: 'Load more' }).waitFor({ state: 'hidden' })
  await row(page, 'Photos').waitFor()
  assert.equal(await row(page, 'Orders').count(), 0)
  assert.equal(first, 2)
  assert.deepEqual(requests.at(-1), { q: 'Photos' })
})

test('BE-14 older server keeps usable list without pretending to search across it', async t => {
  const { input_kind, node_count, operation_codes, ...legacy } = orders
  const { page, requests } = await open(t, () => response([legacy]))
  await row(page, 'Orders').waitFor()
  assert.equal(await page.getByLabel('Search workflows').count(), 0)
  assert.equal(await row(page, 'Orders').getByText('4 steps').count(), 0)
  assert.deepEqual(requests, [{}])
})

test('FE-2.4a grid and list preferences are independent and actions stay contract-gated', async t => {
  const { page, requests } = await open(t, () => response([orders, photos, empty]))
  await row(page, 'Orders').waitFor()
  await page.setViewportSize({width:1440,height:900})
  await page.getByRole('button',{name:'Grid view'}).click()
  const card = page.getByRole('article',{name:'Orders',exact:true})
  await card.waitFor()
  assert.equal(await card.getByRole('button',{name:'Edit Orders'}).count(),1)
  assert.equal(await card.getByRole('button',{name:'Open Orders'}).count(),1)
  await card.getByRole('button',{name:'Actions for Orders'}).click()
  await page.getByRole('menuitem',{name:'Run with new file…'}).waitFor()
  assert.equal(await page.getByRole('menuitem',{name:'Rename'}).count(),0)
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:390,height:844})
  await row(page,'Orders').waitFor()
  assert.equal(await page.getByRole('button',{name:'List view'}).getAttribute('aria-pressed'),'true')
  await page.setViewportSize({width:1440,height:900})
  await card.waitFor()
  assert.equal(await page.getByRole('button',{name:'Grid view'}).getAttribute('aria-pressed'),'true')
  assert.deepEqual(requests,[{}])
  // A different session in the same browser must not inherit another user's layout.
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { ...session, user: { ...session.user, id: 'second-user' } }, headers: cors }))
  await page.reload()
  await row(page,'Orders').waitFor()
  assert.equal(await page.getByRole('button',{name:'List view'}).getAttribute('aria-pressed'),'true')
})
