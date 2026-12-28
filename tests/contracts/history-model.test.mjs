import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { decodeDraftHistoryPage, historyQueryError, historySearch, readHistoryQuery, readHistoryReturn } from '../../src/history/model.ts'

const fixtures = JSON.parse(await readFile(new URL('../../fixtures/ui-scenarios.json', import.meta.url), 'utf8'))
const page = fixtures.scenarios.find(item => item.id === 'history-list').response
const query = {status:'FAILED',from:'2026-11-24',to:'2026-11-24',cursor:'opaque+/= $'}
test('draft decoder preserves exact identities, nullable times and unknown versus empty environments', () => {
  assert.deepEqual(decodeDraftHistoryPage(page), page)
  const pending = structuredClone(page); pending.items[0].finished_at = null; pending.items[0].status = 'RUNNING'; pending.items[0].result_availability = 'NOT_READY'
  assert.deepEqual(decodeDraftHistoryPage(pending), pending)
  for (const change of [item=>{item.run_id=''},item=>{item.status='secret'},item=>{item.accepted_at='bad'},item=>{item.workflow_version.version=0},item=>{item.selected_environments=['unknown']},item=>{item.result_availability='secret'},item=>{item.finished_at='2025-11-24T00:00:00Z'}]) {
    const invalid=structuredClone(page); change(invalid.items[0]); assert.throws(()=>decodeDraftHistoryPage(invalid))
  }
  for (const date of ['2026-02-30T09:02:00Z','2026-11-24T24:00:00Z']) {
    const invalid=structuredClone(page); invalid.items[0].accepted_at=date; invalid.items[0].finished_at=date
    assert.throws(()=>decodeDraftHistoryPage(invalid))
  }
  assert.throws(()=>decodeDraftHistoryPage({...page,next_cursor:undefined}))
  assert.throws(()=>decodeDraftHistoryPage({...page,items:[page.items[0],page.items[0]]}))
})
test('draft filters use only status, period and opaque cursor; dates are validated before transport', () => {
  assert.deepEqual(readHistoryQuery(historySearch(query)),query)
  assert.deepEqual(Object.fromEntries(new URLSearchParams(historySearch(query,true))), {
    status:'FAILED',from:'2026-11-24T00:00:00.000Z',to:'2026-11-24T23:59:59.999Z',cursor:'opaque+/= $',
  })
  assert.equal(historyQueryError(query),null)
  for (const change of [{status:'QUEUED'},{from:'2026-11-25'},{to:'2026-02-30'},{from:'not a date'}]) assert.ok(historyQueryError({...query,...change}))
})
test('run history return is scoped to owner and exact run and only an internal workflow route', () => {
  const value={ownerId:'owner',workflowId:'workflow-id',runId:'run-id',returnTo:'/workflows/workflow-id/history'+historySearch(query),index:3}
  assert.deepEqual(readHistoryReturn(value,'owner','run-id'),value)
  assert.equal(readHistoryReturn(value,'other-owner','run-id'),null)
  assert.equal(readHistoryReturn(value,'owner','other-run'),null)
  for (const change of [{returnTo:'https://example.test/workflows/workflow-id/history'},{returnTo:'/workflows/foreign/history'},{returnTo:'/workflows/workflow-id/history?from=bad'},{index:3.5}]) assert.equal(readHistoryReturn({...value,...change},'owner','run-id'),null)
})
