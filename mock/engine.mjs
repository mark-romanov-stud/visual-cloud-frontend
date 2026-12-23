const randomUUID = () => globalThis.crypto.randomUUID()
const utf8 = new TextDecoder()
const encoder = new TextEncoder()
const bytesEqual = (a, b) => a.length === b.length && a.every((byte, index) => byte === b[index])
import { readCsv } from './csv.mjs'
import { validateGraph, saveGraph, now } from './workflows.mjs'
import { createRun, fileRecord, streamRun } from './runs.mjs'

const qualifiedId = (owner, key) => owner + ':' + key
const isKey = value => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value)

function json(response, code, value, headers = {}) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
  response.end(code === 204 ? undefined : JSON.stringify(value))
}

function problem(response, status, code, message, details = {}) {
  json(response, status, { error: { code, message, field_errors: [], retryable: status >= 500,
    correlation_id: randomUUID(), ...details } })
}

function unavailable(response) {
  return problem(response, 404, 'RESOURCE_UNAVAILABLE', 'This resource is unavailable.')
}

function conflict(response) {
  return problem(response, 409, 'REQUEST_KEY_CONFLICT', 'This request key has already been used with different data.')
}

async function bodyBytes(request, max) {
  const chunks = []
  let bytes = 0
  for await (const chunk of request) {
    bytes += chunk.length
    if (bytes > max) {
      request.resume()
      return null
    }
    chunks.push(chunk)
  }
  const result = new Uint8Array(bytes)
  let offset = 0
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length }
  return result
}

async function bodyJson(request, response, max = 1_048_576) {
  const bytes = await bodyBytes(request, max)
  if (!bytes) {
    problem(response, 413, 'REQUEST_TOO_LARGE', 'The request is too large.')
    return undefined
  }
  try {
    const body = JSON.parse(utf8.decode(bytes))
    if (typeof body === 'object' && body && !Array.isArray(body)) return body
  } catch { /* invalid JSON uses the normal public error */ }
  problem(response, 400, 'INVALID_REQUEST', 'The request is invalid.')
}

function versionSummary(saved) {
  return saved ? { id: saved.version.id, version: saved.version.version, created_at: saved.version.created_at } : null
}

