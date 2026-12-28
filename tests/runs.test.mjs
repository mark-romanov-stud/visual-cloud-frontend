import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { after, before, describe, test } from 'node:test'
import { chromium } from 'playwright'
import { decodeNodeDetails, decodeRunSnapshot, isTerminal } from '../src/runs/model.ts'
import { createRun, fileRecord } from '../mock/runs.mjs'

const origin = process.env.VCP_TEST_URL ?? 'http://127.0.0.1:5173'
const fixture = name => new URL('../fixtures/' + name, import.meta.url)
const endpoint = path => origin + '/api/v1' + path
const { scenarios, save_response, operations } = JSON.parse(await readFile(fixture('ui-scenarios.json'), 'utf8'))
const examples = [
  ['input-valid.csv', 'expected-output.csv'],
  ['input-repeat.csv', 'expected-repeat.csv'],
  ['input-empty-result.csv', 'expected-empty-output.csv'],
  ['input-invalid.csv', null],
]

test('Run contract · accepts published fixtures and rejects mixed revisions', () => {
  const snapshots = scenarios.filter(({ response }) => response?.workflow && 'revision' in response)
  const details = scenarios.filter(({ response }) => response?.execution_id)
  assert.equal(snapshots.length + details.length, 16)
  for (const { response } of snapshots) {
    const decoded = decodeRunSnapshot(response)
    assert.equal(decoded.workflow.version.id, response.run.workflow_version_id)
    assert.equal(decoded.revision, response.revision)
    assert.equal(decoded.results.length, response.results.length)
    assert.equal(decoded.intermediateFiles.length, response.intermediate_files.length)
    assert.throws(() => decodeRunSnapshot({
      ...response, run: { ...response.run, workflow_version_id: 'wrong-id' },
    }))
  }
  for (const { response } of details) {
    const decoded = decodeNodeDetails(response)
    assert.equal(decoded.decisions.length, response.decisions.length)
    assert.equal(decoded.attempts.length, response.attempts.length)
  }
})

test('Run model · exact local executor bytes, skipped blocks and historical graph', { timeout: 10_000 }, async () => {
  const decisionFixture = scenarios.find(({ id }) => id === 'node-selection-fallback').response
  const owner = 'local-verification'
  for (const [name, expected] of examples) {
    const input = fileRecord(owner, await readFile(fixture(name)), name)
    const files = new Map()
    const run = createRun({
      owner, version: save_response, input, forecast: { policy_version_id: 'local-policy' },
      priority: 'BALANCED', operations: operations.items, decisionFixture,
      storeFile: file => files.set(file.dto.id, file),
    })
    const complete = await new Promise(resolve => {
      run.listeners.add(snapshot => { if (isTerminal(snapshot.run.status)) resolve(snapshot) })
    })
    const final = decodeRunSnapshot(complete)
    const detail = decodeNodeDetails(run.nodeDetail(final.workflow.nodes[0].id))
    assert.equal(detail.runId, final.run.id)
    assert.equal(detail.attempts.length, 1)
    assert.deepEqual(decodeRunSnapshot(run.history[0]).workflow, final.workflow)
    assert.equal(final.run.status, expected ? 'SUCCEEDED' : 'FAILED')
    assert.deepEqual(run.history.map(snapshot => snapshot.revision), run.history.map((_, index) => index + 1))
    if (expected) {
      assert.equal(final.results.length, 1)
      assert.equal(final.intermediateFiles.length, 3)
      assert.deepEqual(files.get(final.results[0].file.id).bytes, await readFile(fixture(expected)))
    } else {
      assert.equal(final.results.length, 0)
      assert.equal(final.states.filter(({ status }) => status === 'SKIPPED').length, 3)
    }
  }
})

