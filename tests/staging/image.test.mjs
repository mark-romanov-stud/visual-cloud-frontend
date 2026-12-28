import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { isAbsolute, relative, join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright'

const origin = 'http://127.0.0.1:5173'
const endpoint = path => `${origin}/api/v1${path}`
const fixture = name => fileURLToPath(new URL(`../../fixtures/image/${name}`, import.meta.url))

async function credentials() {
  const path = process.env.VCP_SMOKE_ACCOUNTS_FILE
  assert.ok(path && isAbsolute(path), 'Specify an absolute VCP_SMOKE_ACCOUNTS_FILE outside the worktree.')
  const absolute = await realpath(path)
  const rel = relative(fileURLToPath(new URL('../../', import.meta.url)), absolute)
  assert.ok(rel.startsWith('../') || isAbsolute(rel), 'Keep real account credentials outside the repository.')
  const { accounts } = JSON.parse(await readFile(absolute, 'utf8'))
  assert.ok(Array.isArray(accounts) && accounts.length === 2 && accounts.every(a => typeof a.email === 'string' && typeof a.password === 'string' && a.password.length > 0) && accounts[0].email !== accounts[1].email, 'Provide distinct owner and viewer test accounts.')
  return accounts
}

function dimensions(bytes, format) {
  if (format === 'PNG') {
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(bytes.subarray(12, 16).toString('ascii'), 'IHDR')
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
  }
  assert.equal(bytes.readUInt16BE(0), 0xffd8, 'Expected JPEG start marker.')
  const frames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])
  for (let offset = 2; offset + 3 < bytes.length;) {
    assert.equal(bytes[offset++], 0xff, 'Expected JPEG marker.')
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (marker === 0xda || marker === 0xd9) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    const length = bytes.readUInt16BE(offset)
    assert.ok(length >= 2 && offset + length <= bytes.length, 'Invalid JPEG segment length.')
    if (frames.has(marker)) {
      assert.ok(length >= 8)
      return [bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3)]
    }
    offset += length
  }
  throw new Error('JPEG frame with dimensions is missing.')
}

