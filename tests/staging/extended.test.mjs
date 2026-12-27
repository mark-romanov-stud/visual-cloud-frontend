import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { fixture, imageFixture, invalidImages } from './extended/fixtures.mjs'
import { credentials, createEvidence, sha } from './extended/evidence.mjs'
import { acceptRun, deniedStatus, fileBytes, inputPicker, json, login, openLaunch, ownerGet, publishPngVersion, recordErrorUI, runButton, safeId, terminal, uploadAndForecast } from './extended/browser.mjs'
import { installWireObservation, interruptFirstStream, readHeaderReplay, readReplay, validateEvents } from './extended/sse.mjs'

const optIn = process.env.VCP_BE09_EXTENDED === '1'
const csvVersionId = process.env.VCP_BE09_CSV_VERSION_ID
const csvRunId = process.env.VCP_BE09_CSV_RUN_ID
const imageRunId = process.env.VCP_BE09_IMAGE_RUN_ID

const rootOperation = (version, code) => version.operations.find(operation => operation.code === code)
function confirmCsvVersion(version) {
  assert.ok(safeId(version.id) && safeId(version.workflow_id))
  const incoming = new Set(version.graph.edges.map(edge => edge.target_node_id))
  const nodes = new Map(version.graph.nodes.map(node => [node.id, node]))
  const next = new Map(version.graph.edges.map(edge => [edge.source_node_id, edge.target_node_id]))
  const codes = []
  let node = version.graph.nodes.find(candidate => !incoming.has(candidate.id))
  while (node && codes.length < 5) {
    codes.push(version.operations.find(operation => operation.id === node.operation_version_id)?.code)
    node = nodes.get(next.get(node.id))
  }
  assert.deepEqual(codes, ['validate', 'filter', 'transform', 'export'])
  assert.equal(version.graph.edges.length, 3)
  assert.ok(version.operations.every(operation => operation.input_kind === 'CSV'))
}
function confirmImageVersion(version, format) {
  assert.ok(safeId(version.id) && safeId(version.workflow_id))
  const resize = version.graph.nodes.find(node => node.operation_version_id === rootOperation(version, 'resize')?.id)
  const exported = version.graph.nodes.find(node => node.operation_version_id === rootOperation(version, 'export')?.id)
  assert.deepEqual(resize?.parameters, { max_width: 800, max_height: 600 })
  assert.deepEqual(exported?.parameters, format === 'PNG' ? { format: 'PNG' } : { format: 'JPEG', quality: 85 })
  assert.equal(version.graph.edges.length, 1)
}
function pngDimensions(bytes) {
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(bytes.subarray(12, 16).toString('ascii'), 'IHDR')
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}

