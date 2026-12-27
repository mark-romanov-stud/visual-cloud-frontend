import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { cancellationDecoder, runDisplayState } from '../../src/runs/cancellation.ts'
import { decodeRunSnapshot, isTerminal } from '../../src/runs/model.ts'
import { runStatuses, nodeStatuses, attemptStatuses } from '../../src/contracts/runs.ts'

const raw = await readFile(new URL('../../fixtures/run-cancel-replay.sse', import.meta.url), 'utf8')
const [active, pending, cancelled] = raw.split(/\r?\n/).filter(line => line.startsWith('data:'))
  .map(line => JSON.parse(line.slice(5)))
const id = active.run.id
const requestedAt = pending.run.cancel_requested_at
const ack = { run_id: id, status: 'RUNNING', cancel_requested_at: requestedAt }
const decode = cancellationDecoder(id)

test('BE-14.10 · 202 acknowledges active cancellation, not terminal completion', () => {
  assert.deepEqual(decode(ack, 202), { kind: 'pending', requestedAt })
  assert.deepEqual(decode({ ...ack, status: 'ACCEPTED' }, 202), { kind: 'pending', requestedAt })
  for (const invalid of [{ ...ack, run_id: 'other' }, { ...ack, status: 'CANCELLED' },
    { ...ack, cancel_requested_at: null }, { ...ack, cancel_requested_at: 'yesterday' }, cancelled]) {
    assert.throws(() => decode(invalid, 202))
  }
  assert.throws(() => decode(ack, 200))
  assert.throws(() => decode(ack, 201))
  assert.throws(() => decode(undefined, 204))
})

test('BE-14.10 · 200 requires matching terminal snapshot and actual status', () => {
  for (const status of ['CANCELLED', 'SUCCEEDED', 'FAILED']) {
    const snapshot = { ...cancelled, run: { ...cancelled.run, status } }
    const result = decode(snapshot, 200)
    assert.equal(result.kind, 'terminal')
    assert.equal(result.snapshot.run.status, status)
  }
  assert.throws(() => decode(active, 200))
  assert.throws(() => decode({ ...cancelled, run: { ...cancelled.run, id: 'foreign' } }, 200))
  assert.throws(() => decode({ ...cancelled, capabilities: { can_cancel: true, can_run_again: true } }, 200))
  assert.throws(() => decode({ ...cancelled, capabilities: { can_run_again: true } }, 200))
})

test('BE-14.10 · pending projection respects actual server statuses and capability', () => {
  const running = decodeRunSnapshot(active)
  const cancelling = decodeRunSnapshot(pending)
  const finished = decodeRunSnapshot(cancelled)
  assert.deepEqual(runDisplayState(running, null), { status: 'RUNNING', showCancel: true })
  assert.deepEqual(runDisplayState(running, id), { status: 'CANCELLING', showCancel: false })
  assert.deepEqual(runDisplayState(running, 'other'), { status: 'RUNNING', showCancel: true })
  assert.deepEqual(runDisplayState(cancelling, null), { status: 'CANCELLING', showCancel: false })
  assert.deepEqual(runDisplayState({ ...running, canCancel: false }, null), { status: 'RUNNING', showCancel: false })
  for (const status of ['CANCELLED', 'SUCCEEDED', 'FAILED']) {
    assert.deepEqual(runDisplayState({ ...finished, run: { ...finished.run, status }, canCancel: true }, id),
      { status, showCancel: false })
  }
  assert.equal(isTerminal('CANCELLING'), false)
  assert.equal(isTerminal('CANCELLED'), true)
  assert.ok([runStatuses, nodeStatuses, attemptStatuses].every(values => values.includes('CANCELLED')))
  assert.equal(finished.results.length, 0)
  assert.equal(finished.intermediateFiles.length, 1)
  assert.deepEqual(finished.states.map(node => node.status), ['SUCCEEDED', 'CANCELLED', 'SKIPPED', 'SKIPPED'])
  assert.deepEqual(finished.states.slice(1).map(node => node.reason), ['RUN_CANCELLED', 'RUN_CANCELLED', 'RUN_CANCELLED'])
})
