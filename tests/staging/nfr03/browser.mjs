import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export const viewport = { width: 1440, height: 900 }

export async function login(page, origin, account) {
  await page.goto(origin)
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('Password').fill(account.password)
  const response = page.waitForResponse(r => r.url() === `${origin}/api/v1/auth/login` && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  assert.equal((await response).status(), 200, 'Staging login must succeed.')
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
}

export async function instrument(page) {
  await page.addInitScript(() => {
    window.__vcpNfr03 = { rendered: [], control: [], controlState: 'not-started', visibilityEvents: [] }
    document.addEventListener('visibilitychange', () => window.__vcpNfr03.visibilityEvents.push({ atMs: Date.now(), state: document.visibilityState }))
    window.addEventListener('visual-cloud:run-rendered', event => {
      const { runId, revision, observedAt, displayedAt, nodes } = event.detail
      const element = document.querySelector('.run-page[data-revision]')
      const visibleNodes = Array.from(element?.querySelectorAll('[data-run-node], [data-mobile-run-node]') ?? [])
        .filter(node => node.getClientRects().length > 0)
        .map(node => ({ nodeId: node.dataset.runNode ?? node.dataset.mobileRunNode, status: node.dataset.nodeStatus }))
      const domNodes = Array.from(new Map(visibleNodes.map(node => [node.nodeId, node])).values())
      window.__vcpNfr03.rendered.push({ runId, revision, observedAt, displayedAtMs: displayedAt,
        nodes, domRevision: element?.dataset.revision ?? null, domNodes, visibility: document.visibilityState,
        path: location.pathname })
    })
  })
}

export async function createChain(page) {
  // A fresh immutable saved version is prepared once. Each independent browser
  // session launches one fresh run through the UI against this same version.
  const key = randomUUID()
  const result = await page.evaluate(async key => {
    const catalog = await fetch('/api/v1/operations?input_kind=CSV', { credentials: 'include', cache: 'no-store' })
    if (!catalog.ok) return { error: 'catalog', status: catalog.status }
    const { items } = await catalog.json()
    const steps = [
      ['validate', { required_columns: ['price'] }],
      ['filter', { column: 'price', operator: 'GT', value: 0 }],
      ['transform', { source: 'price', target: 'amount' }],
      ['validate', { required_columns: ['amount'] }],
      ['filter', { column: 'amount', operator: 'GT', value: 0 }],
      ['transform', { source: 'amount', target: 'price' }],
      ['validate', { required_columns: ['price'] }],
      ['filter', { column: 'price', operator: 'GT', value: 0 }],
      ['transform', { source: 'price', target: 'amount' }],
      ['export', { delimiter: ',' }],
    ]
    const nodes = steps.map(([code, parameters], index) => {
      const operation = items.find(o => o.code === code && o.version === 1 && o.input_kind === 'CSV' && o.output_kind === 'CSV')
      return { client_id: `nfr03-block-${index + 1}`, operation_version_id: operation?.id, title: `${index + 1} ${code}`,
        parameters, position_x: index % 5 * 190, position_y: Math.floor(index / 5) * 112 }
    })
    if (nodes.some(n => !n.operation_version_id)) return { error: 'missing-operation' }
    const graph = { nodes, edges: nodes.slice(1).map((node, i) => ({ source_client_id: nodes[i].client_id, target_client_id: node.client_id })) }
    const response = await fetch('/api/v1/workflows', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request_key: key, name: `BE09 NFR03 ${key.slice(0, 8)}`, graph }) })
    if (!response.ok) return { error: 'create-workflow', status: response.status }
    const saved = await response.json()
    return { status: response.status, workflowId: saved.workflow?.id, versionId: saved.version?.id, graph: saved.graph, nodes: graph.nodes }
  }, key)
  assert.equal(result.status, 201, `NFR03 graph setup failed: ${result.error ?? 'no confirmed response'} ${result.status ?? ''}`)
  assert.ok(result.workflowId && result.versionId && result.graph?.nodes?.length === 10 && result.graph?.edges?.length === 9)
  const byTitle = new Map(result.graph.nodes.map(node => [node.title, node.id]))
  const expectedNodes = result.nodes.map(node => ({ title: node.title, id: byTitle.get(node.title) }))
  assert.ok(expectedNodes.every(node => typeof node.id === 'string') && new Set(expectedNodes.map(node => node.id)).size === 10)
  const links = new Set(result.graph.edges.map(edge => `${edge.source_node_id}/${edge.target_node_id}`))
  assert.ok(expectedNodes.slice(1).every((node, i) => links.has(`${expectedNodes[i].id}/${node.id}`)), 'Saved graph must be the exact ordered ten-block chain.')
  return { workflowId: result.workflowId, versionId: result.versionId, expectedNodes,
    graph: result.graph, launchPath: `/workflows/${result.workflowId}/versions/${result.versionId}/launch` }
}

export async function sampleClock(page, path, phase, expectedStatus) {
  return page.evaluate(async ({ path, phase, expectedStatus }) => {
    const samples = []
    for (let i = 0; i < 3; i++) {
      const sendMs = Date.now(), monotonicStartMs = performance.now()
      try {
        const response = await fetch(path, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(8000) })
        const receiveMs = Date.now(), monotonicElapsedMs = performance.now() - monotonicStartMs
        samples.push({ phase, expectedStatus, status: response.status, sendMs, receiveMs, monotonicStartMs, monotonicElapsedMs,
          date: response.headers.get('date'), serverHeader: response.headers.get('server'), age: Number(response.headers.get('age') ?? 0), cacheControl: response.headers.get('cache-control') })
        await response.body?.cancel().catch(() => {})
      } catch {
        samples.push({ phase, expectedStatus, status: null, sendMs, receiveMs: Date.now(), monotonicStartMs,
          monotonicElapsedMs: performance.now() - monotonicStartMs, date: null, age: null })
      }
      if (i < 2) await new Promise(resolve => setTimeout(resolve, 270 + i * 120))
    }
    return samples
  }, { path, phase, expectedStatus })
}

export async function startControl(page, runId) {
  await page.evaluate(id => {
    const state = window.__vcpNfr03
    if (!state || state.controlRunId !== undefined) return
    state.controlRunId = id
    state.controlState = 'connecting'
    const stream = new EventSource(`/api/v1/runs/${encodeURIComponent(id)}/events?after_revision=0`, { withCredentials: true })
    window.__vcpNfr03Control = stream
    stream.addEventListener('open', () => { state.controlState = 'open' })
    stream.addEventListener('error', () => {
      state.controlState = stream.readyState === EventSource.CLOSED ? 'closed' : 'reconnecting'
    })
    for (const type of ['run_snapshot', 'resync']) stream.addEventListener(type, event => {
      let body
      try { body = JSON.parse(event.data) } catch {
        state.control.push({ type, eventId: event.lastEventId, invalid: 'malformed-json', receivedAtMs: Date.now() })
        return
      }
      state.control.push({ type, eventId: event.lastEventId, runId: body.run?.id, revision: body.revision,
        observedAt: body.observed_at, status: body.run?.status, versionId: body.run?.workflow_version_id,
        nodes: Array.isArray(body.nodes) ? body.nodes.map(node => ({ nodeId: node.node_id, status: node.status })) : [],
        receivedAtMs: Date.now() })
      if (body.run?.id === id && ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(body.run?.status)) {
        state.controlState = 'terminal'
        stream.close()
      }
    })
  }, runId)
}

export async function readEvidence(page) {
  return page.evaluate(() => {
    window.__vcpNfr03Control?.close()
    return structuredClone(window.__vcpNfr03)
  })
}
