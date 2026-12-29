import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { performance } from 'node:perf_hooks'
import { test } from 'node:test'
import { chromium } from 'playwright'

// BE-09 B2, ACCEPTANCE_RU.md: this is intentionally a preliminary A_P measurement.
// A_WS (matched AWS Workflow Studio measurements) is unknown, never inferred.
// OPT-IN ONLY: creates three real staging runs, one per fresh authorized browser session.
const enabled = process.env.VCP_BE09_B2 === '1'
const workflowName = process.env.VCP_STAGING_WORKFLOW ?? 'Local smoke CSV'
const expectedFixtureHash = 'fb1c8af7d69856ec6329e03bcd2685e1f3f5d20acc3cce0ac4ffe0f91ec17afa'
const repository = fileURLToPath(new URL('../../', import.meta.url))
const csvB = fileURLToPath(new URL('../../fixtures/input-repeat.csv', import.meta.url))
const viewport = { width: 1440, height: 900 }
const ms = value => Math.round(value * 10) / 10
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const ref = value => hash(value).slice(0, 16)
const stepFields = ['trial', 'tool', 'step_no', 'action', 'counted', 'elapsed_ms', 'evidence']
const trialFields = ['trial', 'A_P', 'A_WS', 'accepted', 'verdict']
const csvField = value => {
  const text = value == null ? '' : String(value)
  return /[,"\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
}
const csvTable = (fields, rows) => [fields.join(','), ...rows.map(row => fields.map(field => csvField(row[field])).join(','))].join('\n') + '\n'
const actionCount = rows => rows.reduce((count, row) => count + row.counted, 0)
const openVerdict = (accepted, A_P) => !accepted
  ? 'OPEN: no accepted run; A_WS not measured'
  : `OPEN: A_WS not measured; A_P ${A_P <= 6 ? 'within' : 'exceeds'} 6-action threshold`
const revision = () => {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repository, encoding: 'utf8' }).trim() }
  catch { return 'unknown' }
}

async function credentials() {
  const supplied = process.env.VCP_SMOKE_ACCOUNTS_FILE
  assert.ok(supplied && isAbsolute(supplied), 'An absolute VCP_SMOKE_ACCOUNTS_FILE outside the worktree is required.')
  const resolved = await realpath(supplied)
  const rel = relative(await realpath(repository), resolved)
  assert.ok(rel.startsWith('..' + sep) || isAbsolute(rel), 'Keep real account credentials outside the repository.')
  const { accounts } = JSON.parse(await readFile(resolved, 'utf8'))
  const owner = accounts?.[0]
  assert.ok(typeof owner?.email === 'string' && typeof owner?.password === 'string' && owner.password.length > 0, 'An owner test account is required.')
  return owner
}

function configuredOrigin() {
  const configured = process.env.VCP_B2_ORIGIN
  assert.ok(configured, 'Set VCP_B2_ORIGIN to the authorized local staging proxy URL.')
  const url = new URL(configured)
  // Never send staging account credentials to an arbitrary or public origin.
  assert.ok(url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password,
    'Use the authorized loopback staging frontend (http://127.0.0.1:PORT).')
  return url.origin
}

async function login(page, owner, origin) {
  await page.goto(origin)
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Password').fill(owner.password)
  const response = page.waitForResponse(r => r.url() === origin + '/api/v1/auth/login' && r.request().method() === 'POST')
  const [accepted] = await Promise.all([response, page.getByRole('button', { name: 'Sign in', exact: true }).click()])
  assert.equal(accepted.status(), 200, 'Staging owner login did not succeed.')
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
}

function workflowEvidenceScope(page, actions) {
  // Grid cards and list rows expose the same exact action button. Scope the
  // image to that workflow in either layout, without changing user view state.
  return page.getByRole('article').filter({ has: actions })
    .or(page.getByRole('row').filter({ has: actions }))
}

async function optionalShot(locator, filename, directory) {
  try {
    // Capture only the scoped workflow card/row/run badge, not login fields, account header,
    // browser chrome, network details, cookies, or any unrelated workflow data.
    await locator.screenshot({ path: join(directory, filename), timeout: 5000, animations: 'disabled' })
    return filename
  } catch { return 'screenshot unavailable' }
}

