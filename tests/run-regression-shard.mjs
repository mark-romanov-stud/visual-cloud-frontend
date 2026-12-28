import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

// Approximate seconds from the serial browser job; only scheduling hints,
// never test inclusion criteria. New test files join the least-loaded shard.
const weights = {
  'advanced-input-preview.test.mjs': 17,
  'api-recovery.test.mjs': 12,
  'auth-mail.test.mjs': 28,
  'auth-feedback.test.mjs': 5,
  'auth.test.mjs': 15,
  'connected-cancellation.test.mjs': 27,
  'connected-registration.test.mjs': 13,
  'editor-toolbar-tabs.test.mjs': 18,
  'field-select.test.mjs': 13,
  'focused-touch-accessibility.test.mjs': 15,
  'file-retention.test.mjs': 3,
  'history-connected.test.mjs': 15,
  'history.test.mjs': 8,
  'interaction-state-hierarchy.test.mjs': 16,
  'launch.test.mjs': 57,
  'json-import.test.mjs': 25,
  'library-feedback.test.mjs': 12,
  'parity-auth.test.mjs': 3,
  'parity-image.test.mjs': 7,
  'preview.test.mjs': 32,
  'profile.test.mjs': 40,
  'r1-adaptive.test.mjs': 65,
  'r2-mobile-editor.test.mjs': 9,
  'rate-limit-feedback.test.mjs': 15,
  'recovery-feedback.test.mjs': 30,
  'research-live.test.mjs': 8,
  'research.test.mjs': 13,
  'run-control.test.mjs': 7,
  'runs.test.mjs': 38,
  'workflow-library-be14.test.mjs': 27,
  'workflow-management-v2.test.mjs': 17,
  'workflows.test.mjs': 16,
}
const root = new URL('./', import.meta.url)
const inventory = readdirSync(root).filter(name => name.endsWith('.test.mjs')).sort()
// The feedback matrix is split by device in the workflow; every theme/state runs
// once per device, rather than executing the whole 126-state file on one runner.
const dedicated = ['feedback-matrix.test.mjs'].filter(name=>inventory.includes(name))
const files = inventory.filter(name=>!dedicated.includes(name))
const count = Number(process.argv[3] ?? 3)
assert.ok(Number.isInteger(count) && count > 0 && count <= files.length, 'Invalid shard count')
const shards = Array.from({ length: count }, () => ({ seconds: 0, files: [] }))
for (const name of [...files].sort((a,b) => (weights[b]??10)-(weights[a]??10) || a.localeCompare(b))) {
  const shard=shards.reduce((best,next)=>next.seconds<best.seconds?next:best)
  shard.files.push(name)
  shard.seconds+=weights[name]??10
}
for(const shard of shards) shard.files.sort()
// The default root-level test inventory remains authoritative.
assert.deepEqual([...shards.flatMap(shard => shard.files),...dedicated].sort(), inventory)
assert.equal(new Set([...shards.flatMap(shard => shard.files),...dedicated]).size, inventory.length)
if (process.argv[2] === '--list') {
  console.log(JSON.stringify({totalFiles:inventory.length,dedicated,shards},null,2))
} else {
  const index = Number(process.argv[2])
  assert.ok(Number.isInteger(index) && index >= 0 && index < count, 'Invalid shard index')
  const shard=shards[index]
  console.log(`Regression shard ${index+1}/${count}: ${shard.files.length} files, estimated ${shard.seconds}s`)
  console.log(shard.files.join('\n'))
  const result=spawnSync(process.execPath,['--test','--test-reporter=tap','--test-concurrency=1',...shard.files.map(name=>fileURLToPath(new URL(name,root)))],{stdio:'inherit'})
  if(result.error) throw result.error
  process.exitCode=result.status??1
}