describe('Run browser · mock API', () => {
  let browser
  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  })
  after(async () => { await browser?.close() })

  async function login(request, email = 'demo@example.test') {
    const response = await request.post(endpoint('/auth/login'), {
      headers: { origin }, data: { email, password: 'demo-password' },
    })
    assert.equal(response.status(), 200)
  }

  async function createWorkflow(request) {
    const response = await request.get(endpoint('/operations'))
    assert.equal(response.status(), 200)
    const catalog = (await response.json()).items
    const { nodes, edges } = save_response.graph
    const idsByCode = new Map(operations.items.map(({ id, code }) => [id, code]))
    const graph = {
      nodes: nodes.map(({ id, operation_version_id, ...node }) => ({
        ...node, client_id: id,
        operation_version_id: catalog.find(entry => entry.code === idsByCode.get(operation_version_id)).id,
      })),
      edges: edges.map(({ source_node_id, target_node_id }) => ({
        source_client_id: source_node_id, target_client_id: target_node_id,
      })),
    }
    const save = await request.post(endpoint('/workflows'), {
      headers: { origin }, data: { name: 'Run browser ' + randomUUID().slice(0, 8), request_key: randomUUID(), graph },
    })
    assert.equal(save.status(), 201)
    return (await save.json()).version.id
  }

  async function startRun(request, versionId, name = 'input-valid.csv') {
    const upload = await request.post(endpoint('/uploads'), {
      headers: { origin }, multipart: {
        upload_request_key: randomUUID(),
        file: { name, mimeType: 'text/csv', buffer: await readFile(fixture(name)) },
      },
    })
    assert.equal(upload.status(), 201)
    const input_upload_id = (await upload.json()).id
    const forecast = await request.post(endpoint(`/workflow-versions/${versionId}/forecasts`), {
      headers: { origin }, data: { input_upload_id },
    })
    assert.equal(forecast.status(), 200)
    const accepted = await request.post(endpoint('/runs'), {
      headers: { origin }, data: {
        workflow_version_id: versionId, input_upload_id,
        priority: 'BALANCED', forecast_id: (await forecast.json()).id, request_key: randomUUID(),
      },
    })
    assert.equal(accepted.status(), 201)
    return (await accepted.json()).run_id
  }

  function runStatus(page, status) {
    return page.getByRole('status', { name: 'Run status' }).getByText(status === 'Succeeded' ? 'Completed' : status, { exact: true })
  }

  test('A06/A07/A10/A13 · terminal display, exact downloads and node details', { timeout: 40_000 }, async (t) => {
    const page = await browser.newPage({ acceptDownloads: true })
    t.after(() => page.close())
    page.setDefaultTimeout(10_000)
    await login(page.request)
    const versionId = await createWorkflow(page.request)
    for (const [name, expected] of examples) {
      const runId = await startRun(page.request, versionId, name)
      await page.goto(origin + '/runs/' + runId)
      const results = page.getByRole('region', { name: 'Results' })
      const downloadButton = results.getByRole('button', { name: 'Download result.csv' })
      if (expected) {
        await runStatus(page, 'Succeeded').waitFor()
        assert.equal(await page.getByRole('region', { name: 'Intermediate files' }).count(), 0)
        const snapshot = await (await page.request.get(endpoint('/runs/' + runId))).json()
        const intermediate = snapshot.intermediate_files[0]
        const block = page.getByRole('button', { name: 'Validate · Succeeded' })
        await block.click()
        const attempt = page.locator('[data-attempt-id="' + intermediate.source_attempt_id + '"]')
        const stepFile = attempt.getByRole('button', { name: 'Download ' + intermediate.upload.original_name })
        await stepFile.waitFor()
        const stepDownload = page.waitForEvent('download')
        await stepFile.click()
        const artifact = await stepDownload
        assert.equal((await readFile(await artifact.path())).length, intermediate.upload.size_bytes)
        await page.getByRole('button', { name: 'Back to run' }).click()
        await runStatus(page, 'Succeeded').waitFor()
        if (process.env.VCP_RUN_SCREENSHOTS && name === 'input-valid.csv') {
          const output = process.env.VCP_RUN_SCREENSHOTS
          await mkdir(output, { recursive: true })
          await page.screenshot({ path: output + '/01-result-desktop.png' })
          await page.setViewportSize({ width: 390, height: 844 })
          await page.screenshot({ path: output + '/02-result-mobile.png' })
          await downloadButton.scrollIntoViewIfNeeded()
          await page.mouse.move(190, 560)
          await page.mouse.wheel(0, 620)
          await page.waitForTimeout(150)
          await page.screenshot({ path: output + '/04-result-mobile-download.png' })
          await block.click()
          await page.getByRole('region', { name: 'Inspect block' }).waitFor()
          await page.screenshot({ path: output + '/03-step-mobile.png' })
          await page.setViewportSize({ width: 1280, height: 800 })
          await page.getByRole('region', { name: 'Inspect block' }).waitFor()
          await page.keyboard.press('Escape')
          await runStatus(page, 'Succeeded').waitFor()
        }
        const downloading = page.waitForEvent('download')
        await downloadButton.click()
        const download = await downloading
        assert.deepEqual(await readFile(await download.path()), await readFile(fixture(expected)))
        await page.route('**/api/v1/uploads/*/download', route => route.fulfill({
          status: 410, json: { error: { code: 'UPLOAD_EXPIRED', message: 'File expired.', field_errors: [] } },
        }))
        await downloadButton.click()
        await results.getByText('File expired.', { exact: true }).waitFor()
        assert.equal(await downloadButton.count(), 0)
        await runStatus(page, 'Succeeded').waitFor()
        await page.unroute('**/api/v1/uploads/*/download')
      } else {
        await runStatus(page, 'Failed').waitFor()
        for (const step of ['Filter', 'Transform', 'Export']) {
          await page.getByRole('button', { name: step + ' · Skipped' }).waitFor()
        }
        await results.getByText('This run did not publish a result file.').waitFor()
        assert.equal(await downloadButton.count(), 0)
        const failedNode = page.getByRole('button', { name: 'Validate · Failed' })
        assert.notEqual(await failedNode.evaluate(button => getComputedStyle(button).pointerEvents), 'none')
        await failedNode.click()
        await page.getByRole('region', { name: 'Inspect block' }).waitFor()
        await page.locator('.run-inspector > .run-diagnostics > summary').click()
        await page.getByRole('heading', { name: 'Execution decision' }).waitFor()
        await page.getByRole('heading', { name: 'Attempt 1', exact: true }).waitFor()
        await page.keyboard.press('Escape')
        await runStatus(page, 'Failed').waitFor()
        await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Validate · Failed')
      }
    }
  })

  test('A08 · stale state, resync and a closed terminal stream', { timeout: 35_000 }, async (t) => {
    const page = await browser.newPage()
    const reconnect = Promise.withResolvers()
    t.after(() => { reconnect.resolve(); return page.close() })
    page.setDefaultTimeout(10_000)
    await login(page.request)
    const runId = await startRun(page.request, await createWorkflow(page.request))
    const runPath = endpoint('/runs/' + runId)
    const accepted = await (await page.request.get(runPath)).json()
    let snapshotReads = 0
    let streams = 0
    await page.route(runPath, route => {
      snapshotReads++
      return snapshotReads <= 2 ? route.fulfill({ json: accepted }) : route.continue()
    })
    await page.route(runPath + '/events?*', async route => {
      streams++
      if (streams === 1) return route.abort()
      const url = new URL(route.request().url())
      url.searchParams.set('after_revision', '999999')
      await reconnect.promise
      await route.continue({ url: url.toString() }).catch(() => {})
    })
    await page.goto(origin + '/runs/' + runId)
    await page.getByText(/Connection interrupted. Last observed/).waitFor()
    const streamCount = streams
    await page.setViewportSize({ width: 390, height: 844 })
    assert.equal(await page.locator('.run-step-chain button').count(), accepted.nodes.length)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
    await page.setViewportSize({ width: 1280, height: 800 })
    assert.equal(streams, streamCount, 'Resize must not create another subscription')
    reconnect.resolve()
    await runStatus(page, 'Succeeded').waitFor()
    const opened = streams
    assert.ok(opened >= 2)
    await page.unroute(runPath)
    await page.reload()
    await runStatus(page, 'Succeeded').waitFor()
    assert.equal(streams, opened)
  })

  test('FE-2.7 · single stream, monotonic revisions and selected block across resize', async (t) => {
    const page = await browser.newPage()
    t.after(() => page.close())
    page.setDefaultTimeout(5000)
    await login(page.request)
    const runId = await startRun(page.request, await createWorkflow(page.request))
    const path = endpoint('/runs/' + runId)
    const initial = await (await page.request.get(path)).json()
    const newer = {
      ...initial, revision: initial.revision + 10,
      workflow: {
        ...initial.workflow, name: 'Very-long-' + 'workflow-name-'.repeat(12),
        graph: { ...initial.workflow.graph, nodes: initial.workflow.graph.nodes.map((node, i) => i === 0
          ? { ...node, title: 'Validate-' + 'long-operation-name-'.repeat(10) } : node) }
      }
    }
    const older = { ...initial, revision: initial.revision + 1 }
    await page.route(path, route => route.fulfill({ json: initial }))
    const unblock = Promise.withResolvers()
    t.after(() => unblock.resolve())
    await page.route(path + '/events?*', async route => {
      await unblock.promise
      await route.abort().catch(() => {})
    })
    await page.addInitScript(() => {
      const NativeEventSource = window.EventSource
      window.testStreams = []
      window.EventSource = class extends NativeEventSource {
        constructor(...args) { super(...args); window.testStreams.push(this) }
      }
    })
    await page.goto(origin + '/runs/' + runId)
    await page.waitForFunction(() => window.testStreams.length === 1)
    const dispatch = (type, snapshot) => page.evaluate(({ type, snapshot }) => window.testStreams[0].dispatchEvent(
      new MessageEvent(type, { data: JSON.stringify(snapshot), lastEventId: String(snapshot.revision) })
    ), { type, snapshot })
    const revision = () => page.locator('.run-page[data-revision]').getAttribute('data-revision')
    await dispatch('run_snapshot', newer)
    await page.waitForFunction(rev => document.querySelector('.run-page').dataset.revision === String(rev), newer.revision)
    await dispatch('run_snapshot', newer)
    await dispatch('run_snapshot', older)
    await dispatch('resync', older)
    await page.waitForTimeout(100)
    assert.equal(await revision(), String(newer.revision))
    const first = page.locator('[data-run-node]').first()
    await first.click()
    await page.getByRole('region', { name: 'Inspect block' }).waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    assert.equal(await page.getByRole('region', { name: 'Inspect block' }).isVisible(), true)
    assert.equal(await page.evaluate(() => window.testStreams.length), 1)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
    await page.getByRole('button', { name: 'Back to run' }).click()
    assert.equal(await revision(), String(newer.revision))
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
    await page.setViewportSize({ width: 1440, height: 900 })
    assert.equal(await page.evaluate(() => window.testStreams.length), 1)
    unblock.resolve()
  })

  // The text alternative remains available when operation symbols repeat or use custom names.
  // Deterministic browser-side SSE adapter: control headers, malformed frames,
  // reconnects and cursor arguments without depending on backend run timing.
  async function controlledStreams(page) {
    await page.addInitScript(() => {
      window.controlledStreams = []
      window.EventSource = class extends EventTarget {
        constructor(url) {
          super()
          this.url = String(url)
          this.readyState = 0
          window.controlledStreams.push(this)
        }
        close() { this.readyState = 2 }
        open() { this.readyState = 1; this.onopen?.(new Event('open')) }
        interrupt() { this.readyState = 0; this.onerror?.(new Event('error')) }
        frame(type, data, revision) {
          this.dispatchEvent(new MessageEvent(type, { data, lastEventId: String(revision) }))
        }
      }
    })
  }

  const scenario = id => scenarios.find(item => item.id === id).response
  const controlledFrame = (page, snapshot, source = 0) => page.evaluate(({ snapshot, source }) => {
    window.controlledStreams[source].frame('run_snapshot', JSON.stringify(snapshot), snapshot.revision)
  }, { snapshot, source })
  const waitRevision = (page, revision) => page.waitForFunction(revision =>
    document.querySelector('.run-page[data-revision]')?.dataset.revision === String(revision), revision)

  test('FVA compact run chain shows ordered repeated title/status text and inline inspector', async t => {
    const page = await browser.newPage({ viewport: {width:390,height:844}, hasTouch:true })
    t.after(() => page.close())
    await login(page.request); await controlledStreams(page)
    const base = scenario('run-running'), graph = base.workflow.graph
    const snapshot = {...base, workflow:{...base.workflow, graph:{...graph, nodes:graph.nodes.map((node,index)=>
      index < 2 ? {...node,title:'Normalize records'} : node)}}}
    await page.route(endpoint('/runs/' + snapshot.run.id), route => route.fulfill({ json:snapshot }))
    await page.goto(origin + '/runs/' + snapshot.run.id)
    const details = page.locator('.run-summary-details'); await details.locator(':scope > summary').waitFor()
    assert.equal(await details.getAttribute('open'),null)
    await details.locator(':scope > summary').tap()
    await details.locator('.run-diagnostics > summary').tap()
    const legend = page.locator('.run-step-legend'); await legend.waitFor()
    assert.deepEqual(await legend.getByRole('listitem').allTextContents(),[
      'Normalize records · Succeeded','Normalize records · Running','Transform · Pending','Export · Pending',
    ])
    assert.equal(await page.getByRole('button',{name:'Normalize records · Succeeded',exact:true}).count(),1)
    await page.getByRole('button',{name:'Normalize records · Running',exact:true}).tap()
    const inspector = page.getByRole('region',{name:'Inspect block',exact:true}); await inspector.waitFor()
    assert.ok(await page.locator('.run-step-chain').isVisible())
    assert.ok(await inspector.evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('.run-step-chain').getBoundingClientRect().bottom))
    await page.getByRole('button',{name:'Back to run'}).click()
    assert.equal(await inspector.count(),0)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth), true)
  })

  test('FVA terminal disclosure stays open and restores Inspect focus', async t=>{
    const page=await browser.newPage(); t.after(()=>page.close()); await login(page.request)
    const snapshot=scenario('run-completed'); await page.route(endpoint('/runs/'+snapshot.run.id),route=>route.fulfill({json:snapshot}))
    await page.goto(origin+'/runs/'+snapshot.run.id); await runStatus(page,'Succeeded').waitFor()
    await page.locator('.run-summary-details > summary').click()
    const inspect=page.getByRole('button',{name:'Export · Succeeded',exact:true})
    await inspect.focus(); await page.keyboard.press('Enter')
    await page.getByRole('region',{name:'Inspect block',exact:true}).waitFor()
    await page.getByRole('button',{name:'Back to run',exact:true}).press('Escape')
    await inspect.waitFor()
    await page.waitForFunction(()=>document.activeElement?.hasAttribute('data-run-node'))
    assert.equal(await page.locator('.run-summary-details').getAttribute('open'),'')
  })

  test('REV-11 · malformed SSE recovers by validated GET and advances cursor past poison frame', async t => {
    const page = await browser.newPage()
    t.after(() => page.close())
    page.setDefaultTimeout(5000)
    await login(page.request)
    await controlledStreams(page)
    const initial = scenario('run-running')
    const recovered = { ...initial, revision: initial.revision + 2 }
    const terminal = { ...recovered, revision: recovered.revision + 1, run: { ...recovered.run, status: 'SUCCEEDED' } }
    const path = endpoint('/runs/' + initial.run.id)
    let reads = 0
    await page.route(path, route => route.fulfill({ json: ++reads === 1 ? initial : recovered }))
    await page.goto(origin + '/runs/' + initial.run.id)
    await waitRevision(page, initial.revision)
    await page.waitForFunction(() => window.controlledStreams.length === 1)
    await page.evaluate(revision => {
      window.controlledStreams[0].open()
      window.controlledStreams[0].frame('run_snapshot', '{invalid JSON', revision)
    }, initial.revision + 1)
    await page.getByText(/Connection interrupted. Last observed/).waitFor()
    await waitRevision(page, recovered.revision)
    await page.waitForFunction(revision => window.controlledStreams.length === 2
      && window.controlledStreams[0].readyState === 2
      && window.controlledStreams[1].url.endsWith('after_revision=' + revision), recovered.revision)
    assert.equal(reads, 2)
    await controlledFrame(page, terminal, 1)
    await runStatus(page, 'Succeeded').waitFor()
    assert.equal(await page.evaluate(() => window.controlledStreams[1].readyState), 2)
    assert.equal(await page.getByText(/Connection interrupted. Last observed/).count(), 0)
  })

  test('REV-11 · recovery refuses an older GET and clears private data on access denial', async t => {
    const page = await browser.newPage()
    t.after(() => page.close())
    page.setDefaultTimeout(6000)
    await login(page.request)
    await controlledStreams(page)
    const initial = { ...scenario('run-running'), revision: 10 }
    let reads = 0
    await page.route(endpoint('/runs/' + initial.run.id), route => {
      switch (++reads) {
        case 1: return route.fulfill({ json: initial })
        case 2: return route.fulfill({ json: { ...initial, revision: 9 } })
        default: return route.fulfill({ status: 404, json: { error: { code: 'RUN_UNAVAILABLE', message: 'Unavailable' } } })
      }
    })
    await page.goto(origin + '/runs/' + initial.run.id)
    await waitRevision(page, 10)
    await page.waitForFunction(() => window.controlledStreams.length === 1)
    await controlledFrame(page, { ...initial, revision: 11, run: { ...initial.run, id: randomUUID() } })
    await page.getByText(/Connection interrupted. Last observed/).waitFor()
    await page.waitForTimeout(1200)
    assert.equal(reads, 2)
    await waitRevision(page, 10)
    assert.equal(await page.evaluate(() => window.controlledStreams.length), 1)
    await page.getByText('This run is unavailable.', { exact: true }).waitFor()
    assert.equal(await page.locator('.run-page[data-revision]').count(), 0)
    assert.equal(await page.getByText(initial.workflow.name, { exact: true }).count(), 0)
  })

  test('REV-12 · reconnect headers do not mark a stale snapshot fresh', async t => {
    const page = await browser.newPage()
    t.after(() => page.close())
    page.setDefaultTimeout(5000)
    await login(page.request)
    await controlledStreams(page)
    const initial = scenario('run-running')
    const path = endpoint('/runs/' + initial.run.id)
    await page.route(path, route => route.fulfill({ json: initial }))
    await page.goto(origin + '/runs/' + initial.run.id)
    await waitRevision(page, initial.revision)
    await page.waitForFunction(() => window.controlledStreams.length === 1)
    await page.evaluate(() => { window.controlledStreams[0].open(); window.controlledStreams[0].interrupt() })
    const warning = page.getByText(/Connection interrupted. Last observed/)
    await warning.waitFor()
    await page.evaluate(() => window.controlledStreams[0].open())
    await page.waitForTimeout(150)
    assert.equal(await warning.isVisible(), true)
    await controlledFrame(page, { ...initial, revision: initial.revision + 1 })
    await waitRevision(page, initial.revision + 1)
    await warning.waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => window.controlledStreams.length), 1)
  })

  test('REV-12 · replay backlog remains stale until recovered frame paints; same terminal probe preserves queue', async t => {
    const page = await browser.newPage()
    const releaseProbe = Promise.withResolvers()
    const probeStarted = Promise.withResolvers()
    t.after(() => { releaseProbe.resolve(); return page.close() })
    page.setDefaultTimeout(5000)
    await login(page.request)
    await controlledStreams(page)
    const initial = scenario('run-running')
    const snapshots = Array.from({ length: 5 }, (_, i) => ({ ...initial, revision: initial.revision + i + 1 }))
    const terminal = { ...snapshots.at(-1), revision: initial.revision + 6, run: { ...initial.run, status: 'SUCCEEDED' } }
    let reads = 0
    await page.route(endpoint('/runs/' + initial.run.id), async route => {
      if (++reads === 1) return route.fulfill({ json: initial })
      probeStarted.resolve()
      await releaseProbe.promise
      return route.fulfill({ json: terminal }).catch(() => {})
    })
    await page.goto(origin + '/runs/' + initial.run.id)
    await waitRevision(page, initial.revision)
    await page.waitForFunction(() => window.controlledStreams.length === 1)
    await page.evaluate(snapshots => {
      const queued = new Map()
      let id = 0
      window.requestAnimationFrame = callback => { queued.set(++id, callback); return id }
      window.cancelAnimationFrame = id => queued.delete(id)
      window.flushPaint = () => {
        const callbacks = [...queued.values()]
        queued.clear()
        for (const callback of callbacks) callback(performance.now())
      }
      const source = window.controlledStreams[0]
      source.open()
      for (const snapshot of snapshots) source.frame('run_snapshot', JSON.stringify(snapshot), snapshot.revision)
      source.interrupt()
      source.open()
    }, snapshots)
    await probeStarted.promise
    await waitRevision(page, snapshots[0].revision)
    const warning = page.getByText(/Connection interrupted. Last observed/)
    await warning.waitFor()
    await controlledFrame(page, terminal)
    releaseProbe.resolve()
    await page.waitForTimeout(100)
    assert.equal(await warning.isVisible(), true)
    await waitRevision(page, snapshots[0].revision)
    for (const snapshot of [...snapshots.slice(1), terminal]) {
      for (let frame = 0; frame < 3; frame++) await page.evaluate(() => window.flushPaint())
      await waitRevision(page, snapshot.revision)
      assert.equal(await warning.isVisible(), snapshot !== terminal)
    }
    await runStatus(page, 'Succeeded').waitFor()
    assert.equal(reads, 2)
  })

  test('REV-13 · terminal refresh failure retains measurements with explicit retry, never reconnecting', async t => {
    const page = await browser.newPage()
    t.after(() => page.close())
    page.setDefaultTimeout(5000)
    await login(page.request)
    await controlledStreams(page)
    const initial = scenario('run-metrics-pending')
    const late = scenario('run-metrics-late')
    let reads = 0
    await page.route(endpoint('/runs/' + initial.run.id), route => {
      if (++reads === 2) return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Unavailable' } } })
      return route.fulfill({ json: reads === 1 ? initial : late })
    })
    await page.goto(origin + '/runs/' + initial.run.id)
    await runStatus(page, 'Succeeded').waitFor()
    if (!(await page.locator('.run-inspector').isVisible())) {
      await page.locator('.run-summary-details > summary').click()
      await page.locator('.run-summary-details .run-diagnostics > summary').click()
    }
    await page.getByRole('button', { name: 'Refresh measurements' }).click()
    await page.getByRole('alert').filter({ hasText: 'Could not refresh measurements.' }).waitFor()
    assert.equal(await page.getByText(/Showing data last observed/).isVisible(), true)
    assert.equal(await page.getByText(/Reconnecting/).count(), 0)
    await page.getByText('Cost measurement has not arrived yet').waitFor()
    await waitRevision(page, initial.revision)
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await page.locator('.run-summary-line').getByText('0.0014 USD', { exact: true }).waitFor()
    await page.locator('.run-summary-details').getByText('0.0014 USD', { exact: true }).waitFor()
    await waitRevision(page, late.revision)
    assert.equal(await page.evaluate(() => window.controlledStreams.length), 0)
    assert.equal(reads, 3)
  })

  test('REV-14 · selected execution details ignore unrelated replay revisions and label independent freshness', async t => {
    const page = await browser.newPage()
    t.after(() => page.close())
    page.setDefaultTimeout(5000)
    await login(page.request)
    await controlledStreams(page)
    const initial = scenario('run-accepted')
    const target = initial.nodes[0]
    const path = endpoint('/runs/' + initial.run.id)
    let nodeReads = 0
    await page.route(path, route => route.fulfill({ json: initial }))
    const base = scenario('node-selection-fallback')
    await page.route(path + '/nodes/' + target.node_id, route => {
      nodeReads++
      return route.fulfill({ json: {
        ...base, run_id: initial.run.id, node_id: target.node_id, execution_id: target.execution_id,
        status: 'SUCCEEDED', status_reason: null, decisions: [],
        attempts: base.attempts.map(attempt => ({ ...attempt, status: 'SUCCEEDED' })),
      } })
    })
    await page.goto(origin + '/runs/' + initial.run.id)
    await page.locator('[data-run-node="' + target.node_id + '"]').click()
    await page.locator('.run-inspector > .run-diagnostics > summary').click()
    await page.locator('[data-detail-source="live"]').waitFor()
    assert.equal(await page.getByRole('region', { name: 'Block summary' }).locator('.run-status').first().textContent(), '✓Succeeded')
    await page.getByText(/Graph revision 1: PENDING/).waitFor()
    for (let revision = initial.revision + 1; revision <= initial.revision + 6; revision++) {
      await controlledFrame(page, { ...initial, revision })
      await page.getByText(new RegExp(`Graph revision ${revision}: PENDING`)).waitFor()
    }
    await page.waitForTimeout(200)
    assert.equal(nodeReads, 1)
    const active = { ...initial, revision: initial.revision + 7, nodes: initial.nodes.map((node, i) => i === 0
      ? { ...node, status: 'RUNNING', current_attempt: 1 } : node) }
    await controlledFrame(page, active)
    await page.getByText(/Graph revision 8: RUNNING/).waitFor()
    await controlledFrame(page, { ...active, revision: initial.revision + 8, nodes: active.nodes.map((node, i) => i === 0
      ? { ...node, status: 'SUCCEEDED' } : node) })
    await page.waitForTimeout(400)
    assert.equal(nodeReads, 2)
    assert.equal(await page.evaluate(() => window.controlledStreams.length), 1)
  })

  test('A14 · terminal Refresh keeps the selected block and displays late measurements and zero', async (t) => {
    const page = await browser.newPage()
    t.after(() => page.close())
    page.setDefaultTimeout(5000)
    await login(page.request)
    const scenario = id => scenarios.find(item => item.id === id).response
    const pending = scenario('run-metrics-pending')
    const late = scenario('run-metrics-late')
    const { node_id, execution_id, status } = pending.nodes[0]
    const runId = pending.run.id
    const path = endpoint('/runs/' + runId)
    const baseAttempt = scenario('node-selection-fallback').attempts[0]
    let snapshotReads = 0
    let nodeReads = 0
    let streams = 0
    await page.route(path, route => {
      snapshotReads++
      const again = { ...pending, measurements: { ...pending.measurements, unavailable_reason: 'Cost is still pending' } }
      return route.fulfill({ json: snapshotReads === 1 ? pending : snapshotReads === 2 ? again : late })
    })
    await page.route(path + '/events?*', route => {
      streams++
      return route.abort()
    })
    await page.route(path + '/nodes/' + node_id, route => route.fulfill({ json: {
      run_id: runId, node_id, execution_id, status, status_reason: null, decisions: [],
      operation: { code: 'validate', version: 1, parameters: { required_columns: ['price'] } },
      attempts: [{ ...baseAttempt, status: 'SUCCEEDED', measurements: {
        processing_ms: ++nodeReads > 1 ? 0 : null, actual_cpu_seconds: null,
        peak_memory_bytes: nodeReads > 1 ? 0 : null, billed_ms: null,
        modeled_cost: nodeReads > 1 ? '0.0000' : null,
        cost_model: nodeReads > 1 ? late.measurements.cost_model : null,
        unavailable_reason: 'Provider CPU telemetry is unavailable.',
        recorded_at: late.measurements.recorded_at,
      } }],
    } }))
    const metric = (label) => page.getByText(label, { exact: true }).locator('..').locator('dd')
    await page.goto(origin + '/runs/' + runId)
    await runStatus(page, 'Succeeded').waitFor()
    await page.getByText('Cost measurement has not arrived yet').waitFor()
    assert.equal(await metric('Modeled cost').textContent(), 'No data')
    if (!(await page.locator('.run-inspector').isVisible())) {
      await page.locator('.run-summary-details > summary').click()
      await page.locator('.run-summary-details .run-diagnostics > summary').click()
    }
    await page.getByRole('button', { name: 'Refresh measurements' }).click()
    await page.getByText('Cost is still pending', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Validate · Succeeded' }).click()
    await page.getByRole('region', { name: 'Inspect block' }).waitFor()
    await page.locator('.run-inspector > .run-diagnostics > summary').click()
    await page.getByText('Provider CPU telemetry is unavailable.').waitFor()
    assert.equal(await metric('Processing duration').textContent(), 'No data')
    assert.equal(await metric('Peak memory').textContent(), 'No data')
    if (!(await page.locator('.run-inspector').isVisible())) {
      await page.locator('.run-summary-details > summary').click()
      await page.locator('.run-summary-details .run-diagnostics > summary').click()
    }
    await page.getByRole('region', {name:'Inspect block'}).getByRole('button', { name: 'Refresh measurements' }).click()
    await metric('Processing duration').getByText('0 s', { exact: true }).waitFor()
    assert.equal(await metric('Peak memory').textContent(), '0 B')
    assert.equal(await metric('Actual CPU time').textContent(), 'No data')
    assert.equal(await metric('Modeled attempt cost').textContent(), '0.00 USD')
    await page.getByRole('region', { name: 'Inspect block' }).waitFor()
    assert.equal(new URL(page.url()).pathname, '/runs/' + runId)
    await page.keyboard.press('Escape')
    await runStatus(page, 'Succeeded').waitFor()
    assert.equal(await metric('Modeled cost').textContent(), '0.0014 USD')
    assert.equal(await metric('Included worker idle cost').textContent(), '0.0002 USD')
    assert.equal(snapshotReads, 3)
    assert.equal(nodeReads, 2)
    assert.equal(streams, 0)
  })

  test('A09 · owner-only snapshot, stream, node details and files', { timeout: 25_000 }, async (t) => {
    const a = await browser.newPage()
    const b = await browser.newPage()
    const guest = await browser.newPage()
    t.after(async () => { await Promise.all([a.close(), b.close(), guest.close()]) })
    await login(a.request)
    await login(b.request, 'second@example.test')
    const runId = await startRun(a.request, await createWorkflow(a.request))
    await a.goto(origin + '/runs/' + runId)
    await runStatus(a, 'Succeeded').waitFor()
    const snapshot = await (await a.request.get(endpoint('/runs/' + runId))).json()
    const unknown = randomUUID()
    const nodeId = snapshot.workflow.graph.nodes[0].id
    const fileId = snapshot.results[0].upload.id
    const paths = [
      ['/runs/' + runId, '/runs/' + unknown],
      ['/runs/' + runId + '/events', '/runs/' + unknown + '/events'],
      [`/runs/${runId}/nodes/${nodeId}`, `/runs/${unknown}/nodes/${nodeId}`],
      ['/uploads/' + fileId + '/download', '/uploads/' + unknown + '/download'],
    ]
    for (const [ownedPath, missingPath] of paths) {
      const denied = await b.request.get(endpoint(ownedPath))
      const missing = await b.request.get(endpoint(missingPath))
      const unauthorized = await guest.request.get(endpoint(ownedPath))
      assert.equal(denied.status(), 404)
      assert.equal(missing.status(), 404)
      assert.equal(unauthorized.status(), 401)
      const deniedError = (await denied.json()).error
      const missingError = (await missing.json()).error
      assert.equal(deniedError.code, missingError.code)
      assert.equal(deniedError.message, missingError.message)
    }
    await b.goto(origin + '/runs/' + runId)
    await b.getByText('This run is unavailable.', { exact: true }).waitFor()
    assert.equal(await b.getByText(snapshot.workflow.name, { exact: true }).count(), 0)
  })
})