/** Each independent gap is recorded even if a different check fails. No new runs after an uncertain submission. */
test('BE-09 extended live acceptance (explicitly opt in)', { skip: !optIn && 'Set VCP_BE09_EXTENDED=1 to run live staging acceptance.', timeout: 900_000 }, async () => {
  assert.ok(safeId(csvVersionId) && safeId(csvRunId) && safeId(imageRunId), 'Provide known fixture resource IDs.')
  const [owner, viewer] = await credentials()
  const evidence = createEvidence([owner, viewer])
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  const failed = []
  const check = async (label, fn) => {
    try { return await fn() }
    catch (error) { failed.push(label); evidence.record(label, 'failed', { reason: evidence.redact(error.message) }); return undefined }
  }
  try {
    evidence.report.browserVersion = browser.version()
    const context = await browser.newContext({ acceptDownloads: true, viewport: evidence.report.viewport })
    const page = await context.newPage()
    page.setDefaultTimeout(30_000)
    await installWireObservation(page)
    const capabilities = await login(page, owner)
    assert.ok(capabilities.supported_input_kinds.includes('IMAGE'))
    assert.equal(capabilities.max_upload_bytes, 10_485_760)
    assert.equal(capabilities.max_image_pixels, 20_000_000)
    const csvVersion = await ownerGet(page, `/workflow-versions/${csvVersionId}`)
    confirmCsvVersion(csvVersion)
    const csvRun = await ownerGet(page, `/runs/${csvRunId}`)
    assert.equal(csvRun.run.workflow_version_id, csvVersion.id)
    assert.equal(csvRun.run.status, 'SUCCEEDED')
    assert.equal(csvRun.input.media_kind, 'CSV')
    const imageRun = await ownerGet(page, `/runs/${imageRunId}`)
    assert.equal(imageRun.run.status, 'SUCCEEDED')
    assert.equal(imageRun.input.media_kind, 'IMAGE')
    const imageVersion = await ownerGet(page, `/workflow-versions/${imageRun.run.workflow_version_id}`)
    confirmImageVersion(imageVersion, 'JPEG')

    const pngRun = await check('IMAGE PNG export on real API', async () => {
      const version = await publishPngVersion(page, imageVersion, evidence)
      confirmImageVersion(version, 'PNG')
      const existing = evidence.journal.pngRun?.requestKey || evidence.journal.pngRun?.runId
      if (!existing) {
        await openLaunch(page, version)
        const uploaded = await uploadAndForecast(page, imageFixture('landscape.png'))
        assert.equal(uploaded.status, 201)
        assert.equal(uploaded.data.image_format, 'PNG')
      }
      const run = await acceptRun(page, version, 'pngRun', evidence)
      console.log('PNG accepted/recovered run ID: ' + run.id)
      await terminal(page, 'Succeeded')
      const snapshot = await ownerGet(page, `/runs/${run.id}`)
      assert.equal(snapshot.run.workflow_version_id, version.id)
      assert.equal(snapshot.input.original_name, 'landscape.png')
      assert.equal(snapshot.results.length, 1)
      const final = snapshot.results[0].upload
      const resizedArtifact = snapshot.intermediate_files.find(file => file.upload.image_format === 'PNG')
      const resized = resizedArtifact?.upload
      assert.ok(resized)
      for (const file of [final, resized]) {
        assert.equal(file.image_format, 'PNG')
        assert.deepEqual([file.width, file.height], [800, 600])
      }
      const result = await fileBytes(page, 'Results', final)
      await page.getByRole('button', { name: 'Resize · Succeeded', exact: true }).click()
      const attemptName = await page.locator('[data-attempt-id="' + resizedArtifact.source_attempt_id + '"]').getAttribute('aria-label')
      const intermediate = await fileBytes(page, attemptName, resized)
      await page.getByRole('button', { name: 'Back to run' }).click()
      assert.match(result.contentType, /^image\/png/i)
      assert.match(intermediate.contentType, /^image\/png/i)
      assert.deepEqual(pngDimensions(result.bytes), [800, 600])
      assert.deepEqual(pngDimensions(intermediate.bytes), [800, 600])
      await evidence.screenshot(page, 'image-png-result')
      evidence.record('IMAGE PNG export on real API', 'passed', { versionId: version.id, output: { bytes: result.bytes.length, sha256: sha(result.bytes), dimensions: '800×600' }, intermediate: { bytes: intermediate.bytes.length, sha256: sha(intermediate.bytes), dimensions: '800×600' }, qualityOmitted: true, resumed: run.resumed })
      return snapshot
    })

    await check('CSV empty output and controlled SSE outage', async () => {
      const existing = evidence.journal.emptyCsv?.requestKey || evidence.journal.emptyCsv?.runId
      if (!existing) await openLaunch(page, csvVersion)
      const outage = await interruptFirstStream(page)
      try {
        if (!existing) {
          const upload = await uploadAndForecast(page, fixture('input-empty-result.csv'))
          assert.equal(upload.status, 201)
        }
        const run = await acceptRun(page, csvVersion, 'emptyCsv', evidence)
        console.log('Empty CSV accepted/recovered run ID: ' + run.id)
        await terminal(page, 'Succeeded')
        const snapshot = await ownerGet(page, `/runs/${run.id}`)
        assert.equal(snapshot.run.workflow_version_id, csvVersion.id)
        assert.equal(snapshot.input.original_name, 'input-empty-result.csv')
        assert.ok(snapshot.nodes.every(node => node.status === 'SUCCEEDED'))
        assert.equal(snapshot.results.length, 1)
        const output = await fileBytes(page, 'Results', snapshot.results[0].upload)
        assert.deepEqual(output.bytes, await readFile(fixture('expected-empty-output.csv')))
        await evidence.screenshot(page, 'csv-empty')
        evidence.record('CSV empty output', 'passed', { bytes: output.bytes.length, sha256: sha(output.bytes), resumed: run.resumed })
        const observed = await outage.collect(run.id)
        evidence.record('UI SSE interrupted and recovered', observed.proved && !run.resumed ? 'passed' : 'partial', {
          ...observed, resumed: run.resumed, terminalRecovered: true, interruptionPhase: 'initial EventSource request abort; no substituted responses',
          limitation: observed.proved && !run.resumed ? 'The real connection abort was recovered; this is not a prolonged midstream network-loss measurement.' : 'A short/already terminal run may reach terminal GET before a stale DOM frame/reconnect. This does not close the prolonged live interruption criterion.',
        })
        return snapshot
      } finally { await outage.stop() }
    })

    await check('CSV invalid input and dependent blocks', async () => {
      const existing = evidence.journal.invalidCsv?.requestKey || evidence.journal.invalidCsv?.runId
      if (!existing) {
        await openLaunch(page, csvVersion)
        const uploaded = await uploadAndForecast(page, fixture('input-invalid.csv'))
        if (uploaded.status >= 400) {
          assert.ok([400, 413, 415, 422].includes(uploaded.status), 'Unexpected upload failure; not evidence of input validation.')
          const message = await recordErrorUI(page)
          await evidence.screenshot(page, 'csv-invalid-upload')
          evidence.record('CSV invalid input and dependent blocks', 'passed', { failureStage: 'upload', status: uploaded.status, code: uploaded.data?.error?.code, message, dependentBlocks: 'Not executed (input rejected before run)' })
          return
        }
        assert.equal(uploaded.status, 201)
        const ready = await Promise.race([
          runButton(page).evaluate(button => new Promise(resolve => {
            if (!button.disabled) return resolve('ready')
            const timer = setTimeout(() => { observer.disconnect(); resolve('timeout') }, 30_000)
            const observer = new MutationObserver(() => { if (!button.disabled) { clearTimeout(timer); observer.disconnect(); resolve('ready') } })
            observer.observe(button, { attributes: true })
          })),
          page.getByRole('region', { name: 'Run settings' }).getByRole('alert').waitFor({ timeout: 30_000 }).then(() => 'forecast-error').catch(() => 'timeout'),
        ])
        if (ready !== 'ready') {
          const alert = page.getByRole('region', { name: 'Run settings' }).getByRole('alert')
          if (ready !== 'forecast-error') throw new Error('Invalid input has no runnable forecast and no confirmed validation error.')
          assert.ok(await runButton(page).isDisabled())
          const message = await alert.innerText()
          await evidence.screenshot(page, 'csv-invalid-forecast')
          evidence.record('CSV invalid input and dependent blocks', 'partial', { failureStage: 'forecast', message, dependentBlocks: 'Not executed; verify the precise forecast error before accepting' })
          return
        }
      }
      const run = await acceptRun(page, csvVersion, 'invalidCsv', evidence)
      console.log('Invalid CSV accepted/recovered run ID: ' + run.id)
      await terminal(page, 'Failed')
      const snapshot = await ownerGet(page, `/runs/${run.id}`)
      assert.equal(snapshot.input.original_name, 'input-invalid.csv')
      assert.equal(snapshot.run.workflow_version_id, csvVersion.id)
      const validateGraphNode = csvVersion.graph.nodes.find(node => node.operation_version_id === rootOperation(csvVersion, 'validate')?.id)
      const validation = snapshot.nodes.find(node => node.node_id === validateGraphNode.id)
      assert.equal(validation.status, 'FAILED')
      const others = snapshot.nodes.filter(node => node.node_id !== validation.node_id)
      assert.equal(others.length, 3)
      assert.ok(others.every(node => node.status === 'SKIPPED'))
      assert.equal(snapshot.results.length, 0)
      assert.equal(snapshot.intermediate_files.length, 0)
      for (const node of others) assert.ok(await page.locator(`[data-run-node="${node.node_id}"][data-node-status="SKIPPED"]`).isVisible())
      await evidence.screenshot(page, 'csv-invalid-run')
      await page.locator(`[data-run-node="${validation.node_id}"]`).click()
      await page.getByRole('heading', { name: 'Inspect block' }).waitFor()
      const details = await ownerGet(page, `/runs/${run.id}/nodes/${validation.node_id}`)
      assert.equal(details.status, 'FAILED')
      const attempt = details.attempts.find(attempt => attempt.status === 'FAILED')
      assert.ok(attempt?.error_code || attempt?.safe_error_message, 'Validate details need an intelligible error.')
      const message = attempt?.safe_error_message ?? attempt?.error_code
      await page.getByText(message, { exact: true }).first().waitFor()
      await evidence.screenshot(page, 'csv-invalid-inspect')
      evidence.record('CSV invalid input and dependent blocks', 'passed', { failureStage: 'Validate block', code: attempt?.error_code, message, skipped: others.length, outputs: 0, resumed: run.resumed })
    })

    await check('IMAGE incorrect input and backend rejection matrix', async () => {
      await openLaunch(page, imageVersion)
      let uploads = 0
      const observe = request => { if (request.url().endsWith('/api/v1/uploads') && request.method() === 'POST') uploads++ }
      page.on('request', observe)
      try {
        await inputPicker(page).setInputFiles(fixture('input-valid.csv'))
        const mismatch = await recordErrorUI(page)
        assert.match(mismatch, /requires.*image/i)
        assert.equal(uploads, 0)
        await evidence.screenshot(page, 'image-wrong-kind-ui')
        evidence.record('IMAGE wrong-kind UI guard', 'passed', { message: mismatch, uploads })
        const oversized = { name: 'byte-limit.png', mimeType: 'image/png', buffer: Buffer.alloc(capabilities.max_upload_bytes + 1) }
        await inputPicker(page).setInputFiles(oversized)
        const limit = await recordErrorUI(page)
        assert.match(limit, /10 MiB|10,485,760/)
        assert.equal(uploads, 0)
        evidence.record('IMAGE byte-limit UI guard', 'passed', { message: limit, uploads, limit: capabilities.max_upload_bytes })
        for (const specimen of invalidImages(capabilities.max_image_pixels)) {
          const upload = await uploadAndForecast(page, specimen)
          assert.equal(upload.status, specimen.status, `${specimen.name}: unexpected upload status.`)
          assert.equal(upload.data?.error?.code, specimen.code)
          const message = await recordErrorUI(page)
          const expected = {
            UNSUPPORTED_FILE_TYPE: /supported file format/i,
            IMAGE_INVALID: /could not decode|valid static/i,
            IMAGE_ANIMATION_UNSUPPORTED: /animated images.*not supported|static PNG or JPEG/i,
            IMAGE_PIXEL_LIMIT_EXCEEDED: /pixel limit|decoded image exceeds/i,
          }[specimen.code]
          assert.match(message, expected, 'The browser must explain the actual rejected image category.')
          await evidence.screenshot(page, `image-${specimen.name.replace('.', '-')}`)
          evidence.record(specimen.code + ' (' + specimen.name + ')', 'passed', { status: upload.status, message })
        }
      } finally { page.off('request', observe) }
      {
        const mismatch = await json(page, `/workflow-versions/${imageVersion.id}/forecasts`, { input_upload_id: csvRun.input.id })
        assert.equal(mismatch.status, 422)
        assert.equal(mismatch.data?.error?.code, 'INPUT_KIND_MISMATCH')
        evidence.record('IMAGE actual API mismatch', 'passed', { status: mismatch.status, code: mismatch.data.error.code })
      }
      if (process.env.VCP_BE09_HTTP_SIZE_LIMIT === '1') {
        const rejected = await page.evaluate(async limit => {
          const form = new FormData()
          form.append('file', new File([new Uint8Array(limit + 1)], 'byte-limit.png', { type: 'image/png' }))
          form.append('upload_request_key', crypto.randomUUID())
          const response = await fetch('/api/v1/uploads', { method: 'POST', credentials: 'include', body: form })
          const json = await response.json().catch(() => null)
          return { status: response.status, code: json?.error?.code ?? null }
        }, capabilities.max_upload_bytes)
        assert.equal(rejected.status, 413)
        if (rejected.code) assert.equal(rejected.code, 'UPLOAD_TOO_LARGE')
        evidence.record('IMAGE backend byte-limit 413', rejected.code === 'UPLOAD_TOO_LARGE' ? 'passed' : 'partial', { status: rejected.status, code: rejected.code, limitation: rejected.code ? null : 'HTTP size boundary confirmed; backend JSON code not exposed.' })
      } else evidence.record('IMAGE backend byte-limit 413', 'not_run', { reason: 'Client guards the known limit without sending bytes. Enable VCP_BE09_HTTP_SIZE_LIMIT=1 for one explicit oversized request.' })
    })

    await check('SSE actual replay, reconnect cursor and resync', async () => {
      const id = imageRun.run.id
      const current = await ownerGet(page, `/runs/${id}`)
      const replay = await readReplay(page, id, 0)
      assert.equal(replay.outcome, 'received')
      validateEvents(replay.events)
      assert.ok(['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(replay.events.at(-1).status))
      evidence.record('SSE historical real replay', 'passed', { events: replay.events })
      const first = await readReplay(page, id, 0, 'first')
      validateEvents(first.events)
      const cursor = first.events[0].revision
      if (cursor < current.revision && !['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(first.events[0].status)) {
        const resumed = await readReplay(page, id, cursor)
        assert.equal(resumed.outcome, 'received')
        validateEvents(resumed.events)
        assert.ok(resumed.events[0].revision > cursor || resumed.events[0].type === 'resync')
        evidence.record('SSE explicit reconnect from last revision', 'passed', { cursor, events: resumed.events })
        const header = await readHeaderReplay(page, id, current.revision + 100, cursor)
        assert.equal(header.status, 200)
        assert.ok(header.event, 'Header-cursor replay returned no named event.')
        validateEvents([header.event])
        assert.deepEqual(header.event, resumed.events[0], 'Last-Event-ID should take precedence over the out-of-range query cursor.')
        evidence.record('SSE Last-Event-ID precedence', 'passed', { headerCursor: cursor, queryCursor: current.revision + 100, firstEvent: header.event })
      } else evidence.record('SSE explicit reconnect from last revision', 'partial', { reason: 'First available replay was already terminal or at latest cursor.' })
      const resync = await readReplay(page, id, current.revision + 100, 'first')
      assert.equal(resync.outcome, 'received')
      validateEvents(resync.events)
      assert.equal(resync.events[0].type, 'resync')
      assert.equal(resync.events[0].status, current.run.status)
      assert.ok(resync.events[0].revision >= current.revision && resync.events[0].revision < current.revision + 100)
      evidence.record('SSE actual out-of-range cursor resync', 'passed', { requestedCursor: current.revision + 100, returned: resync.events[0] })
    })

    await check('Owner scope across known real resources', async () => {
      const separate = await browser.newContext({ viewport: evidence.report.viewport })
      const other = await separate.newPage()
      await login(other, viewer)
      try {
        const cases = [imageRun, csvRun, pngRun].filter(Boolean)
        for (const run of cases) {
          const runId = run.run.id
          const input = run.input.id
          const versionId = run.run.workflow_version_id
          const nodeId = run.nodes[0].node_id
          const paths = [
            ['workflow', `/workflows/${run.workflow.id}`], ['version', `/workflow-versions/${versionId}`],
            ['upload metadata', `/uploads/${input}`], ['input download', `/uploads/${input}/download`],
            ['snapshot', `/runs/${runId}`], ['SSE stream', `/runs/${runId}/events?after_revision=0`], ['node', `/runs/${runId}/nodes/${nodeId}`],
            ...run.results.map(item => ['output download', `/uploads/${item.upload.id}/download`]),
            ...run.intermediate_files.map(item => ['intermediate download', `/uploads/${item.upload.id}/download`]),
          ]
          for (const [kind, path] of paths) {
            const result = await deniedStatus(other, path)
            assert.equal(result.status, 404, `${kind}: expected owner-only 404.`)
            assert.ok(!result.contentType?.startsWith('text/event-stream'), 'Foreign SSE must not expose a stream.')
          }
          await other.goto('http://127.0.0.1:5173/runs/' + runId)
          await other.getByRole('alert').getByText('This run is unavailable.').waitFor()
          evidence.record(`Owner scope (${run.input.original_name})`, 'passed', { pathKinds: paths.map(([kind]) => kind), statuses: paths.map(() => 404), browserDeniedSnapshot: true })
        }
        await evidence.screenshot(other, 'owner-scope-denied')
      } finally { await separate.close() }
    })

    evidence.record('Save, Upload, Run uncertain retry and stale forecast', 'local_regression_only', { source: 'Existing local route-interception regression; no real backend loss of response replay injected here.' })
    evidence.record('Prolonged midstream UI network interruption', 'not_run', { reason: 'No additional prolonged run created for a network fault benchmark. Initial connection abort and replay/resync on existing runs are recorded separately.' })
    evidence.record('Late metrics and legacy capability behavior', 'local_regression_only', { source: 'Existing local fixtures; no artificial mutation of live backend metrics or capabilities.' })
  } finally { evidence.finish(); await browser.close() }
  assert.deepEqual(failed, [], 'Extended acceptance has failed checks; inspect ignored evidence report.')
})
