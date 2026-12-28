import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createMockMiddleware } from '../../mock/server.mjs'

const fixtures = JSON.parse(await readFile(new URL('../../fixtures/ui-scenarios.json', import.meta.url), 'utf8'))
const scenario = id => fixtures.scenarios.find(item => item.id === id).response
const workflowId = fixtures.save_response.workflow.id
const history = scenario('history-list').items

async function localApi(t, connectedParity = true) {
  const middleware = createMockMiddleware({ connectedParity })
  const server = createServer((request, response) => middleware(request, response, () => { response.writeHead(404); response.end() }))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }))
  const origin = 'http://127.0.0.1:' + server.address().port
  async function login(email = 'demo@example.test') {
    const response = await fetch(origin + '/api/v1/auth/login', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'demo-password' }),
    })
    assert.equal(response.status, 200)
    return response.headers.get('set-cookie').split(';')[0]
  }
  const cookie = await login()
  async function request(path, { session = cookie, body } = {}) {
    const response = await fetch(origin + '/api/v1' + path, { method: body === undefined ? 'GET' : 'POST',
      headers: { ...(session ? { Cookie: session } : {}), Origin: origin, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    return { status: response.status, body: await response.json() }
  }
  return { request, login }
}

for (const connectedParity of [false, true]) test('draft history HTTP boundary · exact rows and snapshots in ' + (connectedParity ? 'parity' : 'legacy') + ' mock', async t => {
  const { request } = await localApi(t, connectedParity)
  const metadata = await request('/workflows/' + workflowId)
  assert.equal(metadata.status, 200)
  assert.equal(metadata.body.name, fixtures.save_response.workflow.name)
  const first = await request('/workflows/' + workflowId + '/runs')
  assert.equal(first.status, 200)
  assert.deepEqual(first.body.items, [history[0]])
  assert.equal(typeof first.body.next_cursor, 'string')
  const second = await request('/workflows/' + workflowId + '/runs?cursor=' + first.body.next_cursor)
  assert.deepEqual(second.body, { items: [history[1]], next_cursor: null })
  for (const item of history) {
    const detail = await request('/runs/' + item.run_id)
    assert.equal(detail.status, 200)
    assert.equal(detail.body.run.id, item.run_id)
    assert.equal(detail.body.run.workflow_version_id, item.workflow_version.id)
    assert.equal(detail.body.workflow.id, workflowId)
  }
})

test('draft history HTTP boundary · status, inclusive period, empty and invalid filter cases', async t => {
  const { request } = await localApi(t)
  const path = '/workflows/' + workflowId + '/runs'
  const failed = await request(path + '?status=FAILED')
  assert.deepEqual(failed.body, { items: [history[1]], next_cursor: null })
  const period = await request(path + '?status=SUCCEEDED&from=2026-11-24T09:02:00Z&to=2026-11-24T09:02:00Z')
  assert.deepEqual(period.body, { items: [history[0]], next_cursor: null })
  for (const query of ['status=RUNNING', 'from=2026-11-25T00:00:00Z', 'to=2026-11-23T23:59:59Z']) {
    const result = await request(path + '?' + query)
    assert.deepEqual(result, { status: 200, body: { items: [], next_cursor: null } })
  }
  for (const query of ['status=NOPE', 'status=', 'status=FAILED&status=SUCCEEDED', 'priority=BALANCED',
    'limit=1', 'from=invalid', 'from=2026-11-24', 'from=2026-02-30T00:00:00Z', 'from=2026-11-24T24:00:00Z',
    'from=2026-11-25T00:00:00Z&to=2026-11-24T00:00:00Z']) {
    const result = await request(path + '?' + query)
    assert.equal(result.status, 400, query)
    assert.equal(result.body.error.code, 'INVALID_REQUEST')
  }
})

test('draft history HTTP boundary · opaque cursors cannot cross filters or workflows', async t => {
  const { request } = await localApi(t)
  const path = '/workflows/' + workflowId + '/runs'
  const first = await request(path)
  const cursor = first.body.next_cursor
  const list = await request('/workflows')
  const other = list.body.items.find(item => item.id !== workflowId)
  assert.ok(other)
  assert.deepEqual(await request('/workflows/' + other.id + '/runs'), { status: 200, body: { items: [], next_cursor: null } })
  for (const target of [path + '?status=FAILED&cursor=' + cursor,
    path + '?from=2026-11-01T00:00:00Z&cursor=' + cursor,
    '/workflows/' + other.id + '/runs?cursor=' + cursor,
    path + '?cursor=malformed', path + '?cursor=', path + '?cursor=' + Buffer.from('{}').toString('base64url')]) {
    assert.equal((await request(target)).status, 400, target)
  }
})

test('draft history HTTP boundary · missing and foreign resources are safe, authentication required', async t => {
  const { request, login } = await localApi(t)
  const foreign = await login('second@example.test')
  const path = '/workflows/' + workflowId + '/runs'
  assert.equal((await request(path, { session: null })).status, 401)
  const foreignList = await request(path, { session: foreign })
  const missing = await request('/workflows/' + randomUUID() + '/runs', { session: foreign })
  for (const result of [foreignList, missing, await request('/runs/' + history[0].run_id, { session: foreign })]) {
    assert.equal(result.status, 404)
    assert.equal(result.body.error.code, 'RESOURCE_UNAVAILABLE')
    assert.equal(result.body.error.message, 'This resource is unavailable.')
  }
})

test('draft history HTTP boundary · archive unchanged and an independent active copy has no history', async t => {
  const { request } = await localApi(t)
  const original = (await request('/workflows/' + workflowId)).body
  const copy = await request('/workflows', { body: { name: 'History-free copy',
    source_version_id: original.latest_version.id, request_key: randomUUID() } })
  assert.equal(copy.status, 201)
  assert.equal(copy.body.workflow.archived_at, null)
  assert.equal(copy.body.workflow.is_pinned, false)
  assert.equal(copy.body.version.version, 1)
  assert.notEqual(copy.body.workflow.id, workflowId)
  assert.deepEqual(await request('/workflows/' + copy.body.workflow.id + '/runs'), { status: 200, body: { items: [], next_cursor: null } })
  assert.equal((await request('/workflows/' + workflowId + '/archive', { body: {} })).status, 200)
  const archived = (await request('/workflows/' + workflowId)).body
  assert.ok(archived.archived_at)
  const listed = await request('/workflows/' + workflowId + '/runs')
  assert.equal(listed.status, 200)
  assert.deepEqual(listed.body.items, [history[0]])
  assert.deepEqual((await request('/workflows/' + workflowId)).body, archived)
  const unsupported = await request('/workflows', { body: { name: 'Unsupported archived copy',
    source_version_id: archived.latest_version.id, request_key: randomUUID() } })
  assert.equal(unsupported.status, 404)
  assert.deepEqual((await request('/workflows/' + workflowId)).body, archived)
})
