import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readCsv } from './csv.mjs'
import { importedCsvName, jsonToCsv, JsonImportError } from './json-to-csv.mjs'
import { validateGraph, saveGraph, now } from './workflows.mjs'
import { createRun, fileRecord, streamRun } from './runs.mjs'
import { createParityWorkflows } from './parity-workflows.mjs'
import { createParityAuth } from './parity-auth.mjs'
import { createHistoryMock } from './history.mjs'
import { retainNewFile, isExpired, projectRetainedFiles } from './retention.mjs'
import { imageOperations, maxImagePixels } from './parity-image-catalog.mjs'
import { imageMockAvailable, imageFileRecord, ImageMockError } from './parity-image.mjs'

const fixtures = JSON.parse(readFileSync(new URL(
  '../fixtures/ui-scenarios.json', import.meta.url,
), 'utf8'))
const scenario = id => fixtures.scenarios.find(entry => entry.id === id).response
const localSampleBytes = readFileSync(new URL('../fixtures/input-valid.csv', import.meta.url))
const localSampleRecommendation = JSON.parse(readFileSync(new URL('../fixtures/forecast-recommendation/sameTime.json', import.meta.url), 'utf8'))
const { user, capabilities: legacyCapabilities } = scenario('session-active')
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
const legacyAccounts = [
  user,
  { id: '00000000-0000-4000-8000-000000000002', email: 'second@example.test', username: 'second' },
]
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
  return Buffer.concat(chunks)
}

async function bodyJson(request, response) {
  const bytes = await bodyBytes(request, 1_048_576)
  if (!bytes) {
    problem(response, 413, 'REQUEST_TOO_LARGE', 'The request is too large.')
    return undefined
  }
  try {
    const body = JSON.parse(bytes.toString('utf8'))
    if (typeof body === 'object' && body && !Array.isArray(body)) return body
  } catch { /* invalid JSON uses the normal public error */ }
  problem(response, 400, 'INVALID_REQUEST', 'The request is invalid.')
}

function versionSummary(saved) {
  return saved ? { id: saved.version.id, version: saved.version.version, created_at: saved.version.created_at } : null
}

