// Offline-only report correction: preserve raw session/benchmark files untouched.
// Usage: node tests/staging/nfr03/recompute.mjs test-results/be09/nfr03/<timestamp>
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluateSession, normalizeTerminalStatus } from './evaluate.mjs'

const outputRoot = await realpath(fileURLToPath(new URL('../../../test-results/be09/nfr03/', import.meta.url)))
assert.ok(process.argv[2], 'Specify an existing ignored benchmark evidence directory.')
const out = await realpath(process.argv[2])
const rel = relative(outputRoot, out)
assert.ok(rel && !rel.startsWith('../') && rel !== '..' && !isAbsolute(rel), 'Select an ignored benchmark evidence directory.')
const read = async file => JSON.parse(await readFile(join(out, file), 'utf8'))
const originalBytes = await readFile(join(out, 'report.json'))
const original = JSON.parse(originalBytes)
const chain = await read('chain.json')
const accepted = await read('accepted-runs.json')
assert.equal(accepted.length, 5)
assert.equal(new Set(accepted.map(s => s.runId)).size, 5)
const sessions = []
for (let number = 1; number <= 5; number++) {
  const raw = await read(`session-${number}.json`)
  const terminalUiText = raw.terminalUiText ?? raw.terminalStatus
  const terminalStatus = normalizeTerminalStatus(terminalUiText)
  assert.equal(raw.submit.requestCount, 1, 'Expected one submit per measured session.')
  assert.equal(accepted.find(s => s.session === number)?.runId, raw.submit.runId)
  const evaluation = evaluateSession({ runId: raw.submit.runId, expectedNodes: chain.expectedNodes, control: raw.control,
    rendered: raw.rendered, clockSamples: raw.clockSamples, terminalStatus, expectedVersionId: chain.versionId })
  assert.equal(evaluation.passed, raw.evaluation.passed, 'Normalization must not change latency counts.')
  assert.deepEqual(evaluation.rows, raw.evaluation.rows, 'Normalization must not change any transition evidence.')
  sessions.push({ number, raw, terminalUiText, terminalStatus, evaluation })
}
const rows = sessions.flatMap(s => s.evaluation.rows.map(row => ({ session: s.number, ...row })))
assert.deepEqual(rows, original.transitions, 'Raw transition evidence must remain identical.')
const passed = sessions.reduce((sum, s) => sum + s.evaluation.passed, 0)
const successfulSessions = sessions.filter(s => s.evaluation.successful && s.raw.outputVerified).length
const measuredPasses = rows.filter(r => r.verdict === 'PASS').map(r => r.latencyUpperMs)
const verdict = successfulSessions === 5 && passed >= 95 ? 'PASS' : 'NOT_MET'
const report = { ...original, successfulSessions, passedTransitions: passed, verdict, latencyUpperMaximumMs: Math.max(...measuredPasses),
  terminalNormalization: { method: 'Remove known aria-hidden RunStatus glyph from UI innerText; independently verify exact terminal SSE event and run result, recompute using identical raw snapshots and timestamps.',
    originalReportSha256: createHash('sha256').update(originalBytes).digest('hex'), originalVerdict: original.verdict,
    originalSuccessfulSessions: original.successfulSessions, recomputedAt: new Date().toISOString(), awsRequests: 0,
    rowsUnchanged: true },
  sessions: sessions.map(s => ({ ...original.sessions.find(x => x.number === s.number), terminalUiText: s.terminalUiText,
    terminalStatus: s.terminalStatus, successful: s.evaluation.successful, controlTerminalStatus: s.raw.control.at(-1)?.status })) }
await writeFile(join(out, 'report-normalized.json'), JSON.stringify(report, null, 2) + '\n')
console.log(`Offline normalized NFR03 ${verdict}: ${passed}/100, ${successfulSessions}/5 successful sessions. Original files untouched, transition rows identical; no AWS requests.`)
assert.equal(verdict, 'PASS')
