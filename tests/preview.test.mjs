import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5173'
const fixture = name => new URL('../fixtures/' + name, import.meta.url)
const { scenarios } = JSON.parse(await readFile(fixture('ui-scenarios.json'), 'utf8'))
const scenario = id => structuredClone(scenarios.find(item => item.id === id).response)
const csv = Buffer.from('\uFEFFid;note\r\n1;"single;field"\r\n2;"one\r\ntwo"\r\n3;"a ""quote"""\r\n4;"<b>plain text</b>"\r\n')
const many = Buffer.from('id,price\r\n' + Array.from({ length: 51 }, (_, index) => `${index + 1},${index + 10}\r\n`).join(''))
let browser
before(async () => { browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE }) })
after(async () => { await browser?.close() })

function artifact(name, bytes, extra = {}) {
  const entry = scenario('run-completed').results[0]
  entry.upload = { ...entry.upload, original_name: name, size_bytes: bytes, ...extra }
  return entry
}

async function setup(t, files, { cancelled = false, clockHeader = true, skewMs = 0 } = {}) {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 390, height: 844 } })
  t.after(() => page.close())
  page.setDefaultTimeout(7500)
  if (skewMs) await page.addInitScript(skew => { const original = Date.now.bind(Date); Date.now = () => original() + skew }, skewMs)
  const snapshot = scenario('run-completed')
  if (cancelled) {
    snapshot.run.status = 'CANCELLED'
    snapshot.results = []
    snapshot.intermediate_files = files
  } else snapshot.results = files
  let reads = 0
  const refreshed = Promise.withResolvers()
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: scenario('session-active') }))
  await page.route('**/api/v1/runs/' + snapshot.run.id, route => {
    reads++
    if (reads > 1) refreshed.resolve()
    return route.fulfill({ json: snapshot, ...(clockHeader ? { headers: { 'X-Server-Time-Ms': String(Date.now()) } } : {}) })
  })
  await page.route(/\/api\/v1\/uploads\/[^/]+$/, route => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1))
    const entry = files.find(item => item.upload.id === id)?.upload
    if (!entry || entry.expires_at && Date.parse(entry.expires_at) <= Date.now()) return route.fulfill({status:410,json:{error:{code:'UPLOAD_EXPIRED',message:'File expired.',field_errors:[]}}})
    return route.fulfill({json:entry,...(clockHeader ? {headers:{'X-Server-Time-Ms':String(Date.now())}} : {})})
  })
  const requestUrls = []
  page.on('request', request => {
    if (/\/api\/v1\/uploads\/.*\/download$/.test(request.url())) requestUrls.push(request.url())
  })
  const open = async () => {
    await page.goto(origin + '/runs/' + snapshot.run.id)
    await page.getByRole('status', { name: 'Run status' }).getByText(cancelled ? 'Cancelled' : 'Completed', { exact: true }).waitFor()
  }
  return { page, snapshot, open, requestUrls, reads: () => reads, refreshed: refreshed.promise }
}

test('BE-14.7 · CSV preview is lazy, safe text, accessible and preserves download bytes', async t => {
  const { page, open, requestUrls } = await setup(t, [artifact('quoted.csv', csv.length)])
  await page.route('**/api/v1/uploads/*/download', route => route.fulfill({ body: csv, contentType: 'text/csv; charset=utf-8' }))
  await open()
  assert.equal(requestUrls.length, 0)
  const button = page.getByRole('button', { name: 'Preview quoted.csv' })
  await button.click()
  const dialog = page.getByRole('region', { name: 'Preview quoted.csv' })
  assert.equal(await page.getByRole('dialog').count(),0,'CSV uses an inline region, not a modal')
  assert.ok(await dialog.evaluate(el=>Boolean(el.closest('.run-file-shell')?.querySelector('[aria-label="Download quoted.csv"]'))))
  assert.equal(await button.getAttribute('aria-expanded'),'true')
  const rows = dialog.locator('tbody tr')
  await rows.last().waitFor()
  assert.equal(await rows.count(), 4)
  assert.equal(await dialog.getByRole('cell', { name: 'single;field' }).count(), 1)
  assert.equal(await rows.nth(1).locator('td').nth(1).textContent(), 'one\r\ntwo')
  assert.equal(await dialog.getByRole('cell', { name: 'a "quote"' }).count(), 1)
  assert.equal(await dialog.getByText('<b>plain text</b>', { exact: true }).count(), 1)
  assert.equal(await dialog.locator('b').count(), 0)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await button.getAttribute('aria-expanded'),'false')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Preview quoted.csv')
  assert.equal(requestUrls.length, 1)
  const saving = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download quoted.csv' }).click()
  assert.deepEqual(await readFile(await (await saving).path()), csv)
  assert.equal(requestUrls.length, 2)
})

