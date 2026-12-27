import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clearJournal, readJournal, writeJournal } from '../../src/shared/recovery/journal.ts'

const decoder = value => value && typeof value === 'object' && typeof value.request_key === 'string' ? value : null
const first = { request_key: 'original-key', input_upload_id: 'input-1' }
const second = { request_key: 'other-key', input_upload_id: 'input-2' }
function setupStorage() {
  const values = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key),
    },
  })
  return values
}

test('recovery journal isolates owner, operation, and version; clears only matching receipt', () => {
  setupStorage()
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'empty' })
  assert.equal(writeJournal('alice', 'run-start', 'v1', first), true)
  assert.equal(writeJournal('alice', 'run-start', 'v1', second), false)
  assert.equal(writeJournal('alice', 'run-start', 'v1', first), true)
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'pending', value: first })
  for (const [owner, operation, scope] of [['bob', 'run-start', 'v1'], ['alice', 'workflow-save', 'v1'], ['alice', 'run-start', 'v2']]) {
    assert.deepEqual(readJournal(owner, operation, scope, decoder), { kind: 'empty' })
  }
  assert.equal(clearJournal('alice', 'run-start', 'v1', decoder, v => v.request_key === second.request_key), false)
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'pending', value: first })
  assert.equal(clearJournal('alice', 'run-start', 'v1', decoder, v => v.request_key === first.request_key), true)
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'empty' })
})

test('inaccessible or corrupt receipt must not be interpreted as an empty journal', () => {
  const storage = setupStorage()
  writeJournal('alice', 'run-start', 'v1', first)
  storage.set([...storage.keys()][0], '{bad JSON')
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'unavailable' })
  assert.equal(clearJournal('alice', 'run-start', 'v1', decoder, () => true), false)
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Storage disabled') } })
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'unavailable' })
  assert.equal(writeJournal('alice', 'run-start', 'v1', first), false)
})
