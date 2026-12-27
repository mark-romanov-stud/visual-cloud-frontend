import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeCardSummary, workflowListSearch } from '../../src/workflows/library-model.ts'

const orders = { input_kind: 'CSV', node_count: 4, operation_codes: ['validate', 'filter', 'filter', 'export'] }
test('BE-14 summary preserves duplicate operations and distinguishes unknown from no version', () => {
  assert.equal(decodeCardSummary({}), undefined)
  assert.deepEqual(decodeCardSummary({ input_kind: null, node_count: 0, operation_codes: [] }), { input_kind: null, node_count: 0, operation_codes: [] })
  assert.deepEqual(decodeCardSummary(orders), orders)
  assert.deepEqual(decodeCardSummary({ input_kind: 'IMAGE', node_count: 2, operation_codes: ['resize', 'export'] }), { input_kind: 'IMAGE', node_count: 2, operation_codes: ['resize', 'export'] })
})
test('BE-14 summary rejects partial and malformed metadata', () => {
  for (const bad of [{ input_kind: 'CSV' }, { ...orders, node_count: -1 }, { ...orders, node_count: 31 }, { ...orders, operation_codes: ['validate'] }, { ...orders, input_kind: 'JSON' }, { ...orders, operation_codes: ['validate', 7, 'filter', 'export'] }]) assert.throws(() => decodeCardSummary(bad))
})
test('BE-14 query trims literal search, preserves opaque cursor, supports legacy and all six sorts', () => {
  assert.equal(workflowListSearch({}), '')
  assert.equal(workflowListSearch({ q: '   ', cursor: 'uuid' }), '?cursor=uuid')
  const query = { q: '  A%_\\ B  ', sort: 'steps_desc', cursor: 'opaque+/= $' }
  assert.deepEqual(Object.fromEntries(new URLSearchParams(workflowListSearch(query))), { q: 'A%_\\ B', sort: 'steps_desc', cursor: 'opaque+/= $' })
  for (const sort of ['created_asc', 'created_desc', 'name_asc', 'name_desc', 'steps_asc', 'steps_desc']) assert.equal(new URLSearchParams(workflowListSearch({ sort })).get('sort'), sort)
  assert.throws(() => workflowListSearch({ q: 'a'.repeat(121) }))
})
