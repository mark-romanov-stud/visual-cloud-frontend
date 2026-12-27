import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readDraftSeed } from '../../src/workflows/draft-seed.ts'

test('draft navigation seed is restored only for its originating account', () => {
  const priorHistory = { ownerId: 'owner-a', name: 'Private draft', kind: 'IMAGE' }
  assert.deepEqual(readDraftSeed(priorHistory, 'owner-a'), { name: 'Private draft', kind: 'IMAGE' })
  assert.equal(readDraftSeed(priorHistory, 'owner-b'), undefined)
  assert.equal(readDraftSeed({ name: 'Legacy private draft', kind: 'CSV' }, 'owner-a'), undefined)
})

test('draft navigation seed validates and normalizes its content without including the owner', () => {
  const ownerId = 'owner-a'
  assert.deepEqual(readDraftSeed({ ownerId, name: '  draft  ', kind: 'CSV' }, ownerId), { name: 'draft', kind: 'CSV' })
  assert.deepEqual(readDraftSeed({ ownerId, name: 'x'.repeat(65), kind: 'CSV' }, ownerId), { name: 'x'.repeat(64), kind: 'CSV' })
  for (const invalid of [null, {}, { ownerId, name: '  ', kind: 'CSV' }, { ownerId, name: 'draft', kind: 'JSON' }]) {
    assert.equal(readDraftSeed(invalid, ownerId), undefined)
  }
})
