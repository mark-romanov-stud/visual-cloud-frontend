import assert from 'node:assert/strict'
import { test } from 'node:test'
import { passwordValidation, retryAfterSeconds, isValidEmail } from '../../src/auth/mail-validation.ts'
import { extractMailToken, isPublicMailPath } from '../../src/auth/mail-link.ts'

const token = 'a'.repeat(43)
test('mail links: scrub the fragment immediately and reject duplicate or malformed tokens', () => {
  for (const pathname of ['/verify-email', '/reset-password']) {
    for (const [hash, expected] of [['#token=' + token, token], ['#token=' + token + '&token=' + token, null], ['#token=short', null], ['#other=abc', null]]) {
      const writes = []
      const browser = { location: { pathname, search: '?lang=en', hash }, history: { state: { x: 1 }, replaceState(...args) { writes.push(args) } }}
      assert.deepEqual(extractMailToken(browser), { path: pathname, token: expected })
      assert.deepEqual(writes, [[{ x: 1 }, '', pathname + '?lang=en']])
    }
  }
  assert.equal(extractMailToken({ location: { pathname: '/workflows', hash: '#token=' + token }}), null)
  for (const path of ['/verify-email', '/forgot-password', '/reset-password']) assert.equal(isPublicMailPath(path), true)
  assert.equal(isPublicMailPath('/verify-email/other'), false)
})

test('password contract counts code points, preserves spaces and enforces UTF-16 maximum', () => {
  assert.ok(passwordValidation('😀'.repeat(14)))
  assert.equal(passwordValidation('😀'.repeat(15)), undefined)
  assert.equal(passwordValidation(' '.repeat(15)), undefined)
  assert.equal(passwordValidation('😀'.repeat(512)), undefined)
  assert.ok(passwordValidation('😀'.repeat(513)))
  assert.equal(passwordValidation('a'.repeat(1024)), undefined)
  assert.ok(passwordValidation('a'.repeat(1025)))
})

test('Retry-After accepts valid seconds and HTTP dates; addresses are validated', () => {
  assert.equal(retryAfterSeconds('42'), 42)
  assert.equal(retryAfterSeconds('0'), 0)
  assert.equal(retryAfterSeconds('nonsense'), null)
  assert.equal(retryAfterSeconds(undefined), null)
  assert.equal(retryAfterSeconds(new Date(Date.now() - 1000).toUTCString()), null)
  const future = retryAfterSeconds(new Date(Date.now() + 30_000).toUTCString())
  assert.ok(future >= 29 && future <= 30)
  assert.equal(isValidEmail('name@example.invalid'), true)
  assert.equal(isValidEmail('not an email'), false)
})
