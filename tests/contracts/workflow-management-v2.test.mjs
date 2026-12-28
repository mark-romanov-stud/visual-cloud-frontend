import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { appendCards, canOpenWorkflow, decodePin, matchesSection, reconcileCard, workflowListSearch } from '../../src/workflows/library-model.ts'
import { decodeCopyIntent, validManagementName } from '../../src/workflows/copy-intent.ts'
import { executeCopyIntent } from '../../src/workflows/copy-execution.ts'

const scope = 'source-workflow'
const versionId = 'c5778d9c-173e-4704-95e5-3a375ab64fdf'
const key = randomUUID()
const created = '2026-12-27T00:00:00Z'
const source = { id: scope, name: 'Report', created_at: created, archived_at: null, is_pinned: false,
  latest_version: { id: versionId, version: 2, created_at: created },
  summary: { input_kind: 'CSV', node_count: 1, operation_codes: ['export'] } }

test('BE-14.3 pin metadata is strict optional; separate section queries preserve opaque cursors', () => {
  assert.equal(decodePin({}), undefined)
  assert.equal(decodePin({ is_pinned: false }), false)
  assert.equal(decodePin({ is_pinned: true }), true)
  for (const bad of [null, 1, 'true', [], {}]) assert.throws(() => decodePin({ is_pinned: bad }))
  assert.deepEqual(Object.fromEntries(new URLSearchParams(workflowListSearch({ section: 'pinned', sort: 'steps_desc', q: '  A%_   ', cursor: 'opaque+/= $' }))),
    { pinned_only: 'true', q: 'A%_', sort: 'steps_desc', cursor: 'opaque+/= $' })
  assert.deepEqual(Object.fromEntries(new URLSearchParams(workflowListSearch({ section: 'archive', sort: 'name_asc', cursor: 'archive-1' }))),
    { archived_only: 'true', sort: 'name_asc', cursor: 'archive-1' })
  assert.equal(workflowListSearch({ section: 'active' }), '')
})

test('Pin reconciliation never exposes legacy/unpinned/archived cards; does not overwrite loaded graph metadata', () => {
  const legacy = { ...source, is_pinned: undefined }
  const pinned = { ...source, is_pinned: true }
  assert.equal(matchesSection(legacy, 'pinned'), false)
  assert.equal(matchesSection(source, 'pinned'), false)
  assert.equal(matchesSection(pinned, 'pinned'), true)
  assert.equal(matchesSection({ ...pinned, archived_at: created }, 'pinned'), false)
  const newer = { ...source, name: 'Newest report', latest_version: { ...source.latest_version, version: 3 } }
  assert.deepEqual(reconcileCard([newer], pinned, 'active', '', false, true), [{ ...newer, is_pinned: true }])
  assert.deepEqual(reconcileCard([], pinned, 'pinned', '', true, true), [pinned])
  assert.deepEqual(reconcileCard([], pinned, 'pinned', 'Other', true, true), [])
  assert.deepEqual(reconcileCard([pinned], source, 'pinned', '', true, true), [])
})

test('Archive removes pin and active card, restore stays unpinned; independent cursor pages deduplicate', () => {
  const pinned = { ...source, is_pinned: true }
  const archived = { ...source, archived_at: created, is_pinned: false }
  assert.deepEqual(reconcileCard([pinned], archived, 'active', '', false), [])
  assert.deepEqual(reconcileCard([pinned], archived, 'pinned', '', true), [])
  assert.deepEqual(reconcileCard([], archived, 'archive', '', true), [archived])
  assert.deepEqual(reconcileCard([archived], source, 'archive', '', true), [])
  assert.equal(matchesSection(source, 'pinned'), false)
  const first = Array.from({length:50}, (_, i) => ({...pinned, id: 'pin-' + i}))
  assert.equal(appendCards(first, [first[49], { ...pinned, id: 'pin-50' }]).length, 51)
})

test('Direct saved routes permit matching active metadata only', () => {
  assert.equal(canOpenWorkflow(source, scope), true)
  assert.equal(canOpenWorkflow({ ...source, archived_at: created }, scope), false)
  assert.equal(canOpenWorkflow({ ...source, id: 'foreign-workflow' }, scope), false)
})

test('Copy intention validates names and UUIDs without accepting extra payload fields', () => {
  assert.equal(validManagementName(' '.repeat(5)), false)
  assert.equal(validManagementName('😀'.repeat(120)), true)
  assert.equal(validManagementName('x'.repeat(121)), false)
  const body = { name: 'Report copy', source_version_id: versionId, request_key: key }
  assert.deepEqual(decodeCopyIntent({...body, owner: 'not sent', graph: {}}), body)
  assert.equal(decodeCopyIntent({...body, source_version_id:'invalid'}), null)
  assert.equal(decodeCopyIntent({...body, name:' spaces '}), null)
})

const copyResult = name => ({ workflow: { id: 'copy-result', name, created_at: created, archived_at: null },
  version: { id: 'copy-v1', workflow_id: 'copy-result', version: 1, created_at: created, published_at: created } })