// Public demo state is deliberately ephemeral. Local development keeps the original
// deterministic account/fixture semantics, while each public login gets a disposable workspace.
export function createMockEngine({ fixtures, fixtureOutputBytes, publicDemo = false, publicOrigin,
  restoredState, onChange } = {}) {
  if (!fixtures || !fixtureOutputBytes) throw new Error('Mock fixtures are required.')
  const scenario = id => fixtures.scenarios.find(entry => entry.id === id).response
  const { user, capabilities } = scenario('session-active')
  const retryScenario = fixtures.scenarios.find(entry => entry.id === 'node-retry-scheduled')
  const cancellingSnapshot = scenario('run-cancelling')
  const cancelledSnapshot = scenario('run-cancelled')
  const controlRunId = cancellingSnapshot.run.id
  const historyFixtureOwner = user.id
  const historySnapshots = new Map(
    ['historical-version-preserved', 'run-failed-input'].map(id => {
      const snapshot = scenario(id)
      return [snapshot.run.id, snapshot]
    }),
  )
  const accounts = [
    user,
    { id: '00000000-0000-4000-8000-000000000002', email: 'second@example.test', username: 'second' },
  ]

  function createControlDemo(restoredHistory) {
    const initial = structuredClone(retryScenario.run_snapshot)
    initial.revision = cancellingSnapshot.revision - 1
    initial.capabilities.can_cancel = true
    const history = restoredHistory?.length ? restoredHistory : [initial]
    const listeners = new Set()

    function publish(fixture) {
      const previous = history.at(-1)
      // Carry forward completed work from the same run across both transitions.
      const snapshot = {
        ...fixture,
        results: previous.results,
        intermediate_files: previous.intermediate_files,
        measurements: previous.measurements,
      }
      history.push(snapshot)
      for (const listener of listeners) listener(snapshot)
      void changed()
    }

    if (restoredHistory?.length && history.at(-1).run.cancel_requested_at && history.at(-1).run.status === 'RUNNING') {
      const timer = setTimeout(() => publish(cancelledSnapshot), 300)
      timer.unref?.()
    }

    return {
      history, listeners,
      cancel() {
        if (!history.at(-1).capabilities.can_cancel) return
        publish(cancellingSnapshot)
        setTimeout(() => publish(cancelledSnapshot), 1200)
      },
      nodeDetail(nodeId) {
        if (nodeId !== retryScenario.response.node_id) return undefined
        const state = history.at(-1).nodes.find(node => node.node_id === nodeId)
        return { ...retryScenario.response, status: state.status, status_reason: state.status_reason }
      },
    }
  }

  const trustedOrigin = publicDemo ? new URL(publicOrigin).origin : undefined
  if (publicDemo && !['http:', 'https:'].includes(new URL(trustedOrigin).protocol)) {
    throw new Error('Public demo origin must be HTTP or HTTPS.')
  }
  const secure = trustedOrigin?.startsWith('https:') ? '; Secure' : ''
  const ttl = publicDemo ? 3600 : 28800
  const maxSessions = 24
  const maxBytesPerOwner = 8 * 1024 * 1024
  const maxBytesTotal = 96 * 1024 * 1024
  const runtimeCapabilities = publicDemo ? { ...capabilities, max_upload_bytes: 256 * 1024 } : capabilities
  let activeMutations = 0
  let activeStreams = 0
  let activeRuns = 0
  const sessions = new Map()
  const workflows = new Map()
  const versions = new Map()
  const saves = new Map()
  const files = new Map()
  const uploadKeys = new Map()
  const forecasts = new Map()
  const runs = new Map()
  const runKeys = new Map()
  const research = scenario('research-six-modes')
  const condition = scenario('research-condition-trials')

  const collections = { workflows, versions, saves, files, uploadKeys, forecasts, runKeys }
  function restoreRun(record) {
    const history = record.history
    const latest = history.at(-1)
    const details = new Map(record.details)
    if (['ACCEPTED', 'RUNNING'].includes(latest.run.status)) {
      const message = 'The demo page was reloaded during execution. Run the workflow again.'
      const snapshot = structuredClone(latest)
      snapshot.revision++
      snapshot.observed_at = now()
      Object.assign(snapshot.run, { status: 'FAILED', finished_at: now(), error_code: 'DEMO_INTERRUPTED', safe_error_message: message })
      snapshot.capabilities.can_cancel = false
      for (const node of snapshot.nodes) {
        if (node.status === 'RUNNING') Object.assign(node, { status: 'FAILED', status_reason: message })
        if (node.status === 'PENDING') Object.assign(node, { status: 'SKIPPED', status_reason: message })
        const detail = details.get(node.node_id)
        if (detail) {
          detail.status = node.status
          detail.status_reason = node.status_reason
          for (const attempt of detail.attempts) {
            if (attempt.status === 'RUNNING') Object.assign(attempt, { status: 'FAILED', finished_at: now(), error_code: 'DEMO_INTERRUPTED', safe_error_message: message })
          }
        }
      }
      history.push(snapshot)
    }
    return { ...record, history, listeners: new Set(), nodeDetail: id => details.get(id) }
  }
  function exportState() {
    return structuredClone({
      version: 1,
      sessions: Array.from(sessions, ([token, entry]) => [token, {
        user: entry.user, expires: entry.expires, controlHistory: entry.controlDemo?.history,
      }]),
      collections: Object.fromEntries(Object.entries(collections).map(([name, collection]) => [name, [...collection]])),
      runs: Array.from(runs, ([id, run]) => [id, {
        id, owner: run.owner, accepted: run.accepted, history: run.history,
        reservedBytes: run.reservedBytes, metadataBudget: run.metadataBudget,
        details: run.history.at(-1).nodes.map(node => [node.node_id, run.nodeDetail(node.node_id)]).filter(([, detail]) => detail),
      }]),
    })
  }
  function changed() {
    return onChange ? onChange(exportState()) : undefined
  }
  if (restoredState?.version === 1) {
    for (const [name, collection] of Object.entries(collections)) {
      for (const [key, record] of restoredState.collections[name] ?? []) collection.set(key, record)
    }
    for (const [token, entry] of restoredState.sessions) {
      sessions.set(token, { user: entry.user, expires: entry.expires,
        ...(entry.controlHistory ? { controlDemo: createControlDemo(entry.controlHistory) } : {}) })
    }
    for (const [id, record] of restoredState.runs) runs.set(id, restoreRun(record))
  }

  function removeSession(token) {
    const entry = sessions.get(token)
    sessions.delete(token)
    if (!publicDemo || !entry) return
    const owner = entry.user.id
    for (const collection of [workflows, versions, files, forecasts, runs]) {
      for (const [key, record] of collection) if (record.owner === owner) collection.delete(key)
    }
    for (const collection of [saves, uploadKeys, runKeys]) {
      for (const key of collection.keys()) if (key.startsWith(owner + ':')) collection.delete(key)
    }
  }
  function pruneSessions() {
    let removed = false
    for (const [token, entry] of sessions) if (entry.expires <= Date.now()) { removeSession(token); removed = true }
    return removed
  }
  if (publicDemo) {
    const cleanup = setInterval(() => { if (pruneSessions()) void changed() }, 60_000)
    cleanup.unref?.()
  }
  function seedWorkflow(owner) {
    const { nodes, edges } = structuredClone(fixtures.save_response.graph)
    const graph = {
      nodes: nodes.map(({ id, ...node }) => ({ ...node, client_id: id })),
      edges: edges.map(edge => ({ source_client_id: edge.source_node_id, target_client_id: edge.target_node_id })),
    }
    const workflow = { id: randomUUID(), name: 'CSV price processing', created_at: now(), archived_at: null }
    const saved = saveGraph(workflow, 1, graph)
    workflows.set(workflow.id, { owner, workflow, latest: saved })
    versions.set(saved.version.id, { owner, saved })
  }
  function countOwned(collection, owner) {
    return [...collection.values()].filter(item => item.owner === owner).length
  }
  function retainedBytes(owner) {
    let total = 0
    for (const file of files.values()) if (!owner || file.owner === owner) total += file.bytes.length
    for (const run of runs.values()) {
      if (owner && run.owner !== owner) continue
      total += run.metadataBudget ?? 0
      if (['ACCEPTED', 'RUNNING'].includes(run.history.at(-1).run.status)) total += run.reservedBytes ?? 0
    }
    return total
  }
  function exceedsBudget(owner, bytes) {
    return retainedBytes(owner) + bytes > maxBytesPerOwner || retainedBytes() + bytes > maxBytesTotal
  }
  function quota(response) {
    return problem(response, 429, 'DEMO_LIMIT_REACHED', 'This demo workspace has reached its limit. Sign out and sign in to start a new one.')
  }
  function fixtureNodeDetail(snapshot, nodeId) {
    const node = snapshot.nodes.find(item => item.node_id === nodeId)
    const block = snapshot.workflow.graph.nodes.find(item => item.id === nodeId)
    const operation = fixtures.operations.items.find(item => item.id === block?.operation_version_id)
    if (!node || !operation) return undefined
    // Historical illustrative snapshots have no recorded per-node decision/attempt rows.
    return { run_id: snapshot.run.id, execution_id: node.execution_id, node_id: nodeId,
      operation: { code: operation.code, version: operation.version, parameters: block.parameters },
      status: node.status, status_reason: node.status_reason, decisions: [], attempts: [] }
  }
  function historyRow(snapshot, run) {
    const selected = new Set()
    for (const node of snapshot.nodes) {
      for (const decision of run.nodeDetail(node.node_id)?.decisions ?? []) {
        const candidate = decision.candidates.find(item => item.id === decision.selected_candidate_id)
        if (candidate) selected.add(candidate.runtime_configuration.environment)
      }
    }
    return { run_id: snapshot.run.id, accepted_at: snapshot.run.accepted_at,
      finished_at: snapshot.run.finished_at, status: snapshot.run.status,
      workflow_version: snapshot.workflow.version, priority: snapshot.run.priority,
      selected_environments: [...selected],
      result_availability: snapshot.results.length ? 'AVAILABLE' : 'UNAVAILABLE' }
  }

  function sessionToken(request) {
    return request.headers.cookie?.match(/(?:^|;\s*)vcp_mock=([a-f0-9-]+)/i)?.[1]
  }
  function currentSession(request) {
    const id = sessionToken(request)
    const entry = sessions.get(id)
    if (entry && entry.expires > Date.now()) return entry.user
    if (entry) removeSession(id)
    return undefined
  }
  function owned(collection, id, owner) {
    const resource = collection.get(id)
    return resource?.owner === owner ? resource : undefined
  }

  async function route(request, response, requestUrl) {
    const target = requestUrl.pathname.slice('/api/v1'.length)
    const parts = target.split('/').slice(1)
    const method = request.method
    const user = currentSession(request)

    if (method === 'POST' && (publicDemo ? request.headers.origin !== trustedOrigin
      : request.headers.origin && request.headers.origin !== requestUrl.origin)) {
      return problem(response, 403, 'ORIGIN_FORBIDDEN', 'The application origin is unavailable.')
    }
    if (method === 'POST' && target === '/auth/login') {
      const body = await bodyJson(request, response, publicDemo ? 32_768 : undefined)
      if (!body) return
      const account = accounts.find(item => item.email === body.email)
      if (!account || body.password !== 'demo-password') {
        return problem(response, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
      }
      const token = randomUUID()
      removeSession(sessionToken(request))
      if (publicDemo && sessions.size >= maxSessions) {
        return problem(response, 429, 'DEMO_BUSY', 'All demo workspaces are in use. Try again later.')
      }
      const visitor = publicDemo ? { ...account, id: randomUUID() } : account
      sessions.set(token, { user: visitor, expires: Date.now() + ttl * 1000 })
      if (publicDemo) seedWorkflow(visitor.id)
      return json(response, 200, { user: visitor, capabilities: runtimeCapabilities }, {
        'Set-Cookie': 'vcp_mock=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + ttl + secure,
      })
    }
    if (!user) return problem(response, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
    const owner = user.id
    if (method === 'GET' && target === '/auth/session') return json(response, 200, { user, capabilities: runtimeCapabilities })
    if (method === 'POST' && target === '/auth/logout') {
      removeSession(sessionToken(request))
      return json(response, 204, undefined, {
        'Set-Cookie': 'vcp_mock=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' + secure,
      })
    }

    if (publicDemo && method === 'GET' && target === '/mock/history') {
      const session = sessions.get(sessionToken(request))
      session.controlDemo ??= createControlDemo()
      const current = [...runs.values()].filter(run => run.owner === owner).reverse()
        .map(run => historyRow(run.history.at(-1), run))
      const control = { ...historyRow(session.controlDemo.history.at(-1), session.controlDemo), synthetic: true }
      const history = scenario('history-list').items.map(item => ({ ...item, synthetic: true }))
      return json(response, 200, { items: [...current, control, ...history], next_cursor: null })
    }
    if (method === 'GET' && target === '/operations') return json(response, 200, fixtures.operations)
    if (method === 'GET' && target === '/workflows') {
      const all = Array.from(workflows.values()).filter(item => item.owner === owner).reverse()
      const cursor = requestUrl.searchParams.get('cursor')
      const anchor = cursor ? all.findIndex(item => item.workflow.id === cursor) : -1
      const active = all.slice(anchor + 1).filter(item => !item.workflow.archived_at)
      const page = active.slice(0, 20)
      return json(response, 200, {
        items: page.map(item => ({ ...item.workflow, latest_version: versionSummary(item.latest) })),
        next_cursor: active.length > 20 ? page.at(-1).workflow.id : null,
      })
    }

    const collection = parts[0]
    const id = parts[1]
    if (method === 'POST' && /^\/mock\/workflows\/[^/]+\/(rename|archive)$/.test(target)) {
      const [, , workflowId, command] = parts
      const body = await bodyJson(request, response, publicDemo ? 32_768 : undefined)
      if (!body) return
      const item = owned(workflows, workflowId, owner)
      if (!item || item.workflow.archived_at) return unavailable(response)
      if (command === 'rename' && (typeof body.name !== 'string' || !body.name.trim() || publicDemo && body.name.length > 120)) {
        return problem(response, 422, 'INVALID_REQUEST', 'Enter a workflow name.')
      }
      const workflow = command === 'rename'
        ? { ...item.workflow, name: body.name.trim() }
        : { ...item.workflow, archived_at: now() }
      item.workflow = workflow
      return json(response, 200, { ...workflow, latest_version: versionSummary(item.latest) })
    }
    if (method === 'GET' && collection === 'workflows' && parts.length === 2) {
      const item = owned(workflows, id, owner)
      if (!item) return unavailable(response)
      return json(response, 200, { ...item.workflow, latest_version: versionSummary(item.latest), capabilities: runtimeCapabilities })
    }
    if (method === 'GET' && collection === 'workflow-versions' && parts.length === 2) {
      const item = owned(versions, id, owner)
      if (!item) return unavailable(response)
      const used = new Set(item.saved.graph.nodes.map(node => node.operation_version_id))
      return json(response, 200, { ...item.saved.version, graph: item.saved.graph,
        operations: fixtures.operations.items.filter(operation => used.has(operation.id)) })
    }
    if (method === 'GET' && collection === 'workflow-saves' && parts.length === 2) {
      const saved = saves.get(qualifiedId(owner, id))
      return saved ? json(response, 200, { state: 'SUCCEEDED', result: saved.result }) : unavailable(response)
    }
    if (method === 'POST' && (target === '/workflows' || /^\/workflows\/[^/]+\/versions$/.test(target))) {
      const existing = id ? owned(workflows, id, owner) : undefined
      if (id && !existing) return unavailable(response)
      const body = await bodyJson(request, response, publicDemo ? 32_768 : undefined)
      if (!body) return
      if (!isKey(body.request_key)) return problem(response, 400, 'INVALID_REQUEST', 'A request key is required.')
      const key = qualifiedId(owner, body.request_key)
      const signature = JSON.stringify([target, body])
      const previous = saves.get(key)
      if (previous) return previous.signature === signature ? json(response, 201, previous.result) : conflict(response)
      if (existing && existing.latest.version.id !== body.base_version_id) {
        return problem(response, 409, 'VERSION_CONFLICT', 'A newer version is available.', {
          current_version_id: existing.latest.version.id,
        })
      }
      if (!existing && (typeof body.name !== 'string' || !body.name.trim() || publicDemo && body.name.length > 120)) {
        return problem(response, 422, 'GRAPH_INVALID', 'Enter a workflow name.', {
          field_errors: [{ path: 'name', code: 'REQUIRED', message: 'Enter a workflow name.' }],
        })
      }
      const invalid = validateGraph(body.graph, fixtures.operations.items)
      if (invalid.length) return problem(response, 422, 'GRAPH_INVALID', 'Review the workflow before saving.', { field_errors: invalid })
      if (publicDemo && (!currentSession(request) || countOwned(versions, owner) >= 16 ||
          !existing && countOwned(workflows, owner) >= 8)) return quota(response)
      const workflow = existing?.workflow ?? { id: randomUUID(), name: body.name.trim(), created_at: now(), archived_at: null }
      const saved = saveGraph(workflow, (existing?.latest.version.version ?? 0) + 1, body.graph)
      workflows.set(workflow.id, { owner, workflow, latest: saved })
      versions.set(saved.version.id, { owner, saved })
      saves.set(key, { signature, result: saved })
      return json(response, 201, saved)
    }

    if (method === 'POST' && target === '/uploads') {
      const buffer = await bodyBytes(request, runtimeCapabilities.max_upload_bytes + 65_536)
      if (!buffer) return problem(response, 413, 'UPLOAD_TOO_LARGE', publicDemo ? 'Choose a file up to 256 KiB.' : 'Choose a file up to 10 MiB.')
      let form
      try {
        form = await new Request(requestUrl, {
          method: 'POST', headers: { 'Content-Type': request.headers['content-type'] ?? '' }, body: buffer,
        }).formData()
      } catch { return problem(response, 400, 'INVALID_REQUEST', 'A file and upload request key are required.') }
      const file = form.get('file')
      const requestKey = form.get('upload_request_key')
      if (!(file instanceof File) || !isKey(requestKey)) {
        return problem(response, 400, 'INVALID_REQUEST', 'A file and upload request key are required.')
      }
      if (file.size > runtimeCapabilities.max_upload_bytes) return problem(response, 413, 'UPLOAD_TOO_LARGE', publicDemo ? 'Choose a file up to 256 KiB.' : 'Choose a file up to 10 MiB.')
      if (publicDemo && file.name.length > 160) return problem(response, 400, 'INVALID_REQUEST', 'Use a shorter filename.')
      if (!/\.csv$/i.test(file.name)) return problem(response, 415, 'UNSUPPORTED_FILE_TYPE', 'Choose a CSV file.')
      const bytes = new Uint8Array(await file.arrayBuffer())
      const key = qualifiedId(owner, requestKey)
      const previous = uploadKeys.get(key)
      if (previous) return previous.dto.original_name === file.name && bytesEqual(previous.bytes, bytes)
        ? json(response, 201, previous.dto) : conflict(response)
      try { readCsv(bytes) }
      catch (error) { return problem(response, 422, 'INPUT_INVALID', 'The file is not valid UTF-8 CSV.', {
        field_errors: [{ path: 'file', code: 'INPUT_INVALID', message: error.message }],
      }) }
      if (publicDemo && (!currentSession(request) || exceedsBudget(owner, bytes.length) ||
          [...uploadKeys.keys()].filter(key => key.startsWith(owner + ':')).length >= 16)) return quota(response)
      const saved = fileRecord(owner, bytes, file.name)
      files.set(saved.dto.id, saved)
      uploadKeys.set(key, saved)
      return json(response, 201, saved.dto)
    }
    if (method === 'GET' && collection === 'uploads' && id === 'by-request' && parts.length === 3) {
      const entry = uploadKeys.get(qualifiedId(owner, parts[2]))
      return entry ? json(response, 200, entry.dto) : unavailable(response)
    }
    if (method === 'GET' && collection === 'uploads' && (parts.length === 2 || parts[2] === 'download')) {
      let file = owned(files, id, owner)
      if (!file && publicDemo) {
        const result = scenario('historical-version-preserved').results.find(artifact => artifact.upload.id === id)
        if (result) file = { dto: result.upload, bytes: fixtureOutputBytes }
      }
      if (!file) return unavailable(response)
      if (parts.length === 2) return json(response, 200, file.dto)
      response.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Length': file.bytes.length,
        'Cache-Control': 'no-store', 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(file.dto.original_name) })
      return response.end(file.bytes)
    }

    if (method === 'POST' && collection === 'workflow-versions' && parts[2] === 'forecasts' && parts.length === 3) {
      if (!owned(versions, id, owner)) return unavailable(response)
      const body = await bodyJson(request, response, publicDemo ? 32_768 : undefined)
      if (!body) return
      if (!owned(files, body.input_upload_id, owner)) return unavailable(response)
      if (publicDemo && (!currentSession(request) || countOwned(forecasts, owner) >= 32)) return quota(response)
      const result = { ...scenario('forecast-limited'), id: randomUUID(), workflow_version_id: id,
        input_upload_id: body.input_upload_id, generated_at: now(), expires_at: new Date(Date.now() + 600_000).toISOString() }
      forecasts.set(result.id, { owner, result })
      return json(response, 200, result)
    }
    if (method === 'POST' && target === '/runs') {
      const body = await bodyJson(request, response, publicDemo ? 32_768 : undefined)
      if (!body) return
      const version = owned(versions, body.workflow_version_id, owner)
      const input = owned(files, body.input_upload_id, owner)
      if (!version || !input) return unavailable(response)
      if (!isKey(body.request_key)) return problem(response, 400, 'INVALID_REQUEST', 'A request key is required.')
      const key = qualifiedId(owner, body.workflow_version_id + ':' + body.request_key)
      const signature = JSON.stringify(body)
      const previous = runKeys.get(key)
      if (previous) return previous.signature === signature ? json(response, 200, previous.accepted) : conflict(response)
      const forecast = owned(forecasts, body.forecast_id, owner)?.result
      if (!forecast || Date.parse(forecast.expires_at) <= Date.now() || forecast.workflow_version_id !== body.workflow_version_id ||
          forecast.input_upload_id !== body.input_upload_id) return problem(response, 409, 'FORECAST_STALE', 'Refresh the forecast.')
      const alternative = forecast.alternatives.find(option => option.priority === body.priority)
      if (!alternative?.launch_allowed) return problem(response, 422, 'NO_ELIGIBLE_RUNTIME', 'No runtime is available for this priority.')
      const graphBytes = encoder.encode(JSON.stringify(version.saved.graph)).length
      const nodeCount = version.saved.graph.nodes.length
      const reservedBytes = (4 * input.bytes.length + 4 * graphBytes + 1024) * nodeCount
      // Snapshots contain several versions of the graph and node states; retain a conservative budget.
      const metadataBudget = (2 * graphBytes + 1024 * nodeCount + 2048) * (2 * nodeCount + 2)
      if (publicDemo && (!currentSession(request) || countOwned(runs, owner) >= 8 ||
          exceedsBudget(owner, reservedBytes + metadataBudget))) return quota(response)
      if (publicDemo && (activeRuns >= 12 || [...runs.values()].filter(run => run.owner === owner &&
          ['ACCEPTED', 'RUNNING'].includes(run.history.at(-1).run.status)).length >= 2)) {
        return problem(response, 429, 'DEMO_BUSY', 'Too many workflows are running. Wait for a run to finish.')
      }
      const run = createRun({ owner, version: version.saved, input, forecast, priority: body.priority,
        operations: fixtures.operations.items, decisionFixture: scenario('node-selection-fallback'),
        storeFile: file => {
          if (!publicDemo || currentSession(request)) files.set(file.dto.id, file)
        } })
      if (publicDemo) {
        Object.assign(run, { reservedBytes, metadataBudget })
        activeRuns++
        const finished = snapshot => {
          if (!['ACCEPTED', 'RUNNING'].includes(snapshot.run.status)) {
            activeRuns--
            run.listeners.delete(finished)
          }
        }
        run.listeners.add(finished)
      }
      if (onChange) run.listeners.add(() => { void changed() })
      runs.set(run.id, run)
      runKeys.set(key, { signature, accepted: run.accepted })
      return json(response, 201, run.accepted)
    }
    if (method === 'GET' && collection === 'workflow-versions' && parts[2] === 'runs' &&
        parts[3] === 'by-request' && parts.length === 5) {
      const entry = runKeys.get(qualifiedId(owner, id + ':' + parts[4]))
      return entry ? json(response, 200, entry.accepted) : unavailable(response)
    }
    if (method === 'POST' && target === '/mock/runs/' + controlRunId + '/cancel') {
      const demo = sessions.get(sessionToken(request))?.controlDemo
      if (!demo) return unavailable(response)
      demo.cancel()
      return json(response, 204)
    }
    if (method === 'GET' && collection === 'runs') {
      if (id === controlRunId && (publicDemo || owner === historyFixtureOwner)) {
        const session = sessions.get(sessionToken(request))
        if (!session.controlDemo) { session.controlDemo = createControlDemo(); void changed() }
        const demo = session.controlDemo
        if (parts.length === 2) return json(response, 200, demo.history.at(-1))
        if (parts[2] === 'events' && parts.length === 3) {
          return streamRun(request, response, demo, requestUrl, () => currentSession(request))
        }
        if (parts[2] === 'nodes' && parts.length === 4) {
          const detail = demo.nodeDetail(parts[3]) ?? (publicDemo ? fixtureNodeDetail(demo.history.at(-1), parts[3]) : undefined)
          return detail ? json(response, 200, detail) : unavailable(response)
        }
        return unavailable(response)
      }
      const run = owned(runs, id, owner)
      if (!run && (publicDemo || owner === historyFixtureOwner)) {
        const snapshot = historySnapshots.get(id)
        if (snapshot && parts.length === 2) return json(response, 200, snapshot)
        if (snapshot && publicDemo && parts[2] === 'nodes' && parts.length === 4) {
          const detail = fixtureNodeDetail(snapshot, parts[3])
          if (detail) return json(response, 200, detail)
        }
      }
      if (!run) return unavailable(response)
      if (parts.length === 2) return json(response, 200, run.history.at(-1))
      if (parts[2] === 'events' && parts.length === 3) return streamRun(request, response, run, requestUrl, () => currentSession(request))
      if (parts[2] === 'nodes' && parts.length === 4) {
        const detail = run.nodeDetail(parts[3])
        return detail ? json(response, 200, detail) : unavailable(response)
      }
    }

    if (method === 'GET' && target === '/research/comparisons') return json(response, 200, research)
    if (method === 'GET' && target === '/research/conditions/' + condition.condition.id) return json(response, 200, condition)
    return unavailable(response)
  }

  return (request, response, next) => {
    const url = new URL(request.url ?? '/', trustedOrigin ?? 'http://' + (request.headers.host ?? '127.0.0.1'))
    if (!url.pathname.startsWith('/api/v1/')) return next()
    if (publicDemo) {
      pruneSessions()
      if (url.origin !== trustedOrigin) return unavailable(response)
      if (request.method === 'POST') {
        if (activeMutations >= 8) return problem(response, 429, 'DEMO_BUSY', 'The demo is busy. Try again shortly.')
        activeMutations++
      } else if (url.pathname.endsWith('/events')) {
        if (activeStreams >= 48) return problem(response, 429, 'DEMO_BUSY', 'The demo is busy. Close unused run screens and try again.')
        activeStreams++
        response.once('close', () => { activeStreams-- })
      }
    }
    return route(request, response, url).catch(error => {
      if (response.destroyed) return
      if (!response.headersSent) problem(response, 500, 'INTERNAL_ERROR', 'The local mock request failed.')
      else response.end()
      console.error('[visual-cloud mock]', publicDemo ? 'Public demo handler failed' : error.message)
    }).finally(async () => {
      if (publicDemo && request.method === 'POST') activeMutations--
      if (onChange && (request.method === 'POST' || url.pathname === '/api/v1/mock/history')) await changed()
    })
  }
}