test('BE-14.7 · 50 records, byte limit, unknown size and unavailable state preflight', async t => {
  const files = [artifact('rows-51.csv', many.length), artifact('large.csv', 1_048_577), artifact('unknown.csv', null),
    artifact('pending.csv', 5, { state: 'PENDING' }), artifact('expired.csv', 10, { expires_at: '2021-01-01T00:00:00Z' })]
  files.forEach((f, index) => { f.upload.id += '-' + index })
  const { page, open, requestUrls } = await setup(t, files)
  await page.route('**/api/v1/uploads/*/download', route => route.fulfill({ body: many, contentType: 'text/csv' }))
  await open()
  for (const name of ['large.csv', 'unknown.csv']) {
    assert.equal(await page.getByRole('button', { name: 'Preview ' + name }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Download ' + name }).isEnabled(), true)
  }
  for (const name of ['pending.csv', 'expired.csv']) {
    assert.equal(await page.getByRole('button', { name: 'Preview ' + name }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Download ' + name }).count(), 0)
  }
  assert.equal(requestUrls.length, 0)
  await page.getByRole('button', { name: 'Preview rows-51.csv' }).click()
  const dialog = page.getByRole('region', {name:'Preview rows-51.csv'})
  await dialog.getByText(/Showing the first 50 records/).waitFor()
  assert.equal(await dialog.locator('tbody tr').count(), 50)
  assert.equal(await dialog.locator('tbody tr').last().locator('td').first().textContent(), '50')
  assert.deepEqual(await dialog.locator('tbody tr td:first-child').allTextContents(), Array.from({ length: 50 }, (_, index) => String(index + 1)))
  if (await dialog.evaluate(el => el.classList.contains('file-preview-inline'))) await dialog.press('Escape')
    else await dialog.getByRole('button', { name: 'Close' }).click()
})

test('BE-14.7 · PNG/JPEG strict verified dimensions, object URL release, mismatches download-only', { timeout: 35_000 }, async t => {
  const png = await readFile(fixture('image/landscape.png'))
  const jpeg = await readFile(fixture('image/portrait.jpg'))
  const files = [
    artifact('image.png', png.length, { media_kind: 'IMAGE', image_format: 'PNG', width: 1600, height: 1200, decoded_pixels: 1_920_000 }),
    artifact('image.jpg', jpeg.length, { media_kind: 'IMAGE', image_format: 'JPEG', width: 600, height: 1200, decoded_pixels: 720_000 }),
    artifact('mismatch.png', png.length, { media_kind: 'IMAGE', image_format: 'PNG', width: 800, height: 600, decoded_pixels: 480_000 }),
  ]
  files.forEach((f, index) => { f.upload.id += '-' + index })
  const { page, open, requestUrls } = await setup(t, files)
  await page.addInitScript(() => {
    window.previewUrls = { created: [], revoked: [] }
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL
    URL.createObjectURL = blob => { const url = create.call(URL, blob); if (blob?.type?.startsWith('image/')) window.previewUrls.created.push(url); return url }
    URL.revokeObjectURL = url => { window.previewUrls.revoked.push(url); revoke.call(URL, url) }
  })
  await page.route('**/api/v1/uploads/*/download', route => {
    const isJpeg = route.request().url().includes('-1/download')
    return route.fulfill({ body: isJpeg ? jpeg : png, contentType: isJpeg ? 'image/jpeg' : 'image/png' })
  })
  await open()
  assert.equal(requestUrls.length, 0)
  for (const [name, width, height] of [['image.png', 1600, 1200], ['image.jpg', 600, 1200]]) {
    await page.getByRole('button', { name: 'Preview ' + name }).click()
    const dialog = page.getByRole('dialog')
    const image = dialog.getByRole('img', { name: 'Preview of ' + name })
    await image.waitFor()
    await image.evaluate(el => el.decode())
    assert.deepEqual(await image.evaluate(el => [el.naturalWidth, el.naturalHeight]), [width, height])
    assert.equal(await image.evaluate(el => Math.abs(el.width / el.height - el.naturalWidth / el.naturalHeight) < 0.02), true)
    if (await dialog.evaluate(el => el.classList.contains('file-preview-inline'))) await dialog.press('Escape')
    else await dialog.getByRole('button', { name: 'Close' }).click()
    await dialog.waitFor({ state: 'hidden' })
    assert.deepEqual(await page.evaluate(() => window.previewUrls.created.filter(url => !window.previewUrls.revoked.includes(url))), [])
  }
  await page.getByRole('button', { name: 'Preview mismatch.png' }).click()
  await page.getByText('Preview is unavailable for this file. You can still download it.').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Preview mismatch.png' }).count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Download mismatch.png' }).isEnabled(), true)
  assert.equal(await page.evaluate(() => window.previewUrls.created.length), 2)
})

test('BE-14.7 · 404/410 close preview, hide actions and refresh owner metadata', { timeout: 25_000 }, async t => {
  for (const [status, code, label] of [[404, 'RESOURCE_UNAVAILABLE', 'File unavailable.'], [410, 'UPLOAD_EXPIRED', 'File expired.']]) {
    const { page, open, reads, refreshed } = await setup(t, [artifact('result.csv', csv.length)])
    await page.route('**/api/v1/uploads/*/download', route => route.fulfill({ status, json: { error: {
      code, message: label, field_errors: [], retryable: false, correlation_id: 'preview-acceptance',
    } } }))
    await open()
    await page.getByRole('button', { name: 'Preview result.csv' }).click()
    await page.getByText(label, { exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Preview result.csv' }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Download result.csv' }).count(), 0)
    await page.locator('.file-preview-inline').waitFor({ state: 'hidden' })
    await refreshed
    assert.ok(reads() >= 2)
  }
})