function watchNetwork(page, origin) {
  const records = new Map()
  const runPosts = []
  const unexpectedApiOrigins = new Set()
  const known = url => url.pathname === '/api/v1/uploads' ? 'upload'
    : /^\/api\/v1\/workflow-versions\/[^/]+\/forecasts$/.test(url.pathname) ? 'forecast'
      : url.pathname === '/api/v1/runs' ? 'submit' : null
  page.on('request', request => {
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/v1/')) return
    if (url.origin !== origin) { unexpectedApiOrigins.add(url.origin); return }
    const type = known(url)
    if (type !== null && request.method() === 'POST') {
      records.set(request, { type, started: performance.now(), received: null, status: null })
      if (type === 'submit') runPosts.push(request)
    }
  })
  page.on('response', response => {
    const record = records.get(response.request())
    if (record) { record.received = performance.now(); record.status = response.status() }
  })
  return {
    records, runPosts, unexpectedApiOrigins,
    response(type, timeout = 45_000) {
      return page.waitForResponse(response => response.request().method() === 'POST' &&
        new URL(response.url()).origin === origin && known(new URL(response.url())) === type, { timeout })
    },
    time(response) {
      const record = records.get(response.request())
      return record?.received == null ? null : ms(record.received - record.started)
    },
  }
}