async function login(page, account) {
  await page.goto(origin)
  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('Password').fill(account.password)
  const response = page.waitForResponse(r => r.url() === endpoint('/auth/login') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const authenticated = await response
  assert.equal(authenticated.status(), 200)
  const { capabilities } = await authenticated.json()
  assert.ok(capabilities.supported_input_kinds.includes('IMAGE'))
  assert.ok(capabilities.supported_image_formats.includes('PNG') && capabilities.supported_image_formats.includes('JPEG'))
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
}

async function evidence(page, label) {
  const dir = process.env.VCP_STAGING_EVIDENCE_DIR
  if (!dir) return
  await mkdir(dir, { recursive: true })
  await page.screenshot({ path: join(dir, `${label}.png`), fullPage: true })
}

async function createImageWorkflow(page) {
  const catalog = page.waitForResponse(r => r.url() === endpoint('/operations?input_kind=IMAGE'))
  await page.goto(origin + '/workflows/new')
  const title='IMAGE browser acceptance ' + randomUUID().slice(0, 8)
  await page.getByLabel('Workflow name').fill(title)
  await page.getByRole('combobox',{name:'Input format',exact:true}).click()
  await page.getByRole('option',{name:'IMAGE',exact:true}).click()
  assert.equal((await catalog).status(), 200)
  await page.getByRole('button', { name: 'Add first node' }).click()
  await page.getByRole('menuitem', { name: 'Add Resize block', exact: true }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.getByRole('button', { name: 'Add node', exact: true }).press('Enter')
  await page.getByRole('menuitem', { name: 'Add Export image block', exact: true }).click()
  // PNG export must not expose JPEG quality. Select JPEG for the live run.
  await page.getByRole('combobox',{name:'Output format',exact:true}).click()
  await page.getByRole('option',{name:'PNG',exact:true}).click()
  assert.equal(await page.getByLabel('Quality', { exact: true }).count(), 0)
  await page.getByRole('combobox',{name:'Output format',exact:true}).click()
  await page.getByRole('option',{name:'JPEG',exact:true}).click()
  await page.getByLabel('Quality', { exact: true }).fill('85')
  await page.waitForFunction(() => document.querySelectorAll('.react-flow__edge').length === 1)
  await evidence(page, '01-image-editor')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  const published = page.waitForResponse(r => r.url() === endpoint('/workflows') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  const response = await published
  assert.equal(response.status(), 201)
  const payload = response.request().postDataJSON().graph
  assert.deepEqual(payload.nodes.map(n => n.parameters), [{ max_width: 800, max_height: 600 }, { format: 'JPEG', quality: 85 }])
  assert.equal(payload.edges.length, 1)
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
  await page.getByRole('button', { name: 'Open '+title, exact: true }).click()
  await page.getByRole('heading', { name: 'Prepare a new run' }).waitFor()
  const launchPath = new URL(page.url()).pathname
  assert.match(launchPath, /^\/workflows\/[^/]+\/versions\/[^/]+\/launch$/)
  await evidence(page, '02-image-launch')
  console.log('Saved IMAGE workflow version: ' + launchPath.split('/')[4])
  return launchPath
}

async function readSnapshot(page, id) {
  return page.evaluate(async path => {
    const response = await fetch(path, { credentials: 'include' })
    const body = await response.json()
    return { status: response.status, workflowId: body.workflow?.id, versionId: body.run?.workflow_version_id, input: body.input, states: body.nodes?.map(n => n.status), results: body.results, intermediate: body.intermediate_files }
  }, `/api/v1/runs/${id}`)
}

async function downloadImage(page, file, region, expectedFormat, width) {
  assert.equal(file.image_format, expectedFormat)
  assert.equal(file.media_kind, 'IMAGE')
  assert.deepEqual([file.width, file.height], [width, 600])
  assert.ok(file.availability.can_download)
  const button = page.getByRole('region', { name: region }).getByRole('button', { name: `Download ${file.original_name}`, exact: true })
  await button.waitFor()
  const outcome = Promise.all([
    page.waitForEvent('download', { timeout: 30_000 }),
    page.waitForResponse(r => r.url() === endpoint(`/uploads/${file.id}/download`) && r.request().method() === 'GET', { timeout: 30_000 })
  ])
  const [[artifact, response]] = await Promise.all([outcome, button.click()])
  assert.equal(response.status(), 200)
  assert.match(response.headers()['content-type'], expectedFormat === 'JPEG' ? /^image\/jpeg/i : /^image\/png/i)
  assert.equal(artifact.suggestedFilename(), file.original_name)
  const bytes = await readFile(await artifact.path())
  assert.equal(bytes.length, file.size_bytes)
  assert.deepEqual(dimensions(bytes, expectedFormat), [width, 600])
  return { id: file.id, bytes: bytes.length }
}

async function verifyImageRun(page, path, id, input, width, inputFormat, resumed = false) {
  await page.getByRole('status', { name: 'Run status' }).getByText('Completed', { exact: true }).waitFor({ timeout: 120_000 })
  let sse = await page.evaluate(run => window.__vcpImageEvents.filter(event => event.url.includes(`/runs/${run}/events`)).length, id)
  if (resumed) {
    // Do not start a second A run just because a dev-server reload interrupted
    // the initial browser observation. Check real replay on the accepted ID.
    sse = await page.evaluate(path => new Promise((resolve, reject) => {
      const stream = new EventSource(path, { withCredentials: true })
      const timer = setTimeout(() => { stream.close(); reject(new Error('SSE replay timed out')) }, 20_000)
      const received = () => { clearTimeout(timer); stream.close(); resolve(1) }
      stream.addEventListener('run_snapshot', received)
      stream.addEventListener('resync', received)
    }), `/api/v1/runs/${id}/events?after_revision=0`)
  }
  assert.ok(sse > 0, 'At least one actual SSE snapshot or resync must arrive.')
  const snapshot = await readSnapshot(page, id)
  assert.equal(snapshot.status, 200)
  assert.equal(snapshot.versionId, path.split('/')[4])
  assert.equal(snapshot.input.original_name, input)
  assert.equal(snapshot.input.image_format, inputFormat)
  assert.ok(snapshot.states.every(status => status === 'SUCCEEDED'))
  assert.equal(snapshot.results.length, 1)
  const final = snapshot.results[0].upload
  const intermediateArtifact = snapshot.intermediate.find(item => item.upload.image_format === 'PNG')
  const intermediate = intermediateArtifact?.upload
  assert.ok(intermediate, 'Expected intermediate PNG.')
  await evidence(page, 'run-' + input.replace(/\.[^.]+$/, ''))
  const result = await downloadImage(page, final, 'Results', 'JPEG', width)
  await page.getByRole('button', { name: 'Resize · Succeeded', exact: true }).click()
  const attemptName = await page.locator('[data-attempt-id="' + intermediateArtifact.source_attempt_id + '"]').getAttribute('aria-label')
  const resize = await downloadImage(page, intermediate, attemptName, 'PNG', width)
  await page.getByRole('button', { name: 'Back to run' }).click()
  console.log(`${input}: final JPEG ${width}×600 (${result.bytes} B), intermediate PNG ${width}×600 (${resize.bytes} B), ${resumed ? 'SSE replay confirmed on existing run' : `${sse} live SSE snapshots/resync events`}.`)
  return { id, files: [result.id, resize.id] }
}

async function runImage(page, path, input, width, inputFormat) {
  await page.goto(origin + path)
  await page.getByRole('heading', { name: 'Input file' }).waitFor()
  await page.getByRole('region', { name: 'Input file' }).locator('input[type=file]').setInputFiles(fixture(input))
  const accepted = page.waitForResponse(r => r.url() === endpoint('/runs') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Run workflow' }).click({ timeout: 60_000 })
  const response = await accepted
  assert.equal(response.status(), 201)
  const { run_id: id } = await response.json()
  console.log(`${input}: accepted run ${id}`)
  assert.equal(response.request().postDataJSON().workflow_version_id, path.split('/')[4])
  return verifyImageRun(page, path, id, input, width, inputFormat)
}

test('Staging IMAGE Resize/Export, two inputs, SSE, downloads and owner isolation', { timeout: 420_000 }, async () => {
  const [owner, viewer] = await credentials()
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  try {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    page.setDefaultTimeout(30_000)
    await page.addInitScript(() => {
      window.__vcpImageEvents = []
      const Native = window.EventSource
      window.EventSource = class extends Native {
        constructor(url, options) {
          super(url, options)
          for (const type of ['run_snapshot', 'resync']) this.addEventListener(type, () => window.__vcpImageEvents.push({ url: String(url), type }))
        }
      }
    })
    await login(page, owner)
    let path, a
    const existing = process.env.VCP_STAGING_IMAGE_EXISTING_RUN_A
    if (existing) {
      assert.match(existing, /^[0-9a-f-]{36}$/i)
      await page.goto(origin + `/runs/${existing}`)
      await page.getByRole('status', { name: 'Run status' }).getByText('Completed', { exact: true }).waitFor()
      const snapshot = await readSnapshot(page, existing)
      assert.equal(snapshot.status, 200)
      path = `/workflows/${snapshot.workflowId}/versions/${snapshot.versionId}/launch`
      a = await verifyImageRun(page, path, existing, 'landscape.png', 800, 'PNG', true)
    } else {
      path = await createImageWorkflow(page)
      a = await runImage(page, path, 'landscape.png', 800, 'PNG')
    }
    const b = await runImage(page, path, 'portrait.jpg', 300, 'JPEG')
    assert.notEqual(a.id, b.id)
    const other = await (await browser.newContext()).newPage()
    await login(other, viewer)
    for (const run of [a, b]) {
      const denied = other.waitForResponse(r => r.url() === endpoint(`/runs/${run.id}`) && r.request().method() === 'GET')
      await other.goto(origin + `/runs/${run.id}`)
      assert.equal((await denied).status(), 404)
      await other.getByRole('alert').getByText('This run is unavailable.').waitFor()
      for (const id of run.files) {
        const status = await other.evaluate(async path => (await fetch(path, { credentials: 'include' })).status, `/api/v1/uploads/${id}/download`)
        assert.equal(status, 404)
      }
    }
    console.log('Both cross-account run links and all four outputs returned HTTP 404.')
  } finally {
    await browser.close()
  }
})
