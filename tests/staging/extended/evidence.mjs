import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { realpath, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { isAbsolute, relative, join } from 'node:path'
import { execFileSync } from 'node:child_process'

const worktree = fileURLToPath(new URL('../../../', import.meta.url))
export const sha = bytes => createHash('sha256').update(bytes).digest('hex')
export const evidenceDir = join(worktree, 'test-results/be09/extended')

export async function credentials() {
  const path = process.env.VCP_SMOKE_ACCOUNTS_FILE
  assert.ok(path && isAbsolute(path), 'Specify VCP_SMOKE_ACCOUNTS_FILE outside the worktree.')
  const resolved = await realpath(path)
  assert.ok(relative(await realpath(worktree), resolved).startsWith('../'), 'Keep credentials outside the worktree.')
  const { accounts } = JSON.parse(await readFile(resolved, 'utf8'))
  assert.ok(Array.isArray(accounts) && accounts.length === 2 && accounts.every(a => typeof a.email === 'string' && typeof a.password === 'string' && a.password.length > 0) && accounts[0].email !== accounts[1].email, 'Provide distinct owner and viewer test accounts.')
  return accounts
}

function atomicWrite(path, value) {
  const tmp = `${path}.tmp`
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
  renameSync(tmp, path)
}

export function createEvidence(accounts, directory = evidenceDir) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const statePath = join(directory, 'state.json')
  const reportPath = join(directory, 'report.json')
  let journal = {}
  try { journal = JSON.parse(readFileSync(statePath, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
  const gitHead = path => execFileSync('git', ['-C', path, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  const report = {
    startedAt: new Date().toISOString(), frontend: gitHead(worktree), frontendDirty: !!execFileSync('git', ['-C', worktree, 'status', '--porcelain'], { encoding: 'utf8' }).trim(),
    backend: gitHead(join(worktree, '../visual-cloud-backend')), executors: gitHead(join(worktree, '../visual-cloud-executors')),
    origin: 'http://127.0.0.1:5173', viewport: { width: 1440, height: 900 }, browser: 'Chromium', checks: [],
    note: 'Local repo revisions describe the tested client and local source; deployed API revisions are established by the staging handoff, not this git query.',
  }
  const redact = value => {
    let text = String(value)
    for (const account of accounts) for (const secret of [account.password, account.email]) text = text.replaceAll(secret, '[redacted]')
    return text.slice(0, 750)
  }
  function record(label, status, detail = {}) {
    const { status: httpStatus, ...rest } = detail
    report.checks.push(JSON.parse(JSON.stringify({ ...rest, ...(httpStatus !== undefined ? { httpStatus } : {}), label, status }, (_key, value) => typeof value === 'string' ? redact(value) : value)))
    atomicWrite(reportPath, report)
    console.log(`${status.toUpperCase()} ${label}`)
  }
  return {
    report, journal, redact, record,
    update(key, value) { journal[key] = { ...journal[key], ...value }; atomicWrite(statePath, journal) },
    async screenshot(page, label) { await page.screenshot({ path: join(directory, `${label}.png`), fullPage: true, mask: [page.locator('.account'), page.locator('input[type=email], input[type=password]')], maskColor: '#222222' }) },
    finish() { report.finishedAt = new Date().toISOString(); atomicWrite(reportPath, report) },
  }
}