async function trial(browser, owner, origin, pinnedVersion, number, directory, steps, details) {
  const context = await browser.newContext({ viewport, acceptDownloads: false })
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  const trace = watchNetwork(page, origin)
  let phase = 'login/setup'
  let started
  let finished
  let versionId
  let runId
  let accepted = false
  let setupMs
  let listShot = 'not captured'
  let acceptedShot = 'not captured'
  let failure = null
  let terminal = null
  const rows = []
  const add = (action, counted, elapsed_ms, evidence) => {
    const row = { trial: number, tool: 'VCP', step_no: rows.length + 1, action, counted, elapsed_ms, evidence }
    rows.push(row); steps.push(row)
  }
  const action = async (label, locator, evidence) => {
    const start = performance.now()
    await locator.click()
    add(label, 1, ms(performance.now() - start), evidence)
  }
  try {
    const setupStarted = performance.now()
    await login(page, owner, origin)
    const actions = page.getByRole('button', { name: `Actions for ${workflowName}`, exact: true })
    const choose = page.getByRole('menuitem', { name: 'Run with new file…', exact: true })
    await actions.waitFor()
    assert.equal(await actions.count(), 1, 'Expected exactly one saved CSV workflow.')
    // Read-only, pre-measurement pin check. Fail before opening picker or creating uploads/runs.
    const listedVersion = await page.evaluate(async name => {
      const response = await fetch('/api/v1/workflows', { credentials: 'include' })
      if (!response.ok) return null
      const result = await response.json()
      const entries = result.items?.filter(workflow => workflow.name === name) ?? []
      return entries.length === 1 ? entries[0].latest_version?.id ?? null : null
    }, workflowName)
    assert.ok(listedVersion === pinnedVersion, 'The saved CSV workflow does not match the authorized pinned version.')
    // This captures only the target synthetic card or row before measurement starts.
    listShot = await optionalShot(workflowEvidenceScope(page, actions), `trial-${number}-list.png`, directory)
    setupMs = ms(performance.now() - setupStarted)
    phase = 'saved list / file picker'
    started = performance.now()
    add('Start: authorized saved-workflow list', 0, 0, listShot)

    await action('Open workflow actions', actions, 'Workflow card actions menu')
    const picker = page.waitForEvent('filechooser', { timeout: 15_000 })
    const chooseStarted = performance.now()
    let chooser
    ;[chooser] = await Promise.all([picker, choose.click()])
    add('Click Run with new file…', 1, ms(performance.now() - chooseStarted), 'Saved workflow CTA; native filechooser event observed')

    // Native filesystem dialogs are not automated at OS gesture granularity by Playwright.
    // setFiles is invoked on the real picker, NOT via a demo sample shortcut. Count selection
    // and confirmation separately/readily conservatively; do not invent two human timings.
    const uploadAndForecast = Promise.all([trace.response('upload'), trace.response('forecast')])
    void uploadAndForecast.catch(() => {})
    const fileStarted = performance.now()
    await chooser.setFiles(csvB)
    add('Select local CSV B in native picker (emulated)', 1, null, `${basename(csvB)}; SHA-256 ${expectedFixtureHash}; Playwright setFiles, not individually timed`)
    add('Confirm selected file in native picker (emulated)', 1, null, 'Same setFiles operation; conservatively counted as a separate user confirmation; not individually timed')
    add('Combined automated file-picker injection', 0, ms(performance.now() - fileStarted), 'Automation wall time only, not a measured native dialog interaction time')

    phase = 'upload / forecast'
    const [upload, forecast] = await uploadAndForecast
    add('Wait: upload and backend response', 0, trace.time(upload), `POST /uploads → HTTP ${upload.status()}; browser request-to-response`)
    assert.equal(upload.status(), 201, 'Ordinary file upload must be accepted.')
    const uploadDto = await upload.json()
    assert.ok(uploadDto.original_name === basename(csvB) && uploadDto.media_kind === 'CSV', 'Upload is not confirmed as the ordinary CSV B.')
    add('Wait: forecast and backend response', 0, trace.time(forecast), `POST /workflow-versions/:id/forecasts → HTTP ${forecast.status()}; browser request-to-response`)
    assert.ok([200, 201].includes(forecast.status()), 'Forecast must be returned successfully.')
    const forecastDto = await forecast.json()
    await page.getByRole('heading', { name: 'Input file' }).waitFor()
    const path = new URL(page.url()).pathname
    assert.match(path, /^\/workflows\/[^/]+\/versions\/[^/]+\/launch$/, 'Launch must use an existing saved version.')
    versionId = decodeURIComponent(path.split('/')[4])
    assert.ok(versionId === pinnedVersion, 'The opened version changed after preflight; do not submit.')
    assert.ok(forecastDto.workflow_version_id === versionId && forecastDto.input_upload_id === uploadDto.id,
      'Forecast must match the selected stored workflow version and ordinary input upload.')

    phase = 'priority / readiness'
    const priority = page.getByRole('region', { name: 'Run settings' }).getByRole('button', { name: /^Priority/ })
    await priority.waitFor()
    const display = (await priority.textContent()) ?? ''
    if (!/Balanced/i.test(display)) {
      await action('Open priority dropdown', priority, 'Actual UI click; initial priority was not Balanced')
      await action('Choose Balanced priority', page.getByRole('menuitemradio', { name: /Balanced/i }), 'Actual confirmed option selection')
    } else add('Keep default Balanced priority', 0, 0, 'No user gesture required')
    const runButton = page.getByRole('button', { name: 'Run workflow', exact: true })
    const readyStarted = performance.now()
    await runButton.click({ trial: true, timeout: 45_000 })
    add('Wait: Run workflow becomes actionable', 0, ms(performance.now() - readyStarted), 'Playwright trial actionability check; no click dispatched')

    phase = 'submit once / accepted response'
    assert.equal(trace.runPosts.length, 0, 'No run must be submitted before the counted start gesture.')
    const submitted = trace.response('submit')
    void submitted.catch(() => {})
    await action('Click Run workflow', runButton, 'Exactly one UI click; no forced retry or direct API submission')
    const acceptance = await submitted
    finished = trace.records.get(acceptance.request())?.received ?? performance.now()
    add('Wait: run acceptance', 0, trace.time(acceptance), `POST /runs → HTTP ${acceptance.status()}; browser request-to-response`)
    assert.equal(acceptance.status(), 201, 'A new run needs HTTP 201 acceptance.')
    const dto = await acceptance.json()
    const body = acceptance.request().postDataJSON()
    assert.ok(typeof dto.run_id === 'string' && /^[a-f0-9-]{36}$/i.test(dto.run_id), 'Acceptance must include a run ID.')
    // Capture the accepted identity before evidence assertions; never retry accepted work.
    runId = dto.run_id
    accepted = true
    assert.ok(dto.workflow_version_id === versionId && body.workflow_version_id === versionId &&
      dto.input_upload_id === uploadDto.id && body.input_upload_id === uploadDto.id &&
      body.forecast_id === forecastDto.id && dto.priority === 'BALANCED' && body.priority === 'BALANCED',
    'Acceptance must use the same stored version, uploaded CSV B, matching forecast, and Balanced priority.')
    add('Finish: service accepted the run', 0, 0, `run_ref=${ref(runId)}; version_ref=${ref(versionId)}; acceptance HTTP 201; one user submit`)

    // Evidence collection after acceptance is outside the measured interval; never wait for
    // completion and never submit again. A scoped status badge is optional evidence only.
    phase = 'verify one run / after finish'
    await page.waitForURL(url => url.pathname === `/runs/${encodeURIComponent(runId)}`, { timeout: 15_000 })
    acceptedShot = await optionalShot(page.getByRole('status', { name: 'Run status' }), `trial-${number}-accepted.png`, directory)
    assert.equal(trace.runPosts.length, 1, 'Expected exactly one POST /runs in this session.')
    assert.equal(trace.unexpectedApiOrigins.size, 0, 'No browser API request may bypass the authorized loopback proxy.')
  } catch (error) {
    // Do not surface Playwright stacks/call logs: login fill failures may echo credential values.
    // Phase is a fixed sanitized label; do not print response bodies, raw URLs, request keys or IDs.
    failure = `${phase} (${error instanceof Error ? error.name : 'Error'})`
    add('Measurement stopped; no retry attempted', 0, null, failure)
  } finally {
    // Read-only post-finish observation only, never included in the B2 action/time window.
    // Do not start the next workload until this accepted run is terminal.
    if (runId) {
      const pollStarted = performance.now()
      try {
        while (performance.now() - pollStarted < 90_000) {
          const observed = await page.evaluate(async id => {
            const response = await fetch('/api/v1/runs/' + encodeURIComponent(id), { credentials: 'include' })
            if (!response.ok) return null
            return (await response.json()).run?.status ?? null
          }, runId)
          if (['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(observed)) { terminal = observed; break }
          await new Promise(resolve => setTimeout(resolve, 750))
        }
      } catch { /* do not print staging response or browser call logs */ }
      add('Post-finish: read-only terminal observation (excluded from measurement)', 0, ms(performance.now() - pollStarted), terminal ?? 'Terminal not observed')
      if (!terminal && !failure) failure = 'accepted run terminal state not observed within read-only poll timeout'
    }
    await context.close()
    const A_P = actionCount(rows)
    if (trace.runPosts.length > 1 && !failure) failure = 'duplicate POST /runs observed; measurement invalid'
    details.push({ trial: number, A_P, accepted, setup_ms: setupMs ?? null,
      elapsed_ms: started == null ? null : ms((finished ?? performance.now()) - started),
      upload_wait_ms: rows.find(row => row.action.startsWith('Wait: upload'))?.elapsed_ms ?? null,
      forecast_wait_ms: rows.find(row => row.action.startsWith('Wait: forecast'))?.elapsed_ms ?? null,
      acceptance_wait_ms: rows.find(row => row.action.startsWith('Wait: run acceptance'))?.elapsed_ms ?? null,
      run_ref: runId ? ref(runId) : null, version_ref: versionId ? ref(versionId) : null,
      run_posts: trace.runPosts.length, terminal_status: terminal, screenshots: { list: listShot, accepted: acceptedShot }, failure })
    return { accepted, A_P, versionId, runId, terminal, failure }
  }
}

test('B2 screenshot scope is unique and captures the selected card or row', async () => {
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  try {
    const page = await browser.newPage({ viewport })
    const actions = page.getByRole('button', { name: 'Actions for Target CSV', exact: true })
    for (const html of [
      '<ul><li><article aria-label="Target CSV"><button>Actions for Target CSV</button></article></li><li><article><button>Actions for Other</button></article></li></ul>',
      '<table><tbody><tr><td><button>Actions for Target CSV</button></td></tr><tr><td><button>Actions for Other</button></td></tr></tbody></table>',
    ]) {
      await page.setContent(html)
      const scope = workflowEvidenceScope(page, actions)
      assert.equal(await scope.count(), 1)
      assert.equal(await scope.getByRole('button').count(), 1)
      assert.ok((await scope.screenshot({ animations: 'disabled' })).length > 8)
    }
  } finally { await browser.close() }
})

test('B2 report format counts emulated picker selection and confirmation separately, leaves baseline open', () => {
  const rows = [0, 1, 1, 1, 0, 1, 0].map((counted, index) => ({ trial: 1, tool: 'VCP', step_no: index + 1,
    action: index === 1 ? 'Click "Run", now' : 'step', counted, elapsed_ms: counted ? null : 0, evidence: 'synthetic reporter example' }))
  assert.equal(actionCount(rows), 4)
  assert.equal(csvTable(stepFields, rows).split('\n')[0], 'trial,tool,step_no,action,counted,elapsed_ms,evidence')
  assert.ok(csvTable(stepFields, rows).includes('"Click ""Run"", now"'))
  assert.equal(openVerdict(true, 4), 'OPEN: A_WS not measured; A_P within 6-action threshold')
  assert.equal(openVerdict(true, 7), 'OPEN: A_WS not measured; A_P exceeds 6-action threshold')
  assert.ok(csvTable(trialFields, [{ trial: 1, A_P: 4, A_WS: null, accepted: true, verdict: openVerdict(true, 4) }]).includes('1,4,,true,OPEN:'))
})

test('BE-09 B2: three preliminary A_P measurements on real staging (A_WS unavailable)', {
  skip: !enabled && 'Opt-in using VCP_BE09_B2=1; this test creates three staging runs.', timeout: 360_000,
}, async () => {
  const origin = configuredOrigin()
  const privateIds = process.env.VCP_B2_PRIVATE_RUN_IDS_FILE
  if (privateIds) {
    assert.ok(isAbsolute(privateIds), 'Private run-id file must be absolute.')
    const folder = await realpath(dirname(privateIds))
    const rel = relative(await realpath(repository), folder)
    assert.ok(rel.startsWith('..' + sep) || isAbsolute(rel), 'Keep raw run IDs outside the repository.')
  }
  const pinnedVersion = process.env.VCP_B2_VERSION_ID
  assert.ok(typeof pinnedVersion === 'string' && /^[a-f0-9-]{36}$/i.test(pinnedVersion), 'Set the authorized pinned VCP_B2_VERSION_ID before running.')
  assert.equal(hash(await readFile(csvB)), expectedFixtureHash, 'CSV B must match the handoff fixture SHA-256.')
  let owner
  try { owner = await credentials() } catch { throw new Error('B2 owner credential file is missing, invalid, or not outside the repository.') }
  // A fresh run directory avoids overwriting earlier evidence. CSV and JSON contain only synthetic
  // workflow data, action metadata, HTTP codes and one-way identifier references.
  const date = new Date().toISOString()
  const directory = join(repository, 'test-results', 'be09', 'b2', `${date.replaceAll(':', '-').replaceAll('.', '-')}-${process.pid}`)
  await mkdir(directory, { recursive: true })
  const steps = []
  const details = []
  const table = []
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  const browserVersion = browser.version()
  let failure = null
  let savedVersion
  const runIds = new Set()
  const acceptedRunIds = []
  try {
    for (let number = 1; number <= 3; number++) {
      if (failure) {
        table.push({ trial: number, A_P: null, A_WS: null, accepted: false, verdict: 'OPEN: not attempted after prior invalid trial; A_WS not measured' })
        continue
      }
      const result = await trial(browser, owner, origin, pinnedVersion, number, directory, steps, details)
      if (result.runId) acceptedRunIds.push({ trial: number, run_id: result.runId, terminal_status: result.terminal })
      table.push({ trial: number, A_P: result.A_P, A_WS: null, accepted: result.accepted, verdict: openVerdict(result.accepted, result.A_P) })
      if (result.failure || !result.accepted) failure = `Trial ${number}: ${result.failure ?? 'not accepted'}`
      else if (savedVersion && result.versionId !== savedVersion) failure = `Trial ${number}: saved version changed`
      else if (runIds.has(result.runId)) failure = `Trial ${number}: duplicate accepted run ID`
      if (!failure && result.accepted) {
        savedVersion ??= result.versionId
        runIds.add(result.runId)
      }
      if (failure) table.at(-1).verdict = 'OPEN: invalid preliminary measurement; A_WS not measured'
    }
  } finally {
    await browser.close()
    const metadata = { date, frontend_sha: revision(), backend_sha: process.env.VCP_STAGING_BACKEND_SHA ?? 'not provided',
      executor_sha: process.env.VCP_STAGING_EXECUTOR_SHA ?? 'not provided', profile: 'real staging through loopback Vite proxy',
      origin, browser: `Chromium ${browserVersion}`, viewport, workflow: workflowName, pinned_version_ref: ref(pinnedVersion), csv: basename(csvB), csv_sha256: expectedFixtureHash,
      convention: 'Count each actual UI click; conservatively count file selection and confirmation separately (emulated together by Playwright); no sample shortcut; setup/login excluded; native dialog step timings unmeasurable. All timings are automation observations; request waits measured from browser request to response.',
      comparison: 'A_WS unavailable; B2 remains open. No AWS Studio measurement, no comparative verdict.', failure, trials: details }
    if (privateIds) await writeFile(privateIds, JSON.stringify(acceptedRunIds, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
    await Promise.all([writeFile(join(directory, 'steps.csv'), csvTable(stepFields, steps)),
      writeFile(join(directory, 'trials.csv'), csvTable(trialFields, table)),
      writeFile(join(directory, 'report.json'), JSON.stringify(metadata, null, 2) + '\n')])
  }
  console.log(`B2 preliminary evidence: ${relative(repository, directory)}`)
  console.log(`A_P=[${table.map(row => row.A_P ?? 'not measured').join(', ')}]; accepted=${table.filter(row => row.accepted).length}/3; A_WS not measured; B2 OPEN.`)
  assert.ok(!failure && runIds.size === 3, failure ?? 'Three distinct accepted runs on one saved version are required.')
  // This is a measurement validity gate ONLY. A_P results and comparative verdict remain in CSV.
})
