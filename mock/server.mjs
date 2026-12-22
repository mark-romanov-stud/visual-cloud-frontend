import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readCsv } from './csv.mjs'
import { validateGraph, saveGraph, now } from './workflows.mjs'
import { createRun, fileRecord, streamRun } from './runs.mjs'

const fixtures = JSON.parse(readFileSync(new URL(
  '../../Visual_Cloud_Frontend_Handoff_2026-12-07/fixtures/ui-scenarios.json', import.meta.url,
), 'utf8'))
const capabilities = {
  registration: false, workflow_management: false, history: false, detailed_measurements: false,
  cancellation: false, mobile_saved_run: false, research: false, supported_input_kinds: ['CSV'],
  max_upload_bytes: 10_485_760, max_graph_nodes: 30,
}
const accounts = [
  fixtures.user,
  { id: '00000000-0000-4000-8000-000000000002', email: 'second@example.test', username: 'second' },
]
const scenario = id => fixtures.scenarios.find(entry => entry.id === id).response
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

export function createMockMiddleware() {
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

  async function route(request, response, requestUrl) {
    const target = requestUrl.pathname.slice('/api/v1'.length)
    const parts = target.split('/').slice(1)
    const method = request.method
    const user = currentSession(request)

    if (method === 'POST' && request.headers.origin && request.headers.origin !== requestUrl.origin) {
      return problem(response, 403, 'ORIGIN_FORBIDDEN', 'The application origin is unavailable.')
    }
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

    if (method === 'GET' && target === '/operations') return json(response, 200, fixtures.operations)
    if (method === 'GET' && target === '/workflows') {
      const all = Array.from(workflows.values()).filter(item => item.owner === owner).reverse()
      const cursor = requestUrl.searchParams.get('cursor')
      const anchor = cursor ? all.findIndex(item => item.workflow.id === cursor) : -1
      const page = all.slice(anchor + 1, anchor + 21)
      return json(response, 200, {
        items: page.map(item => ({ ...item.workflow, latest_version: versionSummary(item.latest) })),
        next_cursor: all.length > anchor + 21 ? page.at(-1).workflow.id : null,
      })
    }

    const collection = parts[0]
    const id = parts[1]
    if (method === 'GET' && collection === 'workflows' && parts.length === 2) {
      const item = owned(workflows, id, owner)
      if (!item) return unavailable(response)
      return json(response, 200, { ...item.workflow, latest_version: versionSummary(item.latest), capabilities })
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
      const body = await bodyJson(request, response)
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
      if (!existing && (typeof body.name !== 'string' || !body.name.trim())) {
        return problem(response, 422, 'GRAPH_INVALID', 'Enter a workflow name.', {
          field_errors: [{ path: 'name', code: 'REQUIRED', message: 'Enter a workflow name.' }],
        })
      }
      const invalid = validateGraph(body.graph, fixtures.operations.items)
      if (invalid.length) return problem(response, 422, 'GRAPH_INVALID', 'Review the workflow before saving.', { field_errors: invalid })
      const workflow = existing?.workflow ?? { id: randomUUID(), name: body.name.trim(), created_at: now(), archived_at: null }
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
      if (!/\.csv$/i.test(file.name)) return problem(response, 415, 'UNSUPPORTED_FILE_TYPE', 'Choose a CSV file.')
      const bytes = Buffer.from(await file.arrayBuffer())
      const key = qualifiedId(owner, requestKey)
      const previous = uploadKeys.get(key)
      if (previous) return previous.dto.original_name === file.name && previous.bytes.equals(bytes)
        ? json(response, 201, previous.dto) : conflict(response)
      try { readCsv(bytes) }
      catch (error) { return problem(response, 422, 'INPUT_INVALID', 'The file is not valid UTF-8 CSV.', {
        field_errors: [{ path: 'file', code: 'INPUT_INVALID', message: error.message }],
      }) }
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
      const file = owned(files, id, owner)
      if (!file) return unavailable(response)
      if (parts.length === 2) return json(response, 200, file.dto)
      response.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Length': file.bytes.length,
        'Cache-Control': 'no-store', 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(file.dto.original_name) })
      return response.end(file.bytes)
    }

    if (method === 'POST' && collection === 'workflow-versions' && parts[2] === 'forecasts' && parts.length === 3) {
      if (!owned(versions, id, owner)) return unavailable(response)
      const body = await bodyJson(request, response)
      if (!body) return
      if (!owned(files, body.input_upload_id, owner)) return unavailable(response)
      const result = { ...scenario('forecast-limited'), id: randomUUID(), workflow_version_id: id,
        input_upload_id: body.input_upload_id, generated_at: now(), expires_at: new Date(Date.now() + 600_000).toISOString() }
      forecasts.set(result.id, { owner, result })
      return json(response, 200, result)
    }
    if (method === 'POST' && target === '/runs') {
      const body = await bodyJson(request, response)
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
      const run = createRun({ owner, version: version.saved, input, forecast, priority: body.priority,
        operations: fixtures.operations.items, decisionFixture: scenario('node-selection-fallback'),
        storeFile: file => files.set(file.dto.id, file) })
      runs.set(run.id, run)
      runKeys.set(key, { signature, accepted: run.accepted })
      return json(response, 201, run.accepted)
    }
    if (method === 'GET' && collection === 'workflow-versions' && parts[2] === 'runs' &&
        parts[3] === 'by-request' && parts.length === 5) {
      const entry = runKeys.get(qualifiedId(owner, id + ':' + parts[4]))
      return entry ? json(response, 200, entry.accepted) : unavailable(response)
    }
    if (method === 'GET' && collection === 'runs') {
      const run = owned(runs, id, owner)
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
    const url = new URL(request.url ?? '/', 'http://' + (request.headers.host ?? '127.0.0.1'))
    if (!url.pathname.startsWith('/api/v1/')) return next()
    void route(request, response, url).catch(error => {
      if (response.destroyed) return
      if (!response.headersSent) problem(response, 500, 'INTERNAL_ERROR', 'The local mock request failed.')
      else response.end()
      console.error('[visual-cloud mock]', error.message)
    })
  }
}