test('BE-14.7 · response cap and malformed CSV disable preview, keep download', async t => {
  const malformed = Buffer.from('a,b\n1,"unclosed')
  const files = [artifact('overrun.csv', 1), artifact('malformed.csv', malformed.length)]
  files.forEach((f, index) => { f.upload.id += '-' + index })
  const { page, open } = await setup(t, files)
  await page.route('**/api/v1/uploads/*/download', route => route.fulfill({
    body: route.request().url().includes('-0/download') ? csv : malformed, contentType: 'text/csv',
  }))
  await open()
  for (const name of ['overrun.csv', 'malformed.csv']) {
    await page.getByRole('button', { name: 'Preview ' + name }).click()
    await page.getByRole('button', { name: 'Preview ' + name }).waitFor({ state: 'hidden' })
    await page.locator('.file-preview-inline').waitFor({ state: 'hidden' })
    assert.equal(await page.getByRole('button', { name: 'Download ' + name }).isEnabled(), true)
  }
})

test('BE-14.7 · cancelled run retains completed intermediate preview', async t => {
  const { page, open } = await setup(t, [artifact('intermediate.csv', csv.length)], { cancelled: true })
  await page.route('**/api/v1/uploads/*/download', route => route.fulfill({ body: csv, contentType: 'text/csv' }))
  await open()
  const intermediate = page.getByRole('region', { name: 'Intermediate files' })
  await intermediate.getByRole('button', { name: 'Preview intermediate.csv' }).click()
  await page.locator('.file-preview-inline').locator('tbody tr').last().waitFor()
  await page.locator('.file-preview-inline').press('Escape')
  assert.ok(await intermediate.getByRole('button', { name: 'Download intermediate.csv' }).isEnabled())
})