function createControlDemo() {
  const initial = structuredClone(retryScenario.run_snapshot)
  initial.revision = cancellingSnapshot.revision - 1
  initial.capabilities.can_cancel = true
  const history = [initial]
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

export function createMockMiddleware({ connectedParity = false } = {}) {
  const accounts = structuredClone(legacyAccounts)
  const imageEnabled = connectedParity && imageMockAvailable()
  const operations = imageEnabled ? [...fixtures.operations.items,...imageOperations] : fixtures.operations.items
  const capabilities = connectedParity ? { ...legacyCapabilities, registration: true, workflow_management: true, profile_editing: true, json_to_csv: true, history: true,
    ...(imageEnabled ? {supported_input_kinds:['CSV','IMAGE'],supported_image_formats:['PNG','JPEG'],max_image_pixels:maxImagePixels} : {}) } : legacyCapabilities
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
  const parityWorkflows = connectedParity ? createParityWorkflows({workflows, versions, saves, fixtures, operations, owned, qualifiedId, json, problem, unavailable, bodyJson, versionSummary}) : null
  const parityAuth = connectedParity ? createParityAuth({accounts, capabilities, json, problem, bodyJson, sessions, sessionToken}) : null
  parityWorkflows?.seed(accounts[0].id)
  const historyList = connectedParity ? createHistoryMock({runs,hasWorkflow:(id,owner)=>Boolean(owned(workflows,id,owner)),json,problem,unavailable}) : null
  // Actual samples are executed using the same in-memory CSV engine and owner
  // store as user runs; they have genuine downloadable artifacts, not snapshots
  // that claim unavailable fixture files. Startup remains asynchronous.
  if(connectedParity) {
    const owner=accounts[0].id, version=versions.get(fixtures.save_response.version.id)?.saved
    if(version)for(const name of ['input-valid.csv','input-invalid.csv']) {
      const input=fileRecord(owner,readFileSync(new URL('../fixtures/'+name,import.meta.url)),name)
      files.set(input.dto.id,retainNewFile(input))
      const run=createRun({owner,version,input,forecast:scenario('forecast-limited'),priority:'BALANCED',operations,decisionFixture:scenario('node-selection-fallback'),storeFile:file=>files.set(file.dto.id,retainNewFile(file))})
      runs.set(run.id,run)
    }
  }


  function sessionToken(request) {
    return request.headers.cookie?.match(/(?:^|;\s*)vcp_mock=([a-f0-9-]+)/i)?.[1]
  }
  function currentSession(request) {
    const id = sessionToken(request)
    const entry = sessions.get(id)
    if (entry && entry.expires > Date.now()) return entry.user
    if (entry) sessions.delete(id)
    return undefined
  }
  function owned(collection, id, owner) {
    const resource = collection.get(id)
    return resource?.owner === owner ? resource : undefined
  }

  function versionKind(saved) {
    const incoming = new Set(saved.graph.edges.map(edge=>edge.target_node_id))
    const root = saved.graph.nodes.find(node=>!incoming.has(node.id))
    return operations.find(operation=>operation.id===root?.operation_version_id)?.input_kind
  }

  async function route(request, response, requestUrl) {
    const target = requestUrl.pathname.slice('/api/v1'.length)
    const parts = target.split('/').slice(1)
    const method = request.method
    const user = currentSession(request)

    if (method === 'POST' && request.headers.origin && request.headers.origin !== requestUrl.origin) {
      return problem(response, 403, 'ORIGIN_FORBIDDEN', 'The application origin is unavailable.')
    }
    if (parityAuth && await parityAuth.route(request, response, target, user)) return
    if (method === 'POST' && target === '/auth/login') {
      const body = await bodyJson(request, response)
      if (!body) return
      const account = accounts.find(item => item.email === body.email)
      if (!account || body.password !== 'demo-password') {
        return problem(response, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
      }
      const token = randomUUID()
      sessions.delete(sessionToken(request))
      sessions.set(token, { user: account, expires: Date.now() + 28_800_000 })
      return json(response, 200, { user: account, capabilities }, {
        'Set-Cookie': 'vcp_mock=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800',
      })
    }
    if (!user) return problem(response, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
    const owner = user.id
    if (method === 'GET' && target === '/auth/session') return json(response, 200, { user, capabilities })
    if (method === 'POST' && target === '/auth/logout') {
      sessions.delete(sessionToken(request))
      return json(response, 204, undefined, {
        'Set-Cookie': 'vcp_mock=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
      })
    }

    if (historyList?.(request, response, requestUrl, owner)) return

    if (method === 'GET' && target === '/operations') {
      const kind = requestUrl.searchParams.get('input_kind') ?? 'CSV'
      return json(response, 200, connectedParity ? { ...fixtures.operations,
        items: operations.filter(operation => operation.input_kind === kind) } : fixtures.operations)
    }
    if (method === 'GET' && target === '/workflows') {
      if (parityWorkflows) return parityWorkflows.list(requestUrl, response, owner)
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

    if (parityWorkflows && await parityWorkflows.management(request, response, target, owner)) return
    const collection = parts[0]
    const id = parts[1]
    if (!connectedParity && method === 'POST' && /^\/mock\/workflows\/[^/]+\/(rename|archive)$/.test(target)) {
      const [, , workflowId, command] = parts
      const body = await bodyJson(request, response)
      if (!body) return
      const item = owned(workflows, workflowId, owner)
      if (!item || item.workflow.archived_at) return unavailable(response)
      if (command === 'rename' && (typeof body.name !== 'string' || !body.name.trim())) {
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
      // Metadata for the same owner-scoped legacy fixture used by draft history.
      if (!item && !connectedParity && owner === historyFixtureOwner && id === fixtures.save_response.workflow.id) {
        return json(response, 200, { ...fixtures.save_response.workflow, latest_version: versionSummary(fixtures.save_response) })
      }
      if (!item) return unavailable(response)
      return json(response, 200, { ...item.workflow, latest_version: versionSummary(item.latest), capabilities })
    }
    if (method === 'GET' && collection === 'workflow-versions' && parts.length === 2) {
      const item = owned(versions, id, owner)
      if (!item) return unavailable(response)
      const used = new Set(item.saved.graph.nodes.map(node => node.operation_version_id))
      return json(response, 200, { ...item.saved.version, graph: item.saved.graph,
        operations: operations.filter(operation => used.has(operation.id)) })
    }
    if (method === 'GET' && collection === 'workflow-saves' && parts.length === 2) {
      const saved = saves.get(qualifiedId(owner, id))
      return saved ? json(response, 200, { state: 'SUCCEEDED', result: saved.result }) : unavailable(response)
    }
    if (method === 'POST' && (target === '/workflows' || /^\/workflows\/[^/]+\/versions$/.test(target))) {
      const existing = id ? owned(workflows, id, owner) : undefined
      if (id && (!existing || (connectedParity && existing.workflow.archived_at !== null))) return unavailable(response)
      const body = await bodyJson(request, response)
      if (!body) return
      if (!isKey(body.request_key)) return problem(response, 400, 'INVALID_REQUEST', 'A request key is required.')
      const key = qualifiedId(owner, body.request_key)
      const signature = JSON.stringify([target, body])
      const previous = saves.get(key)
      if (previous) return previous.signature === signature ? json(response, 201, previous.result) : conflict(response)
      if (parityWorkflows && target === '/workflows' && Object.hasOwn(body, 'source_version_id')) return parityWorkflows.copy(response,owner,body,signature,body.request_key)
      if (existing && existing.latest.version.id !== body.base_version_id) {
        return problem(response, 409, 'VERSION_CONFLICT', 'A newer version is available.', {
          current_version_id: existing.latest.version.id,
        })
      }
      if (!existing && (typeof body.name !== 'string' || !body.name.trim())) {
        return problem(response, 422, 'GRAPH_INVALID', 'Enter a workflow name.', {
          field_errors: [{ path: 'name', code: 'REQUIRED', message: 'Enter a workflow name.' }],
        })
      }
      const invalid = validateGraph(body.graph, operations)
      if (invalid.length) return problem(response, 422, 'GRAPH_INVALID', 'Review the workflow before saving.', { field_errors: invalid })
      const workflow = existing?.workflow ?? { id: randomUUID(), name: body.name.trim(), created_at: now(), archived_at: null, ...(connectedParity ? {is_pinned:false} : {}) }
      const saved = saveGraph(workflow, (existing?.latest.version.version ?? 0) + 1, body.graph)
      workflows.set(workflow.id, { owner, workflow, latest: saved })
      versions.set(saved.version.id, { owner, saved })
      saves.set(key, { signature, result: saved })
      return json(response, 201, saved)
    }

    if (method === 'POST' && target === '/uploads') {
      const buffer = await bodyBytes(request, capabilities.max_upload_bytes + 65_536)
      if (!buffer) return problem(response, 413, 'UPLOAD_TOO_LARGE', 'Choose a file up to 10 MiB.')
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
      if (file.size > capabilities.max_upload_bytes) return problem(response, 413, 'UPLOAD_TOO_LARGE', 'Choose a file up to 10 MiB.')
      const csv = /\.csv$/i.test(file.name)
      const jsonInput = capabilities.json_to_csv === true && /\.json$/i.test(file.name)
      const image = imageEnabled && /\.(?:png|jpe?g)$/i.test(file.name)
      if (!csv && !image && !jsonInput) return problem(response, 415, 'UNSUPPORTED_FILE_TYPE', imageEnabled ? 'Choose a CSV, JSON, PNG or JPEG file.' : connectedParity ? 'Choose a CSV or JSON file.' : 'Choose a CSV file.')
      const bytes = Buffer.from(await file.arrayBuffer())
      const key = qualifiedId(owner, requestKey)
      // Private source digest survives conversion; raw JSON is never retained.
      const requestDigest = createHash('sha256').update(JSON.stringify(file.name)).update('\0').update(bytes).digest('hex')
      const previous = uploadKeys.get(key)
      if (previous) return previous.requestDigest === requestDigest
        ? (connectedParity && isExpired(previous.dto) ? problem(response,410,'UPLOAD_EXPIRED','File expired.') : json(response,201,previous.dto)) : conflict(response)
      let saved
      if (image) {
        try { saved = await imageFileRecord(owner, bytes, file.name) }
        catch (error) {
          if (error instanceof ImageMockError) return problem(response,error.status,error.code,error.message)
          throw error
        }
      } else if (jsonInput) {
        try { saved = fileRecord(owner, jsonToCsv(bytes), importedCsvName(file.name)) }
        catch (error) {
          if (error instanceof JsonImportError) return problem(response,error.status,error.code,error.message)
          throw error
        }
      } else {
        try { readCsv(bytes) }
        catch (error) { return problem(response, 422, 'INPUT_INVALID', 'The file is not valid UTF-8 CSV.', {
          field_errors: [{ path: 'file', code: 'INPUT_INVALID', message: error.message }],
        }) }
        saved = fileRecord(owner, bytes, file.name)
      }
      // IMAGE decoding is asynchronous; a concurrent retry may have won while it ran.
      const winner = uploadKeys.get(key)
      if (winner) return winner.requestDigest === requestDigest
        ? (connectedParity && isExpired(winner.dto) ? problem(response,410,'UPLOAD_EXPIRED','File expired.') : json(response,201,winner.dto)) : conflict(response)
      saved.requestDigest = requestDigest
      if (connectedParity) retainNewFile(saved)
      files.set(saved.dto.id, saved)
      uploadKeys.set(key, saved)
      return json(response, 201, saved.dto)
    }
    if (method === 'GET' && collection === 'uploads' && id === 'by-request' && parts.length === 3) {
      const entry = uploadKeys.get(qualifiedId(owner, parts[2]))
      return entry ? (connectedParity && isExpired(entry.dto) ? problem(response,410,'UPLOAD_EXPIRED','File expired.') : json(response, 200, entry.dto)) : unavailable(response)
    }
    if (method === 'GET' && collection === 'uploads' && (parts.length === 2 || parts[2] === 'download')) {
      const file = owned(files, id, owner)
      if (!file) return unavailable(response)
      if (connectedParity && isExpired(file.dto)) return problem(response,410,'UPLOAD_EXPIRED','File expired.')
      if (parts.length === 2) return json(response, 200, file.dto)
      const contentType = file.dto.media_kind === 'IMAGE' ? (file.dto.image_format === 'PNG' ? 'image/png' : 'image/jpeg') : 'text/csv; charset=utf-8'
      response.writeHead(200, { 'Content-Type': contentType, 'Content-Length': file.bytes.length,
        'Cache-Control': 'no-store', 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(file.dto.original_name) })
      return response.end(file.bytes)
    }

    if (method === 'POST' && collection === 'workflow-versions' && parts[2] === 'forecasts' && parts.length === 3) {
      const version = owned(versions,id,owner)
      if (!version || (connectedParity && owned(workflows,version.saved.version.workflow_id,owner)?.workflow.archived_at !== null)) return unavailable(response)
      const body = await bodyJson(request, response)
      if (!body) return
      const input = owned(files, body.input_upload_id, owner)
      if (!input || connectedParity && isExpired(input.dto)) return unavailable(response)
      if (connectedParity && versionKind(version.saved)!==input.dto.media_kind) return problem(response,422,'INPUT_KIND_MISMATCH','Choose a file matching the workflow input format.')
      // Only the exact bundled teaching sample in local parity has a published
      // eligible recommendation example. Arbitrary uploads and legacy mock
      // retain their original trade-off estimates; connected API is untouched.
      const sample = connectedParity && input.dto.original_name === 'sample.csv' && input.bytes.equals(localSampleBytes)
      const base = scenario('forecast-limited')
      const imageForecast = input.dto.media_kind === 'IMAGE' ? {
        accounting_scope: 'Local image processing only. No cloud runtime or billing estimate.',
        alternatives: base.alternatives.map(({priority})=>({priority,predicted_ms:null,predicted_cost:null,evidence_level:'UNAVAILABLE',uncertainty_note:'No measured cloud data for local processing.',launch_allowed:true,blocking_reason:null})),
      } : {}
      const result = { ...base, ...imageForecast, ...(sample ? {
        alternatives: localSampleRecommendation.alternatives,
        accounting_scope: localSampleRecommendation.accounting_scope,
        rate_date: localSampleRecommendation.rate_date,
        recommended_priority: localSampleRecommendation.recommended_priority,
        recommendation_reason: localSampleRecommendation.recommendation_reason,
      } : {}), id: randomUUID(), workflow_version_id: id,
        input_upload_id: body.input_upload_id, generated_at: now(), expires_at: new Date(Date.now() + 600_000).toISOString() }
      forecasts.set(result.id, { owner, result })
      return json(response, 200, result)
    }
    if (method === 'POST' && target === '/runs') {
      const body = await bodyJson(request, response)
      if (!body) return
      const version = owned(versions, body.workflow_version_id, owner)
      const input = owned(files, body.input_upload_id, owner)
      if (!version || !input || (connectedParity && owned(workflows,version.saved.version.workflow_id,owner)?.workflow.archived_at !== null)) return unavailable(response)
      if (connectedParity && versionKind(version.saved)!==input.dto.media_kind) return problem(response,422,'INPUT_KIND_MISMATCH','Choose a file matching the workflow input format.')
      if (!isKey(body.request_key)) return problem(response, 400, 'INVALID_REQUEST', 'A request key is required.')
      const key = qualifiedId(owner, body.workflow_version_id + ':' + body.request_key)
      const signature = JSON.stringify(body)
      const previous = runKeys.get(key)
      if (previous) return previous.signature === signature ? json(response, 200, previous.accepted) : conflict(response)
      if (connectedParity && isExpired(input.dto)) return unavailable(response)
      const forecast = owned(forecasts, body.forecast_id, owner)?.result
      if (!forecast || Date.parse(forecast.expires_at) <= Date.now() || forecast.workflow_version_id !== body.workflow_version_id ||
          forecast.input_upload_id !== body.input_upload_id) return problem(response, 409, 'FORECAST_STALE', 'Refresh the forecast.')
      const alternative = forecast.alternatives.find(option => option.priority === body.priority)
      if (!alternative?.launch_allowed) return problem(response, 422, 'NO_ELIGIBLE_RUNTIME', 'No runtime is available for this priority.')
      const run = createRun({ owner, version: version.saved, input, forecast, priority: body.priority,
        operations, decisionFixture: scenario('node-selection-fallback'),
        storeFile: file => files.set(file.dto.id, connectedParity ? retainNewFile(file) : file) })
      runs.set(run.id, run)
      runKeys.set(key, { signature, accepted: run.accepted })
      return json(response, 201, run.accepted)
    }
    if (method === 'GET' && collection === 'workflow-versions' && parts[2] === 'runs' &&
        parts[3] === 'by-request' && parts.length === 5) {
      const entry = runKeys.get(qualifiedId(owner, id + ':' + parts[4]))
      return entry ? json(response, 200, entry.accepted) : unavailable(response)
    }
    if (!connectedParity && method === 'POST' && target === '/mock/runs/' + controlRunId + '/cancel') {
      const demo = sessions.get(sessionToken(request))?.controlDemo
      if (!demo) return unavailable(response)
      demo.cancel()
      return json(response, 204)
    }
    if (method === 'GET' && collection === 'runs') {
      if (!connectedParity && id === controlRunId && owner === historyFixtureOwner) {
        const session = sessions.get(sessionToken(request))
        session.controlDemo ??= createControlDemo()
        const demo = session.controlDemo
        if (parts.length === 2) return json(response, 200, demo.history.at(-1))
        if (parts[2] === 'events' && parts.length === 3) {
          return streamRun(request, response, demo, requestUrl, () => currentSession(request))
        }
        if (parts[2] === 'nodes' && parts.length === 4) {
          const detail = demo.nodeDetail(parts[3])
          return detail ? json(response, 200, detail) : unavailable(response)
        }
        return unavailable(response)
      }
      const run = owned(runs, id, owner)
      // Retain legacy fixture detail only outside the current real mock catalogue.
      if (!connectedParity && !run && owner === historyFixtureOwner && parts.length === 2) {
        const snapshot = historySnapshots.get(id)
        if (snapshot) return json(response, 200, snapshot)
      }
      if (!run) return unavailable(response)
      if (parts.length === 2) return json(response, 200, connectedParity ? projectRetainedFiles(run.history.at(-1)) : run.history.at(-1))
      if (parts[2] === 'events' && parts.length === 3) return streamRun(request, response, run, requestUrl, () => currentSession(request), connectedParity ? projectRetainedFiles : undefined)
      if (parts[2] === 'nodes' && parts.length === 4) {
        const detail = run.nodeDetail(parts[3])
        return detail ? json(response, 200, connectedParity ? projectRetainedFiles(detail) : detail) : unavailable(response)
      }
    }

    if (method === 'GET' && target === '/research/comparisons') return json(response, 200, research)
    if (method === 'GET' && target === '/research/conditions/' + condition.condition.id) return json(response, 200, condition)
    return unavailable(response)
  }

  return (request, response, next) => {
    const url = new URL(request.url ?? '/', 'http://' + (request.headers.host ?? '127.0.0.1'))
    if (!url.pathname.startsWith('/api/v1/')) return next()
    if (connectedParity && (/^\/api\/v1\/(?:uploads|runs)(?:\/|$)/.test(url.pathname)
      || /^\/api\/v1\/workflow-versions\/[^/]+\/(?:forecasts|runs)(?:\/|$)/.test(url.pathname))) {
      // Sample at actual response-header publication, not before a potentially
      // long upload/decode. Covers error replies and successful downloads.
      const writeHead = response.writeHead
      response.writeHead = function (...args) {
        this.setHeader('X-Server-Time-Ms', String(Date.now()))
        return writeHead.apply(this, args)
      }
    }
    void route(request, response, url).catch(error => {
      if (response.destroyed) return
      if (!response.headersSent) problem(response, 500, 'INTERNAL_ERROR', 'The local mock request failed.')
      else response.end()
      console.error('[visual-cloud mock]', error.message)
    })
  }
}
