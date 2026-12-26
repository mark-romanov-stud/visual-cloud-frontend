import assert from 'node:assert/strict'
import { join, isAbsolute } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { credentials, createEvidence, evidenceDir } from './evidence.mjs'
import { acceptRun, login, ownerGet, openLaunch, terminal, uploadAndForecast } from './browser.mjs'
import { fixture } from './fixtures.mjs'

const optIn = process.env.VCP_BE09_MIDSTREAM === '1'
const versionId = process.env.VCP_BE09_MIDSTREAM_VERSION_ID
const inputFile = process.env.VCP_BE09_MIDSTREAM_FIXTURE ?? fixture('input-valid.csv')
const label = process.env.VCP_BE09_MIDSTREAM_LABEL ?? ''
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))
const terminalStates = ['SUCCEEDED', 'FAILED', 'CANCELLED']

/** An actual browser network interruption (no synthetic responses); one fresh, previously authorized 10-block run only. */
test('BE-09 prolonged live SSE interruption and recovery', { skip: !optIn && 'Set VCP_BE09_MIDSTREAM=1 for one explicitly approved run.', timeout: 240_000 }, async () => {
  assert.match(versionId ?? '', /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i, 'Set VCP_BE09_MIDSTREAM_VERSION_ID to the saved ten-block version.')
  assert.ok(isAbsolute(inputFile), 'Use an absolute synthetic CSV path.')
  assert.match(label, /^[a-zA-Z0-9_-]*$/, 'Evidence label must contain only letters, digits, hyphens or underscores.')
  const accounts = await credentials()
  const evidence = createEvidence(accounts, join(evidenceDir, label ? `midstream-${label}` : 'midstream'))
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  const context = await browser.newContext({ viewport: evidence.report.viewport })
  const page = await context.newPage()
  const fault = { attempted: false, requestedAt: null, offlineAt: null, onlineAt: null, preFrame: null, staleScreenshot: false }
  let done
  const faultDone = new Promise(resolve => { done = resolve })
  let armed = false
  let run
  try {
    evidence.report.browserVersion = browser.version()
    await page.exposeBinding('__be09BeginFault', async (_source, frame) => {
      if (!armed || fault.attempted) return
      fault.attempted = true
      fault.preFrame = frame
      fault.requestedAt = Date.now()
      try {
        await context.setOffline(true)
        fault.offlineAt = Date.now()
        const deadline = fault.offlineAt + 1_800
        try {
          await page.locator('.run-offline').waitFor({ timeout: 1_400 })
          await evidence.screenshot(page, 'network-stale')
          fault.staleScreenshot = true
        } catch { /* No stale DOM evidence; preserve the real outcome. */ }
        await delay(Math.max(0, deadline - Date.now()))
      } catch (error) { fault.error = evidence.redact(error.message) }
      finally {
        await context.setOffline(false).catch(error => { fault.restoreError = evidence.redact(error.message) })
        fault.onlineAt = Date.now()
        done()
      }
    })
    await page.addInitScript(() => {
      const wire = { opened: [], events: [], errors: [], closed: [], stale: [], rendered: [] }
      window.__be09Mid = wire
      const Native = window.EventSource
      window.EventSource = class extends Native {
        constructor(url, options) {
          super(url, options)
          const parsed = new URL(String(url), location.origin)
          wire.opened.push({ path: parsed.pathname, cursor: parsed.searchParams.get('after_revision'), at: Date.now() })
          for (const type of ['run_snapshot', 'resync']) this.addEventListener(type, event => {
            try {
              const snapshot = JSON.parse(event.data)
              wire.events.push({ path: parsed.pathname, type, id: event.lastEventId, revision: snapshot.revision, status: snapshot.run.status, at: Date.now() })
            } catch { /* Payload invalidity remains in app handling. */ }
          })
          this.addEventListener('error', () => wire.errors.push({ path: parsed.pathname, readyState: this.readyState, at: Date.now() }))
        }
        close() { wire.closed.push({ path: new URL(this.url, location.origin).pathname, at: Date.now() }); return super.close() }
      }
      let wasStale = false
      new MutationObserver(() => {
        const element = document.querySelector('.run-offline')
        if (element && !wasStale) wire.stale.push({ at: Date.now(), revision: Number(document.querySelector('[data-revision]')?.getAttribute('data-revision')), warning: element.textContent })
        wasStale = !!element
      }).observe(document, { childList: true, subtree: true, attributes: true })
      let triggered = false
      window.addEventListener('visual-cloud:run-rendered', event => {
        const { runId, revision } = event.detail
        const status = document.querySelector('[aria-label="Run status"] .run-status > span:not([aria-hidden="true"])')?.textContent?.trim()
        const frame = wire.events.find(frame => frame.path === `/api/v1/runs/${runId}/events` && frame.revision === revision && ['ACCEPTED', 'RUNNING'].includes(frame.status))
        wire.rendered.push({ runId, revision, status, at: Date.now() })
        // A terminal frame already received is not an active network-interruption opportunity.
        if (triggered || !frame || !['Accepted', 'Running'].includes(status) || wire.events.some(frame => frame.path === `/api/v1/runs/${runId}/events` && ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(frame.status))) return
        triggered = true
        void window.__be09BeginFault({ runId, revision, status, eventAt: frame.at, renderedAt: Date.now() })
      })
    })
    await login(page, accounts[0])
    const version = await ownerGet(page, `/workflow-versions/${versionId}`)
    assert.equal(version.graph.nodes.length, 10)
    const existing = evidence.journal.midstream?.requestKey || evidence.journal.midstream?.runId
    if (!existing) {
      await openLaunch(page, version)
      const upload = await uploadAndForecast(page, inputFile)
      assert.equal(upload.status, 201)
      armed = true
    }
    run = await acceptRun(page, version, 'midstream', evidence)
    console.log(`Midstream acceptance run ID: ${run.id} (${run.resumed ? 'recovered' : 'fresh'})`)
    const complete = terminal(page, 'Succeeded')
    await Promise.race([faultDone, complete])
    if (fault.attempted) await faultDone
    await complete
    const snapshot = await ownerGet(page, `/runs/${run.id}`)
    assert.equal(snapshot.run.status, 'SUCCEEDED')
    assert.equal(snapshot.run.workflow_version_id, version.id)
    assert.equal(snapshot.nodes.length, 10)
    assert.ok(snapshot.nodes.every(node => node.status === 'SUCCEEDED'))
    await evidence.screenshot(page, 'terminal')
    const wire = await page.evaluate(() => window.__be09Mid)
    const path = `/api/v1/runs/${run.id}/events`
    const events = wire.events.filter(event => event.path === path)
    const errors = wire.errors.filter(event => event.path === path)
    const stale = wire.stale.filter(marker => fault.offlineAt !== null && marker.at >= fault.offlineAt && marker.at <= fault.onlineAt)
    const resumed = events.filter(event => fault.onlineAt !== null && event.at >= fault.onlineAt && event.revision > (fault.preFrame?.revision ?? Number.MAX_SAFE_INTEGER))
    const closed = wire.closed.some(event => event.path === path && fault.onlineAt !== null && event.at >= fault.onlineAt)
    const networkError = errors.some(event => fault.offlineAt !== null && event.at >= fault.offlineAt)
    const proof = !run.resumed && fault.preFrame?.runId === run.id && fault.offlineAt !== null && fault.onlineAt !== null && networkError && stale.length > 0 && resumed.length > 0 && resumed.some(event => terminalStates.includes(event.status)) && closed
    evidence.record('Prolonged live SSE midstream interruption', proof ? 'passed' : 'partial', { runId: run.id, terminal: snapshot.run.status, resumedExistingRun: run.resumed, fault, stale, resumedEvents: resumed, closed, networkError, wire, limitation: proof ? null : 'All proof conditions must hold: live nonterminal rendered frame, actual offline error, stale DOM, newer post-restoration stream revision, terminal event and stream closure. Missing conditions are not inferred.' })
  } catch (error) {
    await context.setOffline(false).catch(() => {})
    const known = run?.id ?? evidence.journal.midstream?.runId
    let terminalStatus = null
    if (known) {
      // Do not start a duplicate. Give the accepted run a bounded chance to finish.
      try { await page.goto('http://127.0.0.1:5173/runs/' + known); await terminal(page, 'Succeeded'); terminalStatus = (await ownerGet(page, `/runs/${known}`)).run.status } catch { /* No terminal evidence yet. */ }
    }
    evidence.record('Prolonged live SSE midstream interruption', 'failed', { runId: known ?? null, terminal: terminalStatus, fault, reason: evidence.redact(error.message) })
    throw error
  } finally { await context.setOffline(false).catch(() => {}); evidence.finish(); await browser.close() }
})