test('BE-14.7 · close while loading aborts the preview and never publishes late bytes', { timeout: 20_000 }, async t => {
  const { page, open } = await setup(t, [artifact('waiting.csv', csv.length)])
  const started = Promise.withResolvers(), release = Promise.withResolvers(), finished = Promise.withResolvers()
  t.after(() => release.resolve())
  await page.route('**/api/v1/uploads/*/download', async route => {
    started.resolve()
    try {
      await release.promise
      await route.fulfill({ body: csv, contentType: 'text/csv' }).catch(() => undefined)
    } finally { finished.resolve() }
  })
  await open()
  await page.getByRole('button', { name: 'Preview waiting.csv' }).click()
  await started.promise
  const dialog = page.getByRole('region', {name:'Preview waiting.csv'})
  await dialog.getByText('Loading preview…').waitFor()
  if (await dialog.evaluate(el => el.classList.contains('file-preview-inline'))) await dialog.press('Escape')
    else await dialog.getByRole('button', { name: 'Close' }).click()
  await dialog.waitFor({ state: 'hidden' })
  release.resolve()
  await finished.promise
  assert.equal(await page.locator('.file-preview-inline').count(), 0)
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.ok(await page.getByRole('button', { name: 'Preview waiting.csv' }).isEnabled())
})

test('BE-14.7 · expiry closes an already displayed preview, hides actions and refreshes', { timeout: 20_000 }, async t => {
  const expiry = new Date(Date.now() + 5_000).toISOString()
  const { page, open, refreshed } = await setup(t, [artifact('expiring.csv', csv.length, { expires_at: expiry })])
  await page.route('**/api/v1/uploads/*/download', route => route.fulfill({ body: csv, contentType: 'text/csv' }))
  await open()
  await page.getByRole('button', { name: 'Preview expiring.csv' }).click()
  await page.locator('.file-preview-inline').locator('tbody tr').last().waitFor()
  await page.getByText('File expired.', { exact: true }).waitFor()
  await page.locator('.file-preview-inline').waitFor({ state: 'hidden' })
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='File expiring.csv')
  assert.equal(await page.getByRole('button', { name: 'Preview expiring.csv' }).count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Download expiring.csv' }).count(), 0)
  await refreshed
})

test('BE-14.7 · a 401 preview response clears protected UI through existing session recovery', async t => {
  const { page, open } = await setup(t, [artifact('private.csv', csv.length)])
  await page.route('**/api/v1/uploads/*/download', route => route.fulfill({ status: 401, json: { error: {
    code: 'AUTH_REQUIRED', message: 'Sign in to continue.', field_errors: [], retryable: false, correlation_id: 'preview-acceptance',
  } } }))
  await open()
  await page.getByRole('button', { name: 'Preview private.csv' }).click()
  await page.getByRole('heading', { name: /welcome back|sign in/i }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Download private.csv' }).count(), 0)
  assert.equal(await page.locator('.file-preview-inline').count(), 0)
  assert.equal(await page.getByRole('dialog').count(), 0)
})

test('BE-14.7 · attempt preview uses the selected attempt output and Escape stays in Inspect block', async t => {
  const { page, snapshot, open } = await setup(t, [artifact('result.csv', many.length)])
  const selected = snapshot.nodes[1]
  const detail = scenario('node-selection-fallback')
  const file = artifact('attempt.csv', csv.length).upload
  detail.run_id = snapshot.run.id
  detail.node_id = selected.node_id
  detail.execution_id = selected.execution_id
  detail.status = selected.status
  detail.decisions = []
  detail.attempts[0].status = selected.status
  detail.attempts[0].selection_decision_id = null
  detail.attempts[0].output = { ...file, id: file.id + '-attempt' }
  await page.route('**/api/v1/runs/' + snapshot.run.id + '/nodes/' + selected.node_id, route => route.fulfill({ json: detail }))
  await page.route('**/api/v1/uploads/*/download', route => {
    assert.ok(route.request().url().includes('-attempt/download'))
    return route.fulfill({ body: csv, contentType: 'text/csv' })
  })
  await open()
  await page.getByRole('button', { name: 'Filter · Succeeded', exact: true }).click()
  const attempt = page.getByRole('region', { name: 'Execution attempt 1' })
  await attempt.getByRole('button', { name: 'Preview attempt.csv' }).click()
  const dialog = attempt.getByRole('region', { name: 'Preview attempt.csv' })
  await dialog.locator('tbody tr').last().waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await page.getByRole('region', { name: 'Inspect block', exact: true }).isVisible())
  assert.ok(await attempt.getByRole('button', { name: 'Download attempt.csv' }).isEnabled())
})