function copyHarness() {
  let receipt = null
  let expectedKey = null
  let mode = 'lost'
  let postBodies = []
  let lookups = []
  let keys = 0
  const dependencies = {
    read: () => receipt ? {kind:'pending',value:receipt} : {kind:'empty'},
    claim: async body => { if (receipt) return false; receipt = {...body}; return true },
    retire: async body => { if (receipt?.request_key !== body.request_key) return false; receipt = null; return true },
    lookup: async key => { lookups.push(key); return mode === 'confirmed' ? copyResult('Report copy') : null },
    post: async body => { postBodies.push({...body}); if (mode === 'ok') return copyResult(body.name); throw new Error(mode) },
    classify: error => error.message === 'lost' ? 'uncertain' : 'retain',
    createKey: () => { keys++; return key },
  }
  return {
    run: (overrides = {}) => executeCopyIntent({ workflowId: scope, versionId, name:'Report copy',
      expectedKey, signal:new AbortController().signal, onReceipt: next => { expectedKey = next }, dependencies, ...overrides }),
    mode: value => { mode=value },
    state: () => ({receipt, expectedKey, postBodies, lookups, keys}),
    retireElsewhere: () => { receipt=null },
  }
}

test('Copy survives failed response, stale lookup and reload with immutable original name/version/key', async () => {
  const h = copyHarness()
  await assert.rejects(h.run(), /could not be confirmed/)
  const original = { name:'Report copy', source_version_id:versionId, request_key:key }
  assert.deepEqual(h.state().receipt, original)
  h.mode('ok')
  await h.run({ name:'Different name', versionId:'753d1477-2e5b-4d61-9a9e-c3d05cf6e22b' })
  assert.deepEqual(h.state().postBodies, [original, original])
  assert.deepEqual(h.state().lookups, [key, key])
  assert.equal(h.state().keys, 1)
  assert.equal(h.state().receipt, null)
})

test('Copy request conflict retains receipt and a confirmed lookup does not repeat the POST', async () => {
  const h = copyHarness()
  h.mode('conflict')
  await assert.rejects(h.run(), /conflict/)
  assert.equal(h.state().expectedKey, key)
  h.mode('confirmed')
  await h.run()
  assert.equal(h.state().postBodies.length, 1)
  assert.equal(h.state().keys, 1)
  assert.equal(h.state().receipt, null)
})

test('Copy prevents stale dialog from replaying retired intent or automatically adopting another tab\'s copy', async () => {
  const h = copyHarness()
  await assert.rejects(h.run(), /could not be confirmed/)
  await assert.rejects(h.run({ expectedKey:null }), /pending copy changed/)
  h.retireElsewhere()
  await assert.rejects(h.run(), /pending copy changed/)
  assert.equal(h.state().postBodies.length, 1)
  assert.equal(h.state().keys, 1)
})

test('Generic 400 and 404 preserve the claimed copy even on the first attempt', async () => {
  for (const rejection of ['pre-lock 400', 'early 404']) {
    const h = copyHarness()
    h.mode(rejection)
    await assert.rejects(h.run(), new RegExp(rejection))
    assert.equal(h.state().receipt.request_key,key)
    h.mode('ok')
    await h.run({ name:'Different copy name' })
    assert.deepEqual(h.state().postBodies[0],h.state().postBodies[1])
    assert.equal(h.state().keys,1)
  }
})

test('Concurrent same-key retry can still succeed after first tab receives an early 404', async () => {
  let receipt = null
  let keys = 0
  let writes = []
  const firstStarted = Promise.withResolvers(), firstReply = Promise.withResolvers()
  const secondStarted = Promise.withResolvers(), secondReply = Promise.withResolvers()
  const dependencies = {
    read: () => receipt ? {kind:'pending',value:receipt} : {kind:'empty'},
    claim: async body => { if (receipt) return false; receipt = {...body}; return true },
    retire: async body => { if (!receipt) return true; if (receipt.request_key !== body.request_key) return false; receipt=null;return true },
    lookup: async () => null,
    post: async body => {
      writes.push({...body})
      if (writes.length === 1) { firstStarted.resolve(); await firstReply.promise; throw new Error('early 404') }
      secondStarted.resolve()
      await secondReply.promise
      return copyResult(body.name)
    },
    classify: () => 'retain',
    createKey: () => { keys++;return key },
  }
  const run = expectedKey => executeCopyIntent({workflowId:scope,versionId,name:'Report copy',expectedKey,
    signal:new AbortController().signal,onReceipt:()=>{},dependencies})
  const first = assert.rejects(run(null), /early 404/)
  await firstStarted.promise
  // The second tab read the same claimed receipt and received a lookup 404.
  const second = run(key)
  await secondStarted.promise
  firstReply.resolve()
  await first
  assert.equal(receipt.request_key,key)
  // A fresh tab cannot mint another key while the first copy may still commit.
  await assert.rejects(run(null), /pending copy changed/)
  assert.equal(keys,1)
  secondReply.resolve()
  await second
  assert.equal(receipt,null)
  assert.equal(writes.length,2)
  assert.deepEqual(writes[0],writes[1])
})
