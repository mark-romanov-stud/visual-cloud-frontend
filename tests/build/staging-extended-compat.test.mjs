import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { publishPngVersion } from '../staging/extended/browser.mjs'

const origin = process.env.VCP_CONNECTED_DIST_ORIGIN
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/, 'Provide a local production preview URL.')
const fixtures = JSON.parse(await readFile(new URL('../../fixtures/ui-scenarios.json', import.meta.url), 'utf8'))
const base = fixtures.save_response
const session = fixtures.scenarios.find(scenario => scenario.id === 'session-active').response

test('Staging PNG harness publishes once through R2 controls, then reuses journal (all HTTP responses intercepted)', async t => {
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const operations = ['resize', 'export'].map((code, index) => ({
    ...fixtures.operations.items[0], id: randomUUID(), code, title: index ? 'Export image' : 'Resize',
    input_kind: 'IMAGE', output_kind: 'IMAGE', parameter_contract: {},
  }))
  const graph = {
    nodes: operations.map((operation, index) => ({
      id: randomUUID(), operation_version_id: operation.id, title: operation.title,
      parameters: index ? { format: 'JPEG', quality: 85 } : { max_width: 800, max_height: 600 },
      position_x: 100 + 180 * index, position_y: 120,
    })),
    edges: [],
  }
  graph.edges = [{ source_node_id: graph.nodes[0].id, target_node_id: graph.nodes[1].id }]
  const previous = { ...base.version, graph, operations }
  const published = { ...previous, id: randomUUID(), version: previous.version + 1,
    graph: { ...graph, nodes: graph.nodes.map((node, index) => index ? { ...node, parameters: { format: 'PNG' } } : node) } }
  const workflow = { ...base.workflow, name: 'Synthetic image workflow' }
  const journal = {}, updates = [], unexpected = []
  const evidence = { journal, update(label, patch) { updates.push(patch); journal[label] = { ...journal[label], ...patch } } }
  let posts = 0
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url())
    if (url.origin !== origin) { unexpected.push(url.origin); return route.abort() }
    if (!url.pathname.startsWith('/api/v1/')) return route.continue()
    const path = url.pathname.slice('/api/v1'.length)
    if (request.method() === 'POST' && path === '/workflows/' + workflow.id + '/versions') {
      posts++
      const payload = request.postDataJSON()
      assert.equal(payload.base_version_id, previous.id)
      assert.ok(payload.request_key)
      assert.deepEqual(payload.graph.nodes.map(node => node.parameters), published.graph.nodes.map(node => node.parameters))
      return route.fulfill({ status: 201, json: { workflow, version: published, graph: published.graph,
        node_id_map: payload.graph.nodes.map((node, index) => ({ client_id: node.client_id, node_id: graph.nodes[index].id })) } })
    }
    if (request.method() !== 'GET') { unexpected.push(request.method() + ' ' + path); return route.abort() }
    if (path === '/auth/session') return route.fulfill({ json: { ...session, capabilities: { ...session.capabilities,
      supported_input_kinds: ['CSV', 'IMAGE'], supported_image_formats: ['JPEG', 'PNG'], max_image_pixels: 20_000_000 } } })
    if (path === '/workflows') return route.fulfill({ json: { items: [{ ...workflow, latest_version: posts ? published : previous }], next_cursor: null } })
    if (path === '/workflows/' + workflow.id) return route.fulfill({ json: { ...workflow, latest_version: posts ? published : previous } })
    if (path === '/workflow-versions/' + previous.id) return route.fulfill({ json: previous })
    if (path === '/workflow-versions/' + published.id) return route.fulfill({ json: published })
    if (path === '/operations') return route.fulfill({ json: url.searchParams.get('input_kind') === 'IMAGE' ? { items: operations, next_cursor: null } : fixtures.operations })
    unexpected.push(path)
    return route.fulfill({ status: 404, json: { error: { code: 'RESOURCE_NOT_FOUND' } } })
  })
  await page.goto(origin + '/workflows')
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
  const result = await publishPngVersion(page, previous, evidence, origin)
  assert.equal(result.id, published.id)
  assert.equal(posts, 1)
  assert.equal(updates.length, 2)
  assert.ok(updates[0].requestKey)
  assert.equal(updates[1].versionId, published.id)
  assert.equal(page.url(), origin + '/workflows')
  assert.equal((await publishPngVersion(page, previous, evidence, origin)).id, published.id)
  assert.equal(posts, 1, 'Journal recovery must not submit another save.')
  assert.deepEqual(unexpected, [])
})