test('BE-14.7 · oversized error bodies keep authorization status and never become a retryable preview', { timeout: 25_000 }, async t => {
  for (const status of [401, 404, 410]) {
    const { page, open, refreshed } = await setup(t, [artifact('private.csv', csv.length)])
    await page.route('**/api/v1/uploads/*/download', route => route.fulfill({
      status, body: 'x'.repeat(65_537), contentType: 'text/plain',
    }))
    await open()
    await page.getByRole('button', { name: 'Preview private.csv' }).click()
    if (status === 401) await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
    else {
      await page.getByText(status === 410 ? 'File expired.' : 'File unavailable.', { exact: true }).waitFor()
      await refreshed
    }
    await page.locator('.file-preview-inline').waitFor({ state: 'hidden' })
    assert.equal(await page.getByRole('button', { name: 'Preview private.csv' }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Download private.csv' }).count(), 0)
  }
})


test('FVA inline expiry does not steal focus after the user leaves preview', {timeout:20_000}, async t=>{
  const expiry = new Date(Date.now()+5000).toISOString()
  const {page,open}=await setup(t,[artifact('other-focus.csv',csv.length,{expires_at:expiry})])
  await page.route('**/api/v1/uploads/*/download',route=>route.fulfill({body:csv,contentType:'text/csv'}))
  await open(); await page.getByRole('button',{name:'Preview other-focus.csv'}).click()
  await page.getByRole('region',{name:'Preview other-focus.csv'}).locator('tbody tr').last().waitFor()
  await page.locator('.run-summary-details > summary').click()
  await page.locator('.run-summary-details .run-diagnostics > summary').click()
  const refresh=page.getByRole('button',{name:'Refresh measurements'}); await refresh.focus()
  await page.getByText('File expired.',{exact:true}).waitFor()
  await page.getByRole('region',{name:'Preview other-focus.csv'}).waitFor({state:'hidden'})
  assert.ok(await refresh.evaluate(el=>document.activeElement===el))
})

test('retention clock ignores skewed device date and expires without any new run revision', {timeout:20_000}, async t=>{
  const expiry=new Date(Date.now()+4500).toISOString()
  const {page,open}=await setup(t,[artifact('clock.csv',csv.length,{expires_at:expiry})],{skewMs:90*86400000})
  await page.route('**/api/v1/uploads/*/download',route=>route.fulfill({body:csv,contentType:'text/csv',headers:{'X-Server-Time-Ms':String(Date.now())}}))
  await open()
  await page.getByRole('button',{name:'Preview clock.csv'}).click()
  await page.getByRole('region',{name:'Preview clock.csv'}).locator('tbody tr').last().waitFor()
  await page.getByText('File expired.',{exact:true}).waitFor()
  await page.getByRole('region',{name:'Preview clock.csv'}).waitFor({state:'hidden'})
  assert.equal(await page.getByRole('button',{name:'Download clock.csv'}).count(),0)
  assert.equal(await page.getByRole('status',{name:'Run status'}).innerText(),'Completed')
})

test('missing clock header does not disable from device skew; only server 410 revokes', {timeout:20_000}, async t=>{
  const expiry=new Date(Date.now()+60_000).toISOString()
  const file=artifact('no-clock.csv',csv.length,{expires_at:expiry})
  const {page,open}=await setup(t,[file],{clockHeader:false,skewMs:90*86400000})
  let metadataReads=0
  let revoked=false
  await page.route('**/api/v1/uploads/'+file.upload.id,route=>{
    metadataReads++
    return revoked ? route.fulfill({status:410,json:{error:{code:'UPLOAD_EXPIRED',message:'File expired.',field_errors:[]}}})
      : route.fulfill({json:file.upload})
  })
  await open()
  await page.getByRole('button',{name:'Preview no-clock.csv'}).waitFor()
  await page.waitForFunction(()=>document.querySelector('[aria-label="Download no-clock.csv"]')!==null)
  await Promise.resolve()
  assert.equal(await page.getByText('File expired.',{exact:true}).count(),0)
  revoked=true
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  await page.getByText('File expired.',{exact:true}).waitFor()
  assert.ok(metadataReads>=1)
  assert.equal(await page.getByRole('button',{name:'Download no-clock.csv'}).count(),0)
})

test('retention · metadata 410 cannot publish a late successful preview body without a clock header', {timeout:20_000},async t=>{
  const file=artifact('revoked-while-loading.csv',csv.length,{expires_at:new Date(Date.now()+60_000).toISOString()})
  const {page,open}=await setup(t,[file],{clockHeader:false,skewMs:90*86400000})
  const downloadStarted=Promise.withResolvers(), releaseDownload=Promise.withResolvers()
  t.after(()=>releaseDownload.resolve())
  let revoked=false
  await page.route('**/api/v1/uploads/'+file.upload.id,route=>revoked
    ? route.fulfill({status:410,json:{error:{code:'UPLOAD_EXPIRED',message:'File expired.',field_errors:[]}}})
    : route.fulfill({json:file.upload}))
  await page.route('**/api/v1/uploads/*/download',async route=>{
    downloadStarted.resolve()
    await releaseDownload.promise
    await route.fulfill({body:csv,contentType:'text/csv'}).catch(()=>{})
  })
  await open()
  await page.getByRole('button',{name:'Preview revoked-while-loading.csv'}).click()
  await downloadStarted.promise
  revoked=true
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  await page.getByText('File expired.',{exact:true}).waitFor()
  releaseDownload.resolve()
  assert.equal(await page.getByRole('region',{name:'Preview revoked-while-loading.csv'}).count(),0)
  assert.equal(await page.getByRole('button',{name:'Download revoked-while-loading.csv'}).count(),0)
})

test('retention labels historical explicit expired input even without a deadline and renders output deadline in UTC',async t=>{
  const expiry=new Date(Date.now()+60_000).toISOString()
  const file=artifact('utc-output.csv',csv.length,{expires_at:expiry})
  const {page,snapshot,open}=await setup(t,[file])
  Object.assign(snapshot.input,{expires_at:null,state:'EXPIRED',availability:{can_download:false,reason:'UPLOAD_EXPIRED'}})
  await open()
  await page.getByText('Run details',{exact:true}).click()
  const details=page.locator('.run-summary-details')
  await details.getByText('Input expired',{exact:true}).waitFor()
  await details.getByText('No deadline recorded',{exact:true}).waitFor()
  const output=page.getByRole('group',{name:'File utc-output.csv'})
  const time=output.locator('time')
  assert.equal(await time.getAttribute('datetime'),expiry)
  assert.equal(await time.textContent(),expiry.replace('T',' ').replace('Z',' UTC'))
  assert.ok(await output.getByRole('button',{name:'Download utc-output.csv'}).isEnabled())
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
})
