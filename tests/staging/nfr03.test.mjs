import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { isAbsolute, relative, join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { clockBounds, evaluateSession, normalizeTerminalStatus } from './nfr03/evaluate.mjs'
import { createChain, instrument, login, readEvidence, sampleClock, startControl, viewport } from './nfr03/browser.mjs'

const origin = process.env.VCP_NFR03_ORIGIN ?? 'http://127.0.0.1:5173'
const entry = new URL('../../', import.meta.url)
const fixture = fileURLToPath(new URL('../../fixtures/input-valid.csv', import.meta.url))
const json = value => JSON.stringify(value, null, 2) + '\n'

async function ownerAccount() {
  const path = process.env.VCP_SMOKE_ACCOUNTS_FILE
  assert.ok(path && isAbsolute(path), 'Specify an absolute VCP_SMOKE_ACCOUNTS_FILE outside the worktree.')
  const absolute = await realpath(path)
  const rel = relative(fileURLToPath(entry), absolute)
  assert.ok(rel.startsWith('../') || isAbsolute(rel), 'Keep real account credentials outside the repository.')
  const { accounts } = JSON.parse(await readFile(absolute, 'utf8'))
  assert.ok(Array.isArray(accounts) && accounts.length === 2 && accounts.every(a => typeof a.email === 'string' && typeof a.password === 'string' && a.password.length > 0) && accounts[0].email !== accounts[1].email, 'Provide distinct owner and viewer test accounts.')
  return accounts[0]
}

const safeError = (error, account, phase) => {
  let message = String(error?.message ?? 'Unknown failure')
  for (const secret of [account.email, account.password]) message = message.replaceAll(secret, '[redacted]')
  return { phase, name: String(error?.name ?? 'Error'), message: message.slice(0, 2500) }
}

async function acceptedByRequest(page, versionId, requestKey) {
  if (!requestKey) return null
  return page.evaluate(async ({ versionId, requestKey }) => {
    const response = await fetch(`/api/v1/workflow-versions/${encodeURIComponent(versionId)}/runs/by-request/${encodeURIComponent(requestKey)}`, { credentials: 'include', cache: 'no-store' })
    const body = response.ok ? await response.json() : null
    return body?.workflow_version_id === versionId && typeof body.run_id === 'string' ? body.run_id : null
  }, { versionId, requestKey }).catch(() => null)
}

async function takeSession({ browser, account, chain, out, number, acceptedRuns }) {
  const context = await browser.newContext({ viewport, locale: 'en-US', timezoneId: 'UTC', deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  const submit = { requestKey: null, requestCount: 0, responseStatus: null, runId: null }
  let phase = 'instrument', error = null, terminalStatus = null, terminalUiText = null, rendered = [], control = [], visibilityEvents = [], controlState = null
  let sessionClock = [], userAgent = null, outputVerified = false
  const checkpoint = async () => {
    if (submit.runId && !acceptedRuns.some(record => record.runId === submit.runId)) {
      acceptedRuns.push({ session: number, runId: submit.runId, requestKey: submit.requestKey, recordedAt: new Date().toISOString() })
    }
    await writeFile(join(out, 'accepted-runs.json'), json(acceptedRuns))
    await writeFile(join(out, `session-${number}-checkpoint.json`), json({ number, phase, submit }))
  }
  try {
    await instrument(page)
    phase = 'login'
    await login(page, origin, account)
    phase = 'launch-page'
    await page.goto(origin + chain.launchPath)
    await page.getByRole('heading', { name: 'Input file' }).waitFor()
    userAgent = await page.evaluate(() => navigator.userAgent)
    assert.equal(await page.evaluate(() => document.visibilityState), 'visible')
    phase = 'clock-before'
    // Same Runs-service route, a fresh nonexistent UUID is read-only and must be 404.
    sessionClock.push(...await sampleClock(page, `/api/v1/runs/${randomUUID()}`, 'before', 404))
    phase = 'upload/forecast'
    await page.getByRole('region', { name: 'Input file' }).locator('input[type=file]').setInputFiles(fixture)
    const runButton = page.getByRole('button', { name: 'Run workflow' })
    await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(b => b.classList.contains('launch-button') && b.textContent?.includes('Run workflow') && !b.disabled), null, { timeout: 60_000 })
    await page.locator('.launch-page').screenshot({ path: join(out, `session-${number}-before-run.png`) })
    page.on('request', request => {
      if (request.url() === `${origin}/api/v1/runs` && request.method() === 'POST') {
        submit.requestCount++
        submit.requestKey = request.postDataJSON()?.request_key ?? submit.requestKey
      }
    })
    phase = 'single-run-submission'
    const response = page.waitForResponse(r => r.url() === `${origin}/api/v1/runs` && r.request().method() === 'POST', { timeout: 45_000 }).catch(() => null)
    // Never click Run twice. If the response is ambiguous, attempt READ-only
    // recovery on this exact request key and preserve any accepted run ID.
    await runButton.click({ timeout: 45_000 })
    const result = await response
    if (result) {
      submit.responseStatus = result.status()
      if (result.status() === 201) {
        const body = await result.json()
        if (typeof body.run_id === 'string') {
          submit.runId = body.run_id
          await checkpoint()
        }
        assert.equal(body.workflow_version_id, chain.versionId)
        assert.equal(body.priority, 'BALANCED')
      }
    }
    if (!submit.runId) {
      submit.runId = await acceptedByRequest(page, chain.versionId, submit.requestKey)
      await checkpoint()
    }
    assert.ok(submit.runId, 'One submission was attempted but no accepted run ID could be verified; do not resubmit.')
    assert.equal(submit.requestCount, 1, 'Expected exactly one POST /runs.')
    phase = 'control-SSE'
    await startControl(page, submit.runId)
    phase = 'await-rendered-terminal'
    await page.waitForURL(`${origin}/runs/${submit.runId}`, { timeout: 45_000 })
    await page.getByRole('status', { name: 'Run status' }).getByText(/^(Completed|Failed|Cancelled)$/, { exact: true }).waitFor({ timeout: 180_000 })
    terminalUiText = await page.getByRole('status', { name: 'Run status' }).innerText()
    terminalStatus = normalizeTerminalStatus(terminalUiText)
    assert.ok(terminalStatus, 'Actual terminal label is not recognized.')
    await page.waitForFunction(() => window.__vcpNfr03?.controlState === 'terminal', null, { timeout: 45_000 })
    // Permit the app's post-render two-frame callback on the terminal snapshot.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))))
    phase = 'clock-after'
    sessionClock.push(...await sampleClock(page, `/api/v1/runs/${submit.runId}`, 'after', 200))
    phase = 'result-verification'
    // This GET validates the completed result only. Its observed_at is NOT
    // the transition timestamp; only the independent recorded control SSE is.
    const resultMeta = await page.evaluate(async ({ runId, versionId }) => {
      const response = await fetch(`/api/v1/runs/${runId}`, { credentials: 'include', cache: 'no-store' })
      const body = await response.json()
      return { status: response.status, runStatus: body.run?.status, versionMatch: body.run?.workflow_version_id === versionId,
        nodeCount: body.nodes?.length, allSucceeded: body.nodes?.every(n => n.status === 'SUCCEEDED'), resultAvailable: body.results?.some(r => r.upload?.availability?.can_download) }
    }, { runId: submit.runId, versionId: chain.versionId })
    outputVerified = resultMeta.status === 200 && resultMeta.runStatus === 'SUCCEEDED' && resultMeta.versionMatch &&
      resultMeta.nodeCount === 10 && resultMeta.allSucceeded && resultMeta.resultAvailable
    await page.locator('.run-page').screenshot({ path: join(out, `session-${number}-terminal.png`) })
    phase = 'finished'
  } catch (failure) {
    error = safeError(failure, account, phase)
    // One read-only recovery of a previously accepted run. Never start a new
    // submission or navigate to replay UI frames as if they were live evidence.
    if (!submit.runId && submit.requestKey) {
      submit.runId = await acceptedByRequest(page, chain.versionId, submit.requestKey)
      await checkpoint().catch(() => {})
    }
    if (submit.runId && !page.isClosed() && page.url() === `${origin}/runs/${submit.runId}`) {
      try {
        await startControl(page, submit.runId)
        await page.waitForFunction(() => window.__vcpNfr03?.controlState === 'terminal', null, { timeout: 20_000 }).catch(() => {})
        if (!sessionClock.some(sample => sample.phase === 'after')) sessionClock.push(...await sampleClock(page, `/api/v1/runs/${submit.runId}`, 'after', 200))
        await page.locator('.run-page').screenshot({ path: join(out, `session-${number}-partial.png`) }).catch(() => {})
      } catch { /* Missing evidence remains missing. */ }
    }
  } finally {
    const actualEvidence = await readEvidence(page).catch(() => null)
    if (actualEvidence) ({ rendered, control, visibilityEvents, controlState } = actualEvidence)
    await context.close()
  }
  const evaluation = evaluateSession({ runId: submit.runId, expectedNodes: chain.expectedNodes, control, rendered,
    clockSamples: sessionClock, terminalStatus, expectedVersionId: chain.versionId })
  const sessionReport = { number, submit, phase, error, terminalUiText, terminalStatus, outputVerified, userAgent, controlState,
    visibilityEvents, clockSamples: sessionClock, control, rendered, evaluation }
  await writeFile(join(out, `session-${number}.json`), json(sessionReport))
  console.log(`NFR03 session ${number}: accepted=${Boolean(submit.runId)}, outcome=${terminalStatus ?? 'unverified'}, ${evaluation.passed}/20 within bound, clock=${evaluation.clock.usable ? `±${evaluation.clock.uncertaintyMs} ms` : 'unverified'}`)
  return sessionReport
}

// Deterministic evaluator self-check, not acceptance evidence, no network/Chromium.
test('NFR03 evaluator does not reconstruct missing revisions, and conservatively bounds HTTP Date uncertainty', () => {
  assert.equal(normalizeTerminalStatus('✓\nSUCCEEDED'), 'SUCCEEDED')
  assert.equal(normalizeTerminalStatus('Completed'), 'SUCCEEDED')
  assert.equal(normalizeTerminalStatus('Not completed'), null)
  assert.equal(normalizeTerminalStatus('!\nFailed'), 'FAILED')
  assert.equal(normalizeTerminalStatus('×\nCancelled'), 'CANCELLED')
  assert.equal(normalizeTerminalStatus('Not succeeded'), null)
  const epoch = Date.parse('2026-12-25T00:00:00Z')
  const runId = 'synthetic-evaluator-only', versionId = 'version-check'
  const nodes = Array.from({ length: 10 }, (_, i) => ({ id: `block-${i}`, title: `Block ${i + 1}` }))
  const states = nodes.map(node => ({ nodeId: node.id, status: 'PENDING' }))
  const control = [], rendered = []
  for (let revision = 0; revision <= 20; revision++) {
    if (revision > 0) states[Math.floor((revision - 1) / 2)].status = revision % 2 ? 'RUNNING' : 'SUCCEEDED'
    const snapshotNodes = structuredClone(states), observedAt = new Date(epoch + 100 * revision).toISOString()
    const row = { type: 'run_snapshot', eventId: String(revision), revision, runId, versionId, observedAt,
      status: revision === 20 ? 'SUCCEEDED' : 'RUNNING', nodes: snapshotNodes }
    control.push(row)
    rendered.push({ runId, revision, observedAt, displayedAtMs: epoch + 100 * revision + 100,
      nodes: snapshotNodes, domNodes: snapshotNodes, domRevision: String(revision), path: `/runs/${runId}`, visibility: 'visible' })
  }
  const sample = (phase, sendMs, seconds, mono) => ({ phase, status: phase === 'before' ? 404 : 200,
    expectedStatus: phase === 'before' ? 404 : 200, date: new Date(epoch + seconds * 1000).toUTCString(), age: 0,
    sendMs: epoch + sendMs, receiveMs: epoch + sendMs + 50, monotonicStartMs: mono, monotonicElapsedMs: 50 })
  const clockSamples = [sample('before', 150, 0, 0), sample('before', 950, 1, 800), sample('after', 3150, 3, 3000)]
  assert.equal(clockBounds(clockSamples).usable, true)
  const evaluate = (control, rendered, clockSamples) => evaluateSession({ runId, expectedVersionId: versionId,
    expectedNodes: nodes, control, rendered, clockSamples, terminalStatus: 'SUCCEEDED' })
  const all = evaluate(control, rendered, clockSamples)
  assert.equal(all.expected, 20)
  assert.equal(all.passed, 20)
  assert.equal(all.successful, true)
  const missing = evaluate(control.filter(s => s.revision !== 2), rendered.filter(s => s.revision !== 7), clockSamples)
  assert.equal(missing.passed, 17)
  assert.equal(missing.rows.filter(r => r.verdict === 'MISSING_CONTROL').length, 2)
  assert.equal(missing.rows.filter(r => r.verdict === 'MISSING_DOM').length, 1)
  const resync = evaluate(control.map(s => s.revision === 3 ? { ...s, type: 'resync' } : s), rendered, clockSamples)
  assert.equal(resync.passed, 19)
  const uncertain = evaluate(control, rendered, clockSamples.filter(s => s.phase === 'before'))
  assert.equal(uncertain.passed, 0)
  assert.ok(uncertain.rows.every(r => r.verdict === 'CLOCK_UNCERTAIN'))
})

// This suite is explicitly opt-in. The general staging test glob MUST NOT
// automatically spend five cloud runs on NFR03.
test('BE09 NFR03 live browser acceptance – five independent successful 10-block runs', {
  skip: process.env.VCP_NFR03_RUN !== '1', timeout: 1_800_000,
}, async () => {
  assert.equal(origin, 'http://127.0.0.1:5173', 'NFR03 accepts only the confirmed local HTTPS staging proxy.')
  const account = await ownerAccount()
  const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-')
  const out = fileURLToPath(new URL(`../../test-results/be09/nfr03/${stamp}/`, import.meta.url))
  await mkdir(out, { recursive: false }).catch(async error => {
    if (error.code !== 'ENOENT') throw error
    await mkdir(out, { recursive: true })
  })
  const frontendSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fileURLToPath(entry), encoding: 'utf8' }).trim()
  const backendSha = process.env.VCP_NFR03_BACKEND_SHA, executorsSha = process.env.VCP_NFR03_EXECUTORS_SHA
  assert.match(backendSha ?? '', /^[0-9a-f]{40}$/i, 'Set exact deployed backend SHA.')
  assert.match(executorsSha ?? '', /^[0-9a-f]{40}$/i, 'Set exact deployed executor SHA.')
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  const metadata = { startedAt: new Date().toISOString(), frontendSha, backendSha, executorsSha, origin,
    profile: 'HTTPS staging · normal connectivity · CSV · Balanced · five independent Chromium contexts', viewport,
    browser: `Chromium ${browser.version()}`, input: { filename: 'input-valid.csv', sha256: createHash('sha256').update(await readFile(fixture)).digest('hex') },
    provenance: 'Backend/executor revision pins supplied by the handoff operator; Caddy Date clocks approximate proxy/backend UTC relation, which is an explicit assumption. No benchmark was rerun on accepted IDs.' }
  await writeFile(join(out, 'metadata.json'), json(metadata))
  let chain
  const sessions = [], acceptedRuns = []
  await writeFile(join(out, 'accepted-runs.json'), json(acceptedRuns))
  try {
    // Setup in a separate context, not one of the five measured sessions.
    const setup = await browser.newContext({ viewport, locale: 'en-US', timezoneId: 'UTC' })
    try {
      const page = await setup.newPage()
      page.setDefaultTimeout(30_000)
      await login(page, origin, account)
      chain = await createChain(page)
      await writeFile(join(out, 'chain.json'), json(chain))
    } finally { await setup.close() }
    for (let number = 1; number <= 5; number++) {
      sessions.push(await takeSession({ browser, account, chain, out, number, acceptedRuns }))
    }
  } catch (error) {
    await writeFile(join(out, 'fatal-error.json'), json(safeError(error, account, chain ? 'session-loop' : 'setup')))
  } finally {
    await browser.close()
  }
  const passed = sessions.reduce((sum, session) => sum + session.evaluation.passed, 0)
  const successfulSessions = sessions.filter(session => session.evaluation.successful && session.outputVerified).length
  const verdict = sessions.length === 5 && successfulSessions === 5 && acceptedRuns.length === 5 && passed >= 95 ? 'PASS' : 'NOT_MET'
  const rows = sessions.flatMap(session => session.evaluation.rows.map(row => ({ session: session.number, ...row })))
  const report = { ...metadata, endedAt: new Date().toISOString(), chainVersionId: chain?.versionId ?? null,
    acceptedRunIds: acceptedRuns.map(record => record.runId), sessionsMeasured: sessions.length, successfulSessions,
    expectedTransitions: 100, measuredTransitionRows: rows.length, unexecutedTransitions: Math.max(0, 100 - rows.length),
    passedTransitions: passed, requiredPasses: 95, maxLatencyMs: 2000, verdict,
    measuredKinds: ['PENDING → RUNNING (block start)', 'RUNNING → SUCCEEDED (block completion)'],
    excluded: ['Network recovery', 'Error/SKIPPED UI', 'Cancellation: real API unavailable'],
    sessions: sessions.map(s => ({ number: s.number, runId: s.submit.runId, phase: s.phase, terminalStatus: s.terminalStatus,
      outputVerified: s.outputVerified, passed: s.evaluation.passed, expected: s.evaluation.expected, clock: s.evaluation.clock,
      controlUniqueRevisions: s.evaluation.controlUniqueRevisions, error: s.error })), transitions: rows }
  await writeFile(join(out, 'report.json'), json(report))
  const csvEscape = value => `"${String(value ?? '').replaceAll('"', '""')}"`
  const columns = ['session', 'runId', 'nodeId', 'nodeTitle', 'transition', 'previousRevision', 'revision', 'observedAt', 'displayedAt', 'latencyEstimateMs', 'latencyLowerMs', 'latencyUpperMs', 'verdict', 'reason']
  await writeFile(join(out, 'transitions.csv'), [columns.join(','), ...rows.map(row => columns.map(key => csvEscape(row[key])).join(','))].join('\n') + '\n')
  console.log(`NFR03 ${verdict}: ${passed}/100 transitions within conservative 2s bound; ${successfulSessions}/5 successful sessions. Evidence: ${out}`)
  assert.equal(verdict, 'PASS', `NFR03 ${verdict}; ${passed}/100, ${successfulSessions}/5 successful sessions. Inspect report and accepted IDs; do not automatically rerun.`)
})
