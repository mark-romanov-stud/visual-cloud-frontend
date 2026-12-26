import assert from 'node:assert/strict'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { isAbsolute, relative, sep, join } from 'node:path'

export const repo = fileURLToPath(new URL('../../../', import.meta.url))
export const evidenceDir = join(repo, 'test-results', 'be09', 'adaptive')
export const profiles = [
  { id: 'desktop', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, run: process.env.VCP_BE09_IMAGE_RUN_A },
  { id: 'tablet', viewport: { width: 834, height: 1112 }, hasTouch: true, isMobile: true, run: process.env.VCP_BE09_IMAGE_RUN_B },
  { id: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, run: process.env.VCP_BE09_IMAGE_RUN_A },
]

export function localOrigin() {
  const url = new URL(process.env.VCP_BE09_ORIGIN ?? 'http://127.0.0.1:5173')
  assert.ok(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Use the authorized loopback staging frontend.')
  assert.equal(url.href, url.origin + '/', 'Specify an origin without credentials, path, query or fragment.')
  return url.origin
}

export async function ownerCredentials() {
  const path = process.env.VCP_SMOKE_ACCOUNTS_FILE
  assert.ok(path && isAbsolute(path), 'Specify an absolute VCP_SMOKE_ACCOUNTS_FILE outside the worktree.')
  const resolved = await realpath(path)
  const rel = relative(repo, resolved)
  assert.ok(rel.startsWith('..' + sep) || isAbsolute(rel), 'Keep account credentials outside the repository.')
  const { accounts } = JSON.parse(await readFile(resolved, 'utf8'))
  assert.ok(Array.isArray(accounts) && accounts.length === 2, 'Provide owner then viewer test accounts.')
  assert.ok(accounts.every(a => typeof a.email === 'string' && typeof a.password === 'string' && a.password.length > 0) && accounts[0].email !== accounts[1].email, 'Provide distinct owner and viewer test accounts.')
  return accounts[0]
}

export function sanitize(error, account) {
  let message = error instanceof Error ? error.message : String(error)
  if (account) {
    for (const value of [account.email, account.password]) {
      if (value) message = message.split(value).join('[redacted]')
    }
  }
  return message.split('\n')[0]
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/ig, '[email]')
    .replace(/(https?:\/\/[^\s?]+)\?[^\s]*/g, '$1?[redacted]')
    .replace(/\/Users\/[^\s]+/g, '[local path]')
    .slice(0, 400)
}

export async function installReadOnlyGuard(context, origin, violations) {
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (!['http:', 'https:'].includes(url.protocol)) return route.continue()
    const method = request.method()
    const login = method === 'POST' && url.pathname === '/api/v1/auth/login'
    const readOnly = ['GET', 'HEAD', 'OPTIONS'].includes(method)
    if (url.origin !== origin || (!readOnly && !login)) {
      violations.push({ method, target: url.origin === origin ? url.pathname : url.origin })
      return route.abort('blockedbyclient')
    }
    await route.continue()
  })
}

export async function screenshot(page, profileId, step) {
  await mkdir(evidenceDir, { recursive: true })
  const file = `${profileId}-${step}.png`
  await page.screenshot({
    path: join(evidenceDir, file), fullPage: true,
    mask: [page.locator('.account'), page.locator('input[type=email], input[type=password]')],
    animations: 'disabled',
  })
  return file
}

export async function writeReport(report) {
  await mkdir(evidenceDir, { recursive: true })
  await writeFile(join(evidenceDir, 'result.json'), JSON.stringify(report, null, 2) + '\n')
}
