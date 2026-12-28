import assert from 'node:assert/strict'
import { test, afterEach } from 'node:test'
import { claimJournal, readJournal, retireJournal } from '../../src/shared/recovery/journal.ts'

const decoder = value => value && typeof value === 'object' && typeof value.request_key === 'string' ? value : null
const first = { request_key: 'original-key', input_upload_id: 'input-1' }
const second = { request_key: 'other-key', input_upload_id: 'input-2' }
const descriptors = Object.fromEntries(['localStorage', 'navigator', 'indexedDB'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))

afterEach(() => {
  for (const [key, descriptor] of Object.entries(descriptors)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else delete globalThis[key]
  }
})

function setupJournal() {
  const values = new Map()
  const held = new Set()
  const queue = new Map()
  const requests = []
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => {
        assert.ok(held.has(key), 'writes require the same exclusive lock')
        values.set(key, value)
      },
      removeItem: key => {
        assert.ok(held.has(key), 'retirements require the same exclusive lock')
        values.delete(key)
      },
    },
  })
  const ledger = new Map()
  // The authoritative record is independent of each renderer's stale mirror.
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: {
      open() {
        const request = {}
        request.result = {
          close() {},
          transaction() {
            const tx = {
              abort() { this.aborted = true; queueMicrotask(() => this.onabort?.()) },
              objectStore() {
                return {
                  get(key) {
                    const read = { result: ledger.get(key) }
                    queueMicrotask(() => {
                      read.onsuccess?.()
                      if (!tx.aborted) queueMicrotask(() => tx.oncomplete?.())
                    })
                    return read
                  },
                  put(value, key) { assert.ok(held.has(key)); ledger.set(key, value) },
                }
              },
            }
            return tx
          },
        }
        queueMicrotask(() => request.onsuccess?.())
        return request
      },
    },
  })
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      locks: {
        request(key, options, change) {
          requests.push({ key, mode: options.mode })
          const result = (queue.get(key) ?? Promise.resolve()).then(async () => {
            assert.ok(!held.has(key), 'claims for a slot must not overlap')
            held.add(key)
            try {
              return await change()
            } finally {
              held.delete(key)
            }
          })
          queue.set(key, result.catch(() => {}))
          return result
        },
      },
    },
  })
  return { values, requests }
}

test('recovery journal isolates owner, operation, and version; clears only matching receipt', async () => {
  const { requests } = setupJournal()
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'empty' })
  assert.equal(await claimJournal('alice', 'run-start', 'v1', first), true)
  assert.equal(await claimJournal('alice', 'run-start', 'v1', second), false)
  assert.equal(await claimJournal('alice', 'run-start', 'v1', first), true)
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'pending', value: first })
  for (const [owner, operation, scope] of [['bob', 'run-start', 'v1'], ['alice', 'workflow-save', 'v1'], ['alice', 'run-start', 'v2']]) {
    assert.deepEqual(readJournal(owner, operation, scope, decoder), { kind: 'empty' })
    assert.equal(await claimJournal(owner, operation, scope, second), true)
  }
  assert.equal(await retireJournal('alice', 'run-start', 'v1', decoder, v => v.request_key === second.request_key), false)
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'pending', value: first })
  assert.equal(await retireJournal('alice', 'run-start', 'v1', decoder, v => v.request_key === first.request_key), true)
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'empty' })
  for (const [owner, operation, scope] of [['bob', 'run-start', 'v1'], ['alice', 'workflow-save', 'v1'], ['alice', 'run-start', 'v2']]) {
    assert.deepEqual(readJournal(owner, operation, scope, decoder), { kind: 'pending', value: second })
  }
  assert.equal(new Set(requests.map(({ key }) => key)).size, 4)
  assert.ok(requests.every(({ mode }) => mode === 'exclusive'))
})

test('competing claims and retirements for a slot use the same exclusive lock', async () => {
  const { requests } = setupJournal()
  assert.deepEqual(await Promise.all([
    claimJournal('alice', 'run-start', 'v1', first),
    claimJournal('alice', 'run-start', 'v1', second),
  ]), [true, false])
  assert.deepEqual(await Promise.all([
    retireJournal('alice', 'run-start', 'v1', decoder, v => v.request_key === first.request_key),
    claimJournal('alice', 'run-start', 'v1', second),
    retireJournal('alice', 'run-start', 'v1', decoder, v => v.request_key === first.request_key),
  ]), [true, true, false])
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'pending', value: second })
  assert.equal(requests.length, 5)
  assert.equal(new Set(requests.map(({ key }) => key)).size, 1)
  assert.ok(requests.every(({ mode }) => mode === 'exclusive'))
})

test('inaccessible or corrupt receipt must not be interpreted as an empty journal', async () => {
  const { values } = setupJournal()
  assert.equal(await claimJournal('alice', 'run-start', 'v1', first), true)
  values.set([...values.keys()][0], '{bad JSON')
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'unavailable' })
  assert.equal(await retireJournal('alice', 'run-start', 'v1', decoder, () => true), false)
  assert.equal(await claimJournal('alice', 'run-start', 'v1', second), false)
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Storage disabled') } })
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'unavailable' })
  assert.equal(await claimJournal('alice', 'run-start', 'v1', first), false)
  assert.equal(await retireJournal('alice', 'run-start', 'v1', decoder, () => true), false)
})

test('missing or rejected Web Locks fail closed without modifying storage', async () => {
  const { values } = setupJournal()
  assert.equal(await claimJournal('alice', 'run-start', 'v1', first), true)
  const before = [...values]
  for (const navigator of [
    {},
    { locks: { request() { throw new Error('Lock request failed') } } },
    { locks: { request() { return Promise.reject(new Error('Lock request rejected')) } } },
  ]) {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navigator })
    assert.equal(await claimJournal('alice', 'run-start', 'v2', first), false)
    assert.equal(await retireJournal('alice', 'run-start', 'v1', decoder, () => true), false)
    assert.deepEqual([...values], before)
  }
})

test('ledger remains authoritative when renderer localStorage has not observed a previous write or retirement', async () => {
  const { values } = setupJournal()
  assert.equal(await claimJournal('alice', 'run-start', 'v1', first), true)
  const [key] = values.keys()
  values.delete(key) // Another renderer still sees the pre-claim snapshot.
  assert.equal(await claimJournal('alice', 'run-start', 'v1', second), false)
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'pending', value: first })
  assert.equal(await retireJournal('alice', 'run-start', 'v1', decoder, v => v.request_key === first.request_key), true)
  values.set(key, JSON.stringify(first)) // Stale pre-retirement mirror cannot resurrect the old receipt.
  assert.equal(await claimJournal('alice', 'run-start', 'v1', second), true)
  assert.deepEqual(readJournal('alice', 'run-start', 'v1', decoder), { kind: 'pending', value: second })
})

test('legacy pending receipt is migrated before a conflicting claim; unavailable ledger blocks mutations', async () => {
  const { values } = setupJournal()
  const key = 'vcp:mutation-recovery:v1:alice:run-start:v1'
  values.set(key, JSON.stringify(first))
  assert.equal(await claimJournal('alice', 'run-start', 'v1', second), false)
  assert.equal(await claimJournal('alice', 'run-start', 'v1', first), true)
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined })
  assert.equal(await claimJournal('alice', 'run-start', 'v2', second), false)
  assert.equal(await retireJournal('alice', 'run-start', 'v1', decoder, () => true), false)
  assert.equal(values.get(key), JSON.stringify(first))
})
