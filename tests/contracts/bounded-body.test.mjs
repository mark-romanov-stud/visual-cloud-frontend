import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readBoundedBody, readBoundedErrorBody } from '../../src/api/bounded-body.ts'

const signal = new AbortController().signal
const tooLarge = () => new Error('limit')

test('preview stream body checks advertised and actual length independently', async () => {
  let cancelled = 0
  const advertised = new Response(new ReadableStream({ cancel() { cancelled++ } }), { headers: { 'Content-Length': '10' } })
  await assert.rejects(readBoundedBody(advertised, signal, 5, tooLarge), /limit/)
  assert.equal(cancelled, 1)
  const actual = new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(4)); controller.enqueue(new Uint8Array(3)) },
    cancel() { cancelled++ },
  }), { headers: { 'Content-Length': '4' } })
  await assert.rejects(readBoundedBody(actual, signal, 5, tooLarge), /limit/)
  assert.equal(cancelled, 2)
  const exact = new Response('12345', { headers: { 'Content-Type': 'text/csv' } })
  const blob = await readBoundedBody(exact, signal, 5, tooLarge)
  assert.equal(blob.type, 'text/csv')
  assert.equal(await blob.text(), '12345')
})

test('bounded preview errors can fall back to status with a missing body', async () => {
  const response = new Response(null, { status: 410 })
  assert.equal(await (await readBoundedBody(response, signal, 65_536, tooLarge)).text(), '')
  assert.equal(response.status, 410)
})


test('stalled preview error body releases reader and falls back to known status', async () => {
  for (const status of [401, 403, 404, 410]) {
    let cancelled = 0
    const response = new Response(new ReadableStream({ cancel() { cancelled++; return new Promise(() => {}) } }), { status })
    assert.equal(await readBoundedErrorBody(response, signal, signal, undefined, 65_536, tooLarge, 5), undefined)
    assert.equal(response.status, status)
    assert.equal(cancelled, 1)
    assert.equal(response.body.locked, false)
  }
})

test('bounded error body preserves valid expiry data but never publishes after owner or caller abort', async () => {
  const error = JSON.stringify({ error: { code: 'UPLOAD_EXPIRED', message: 'File expired.' } })
  assert.equal(await readBoundedErrorBody(new Response(error, { status: 410 }), signal, signal, undefined, 65_536, tooLarge), error)
  for (const abortOwner of [true, false]) {
    const owner = new AbortController(), caller = new AbortController()
    const abort = abortOwner ? owner : caller
    const request = AbortSignal.any([owner.signal, caller.signal])
    const response = new Response(new ReadableStream(), { status: 410 })
    const pending = readBoundedErrorBody(response, request, owner.signal, caller.signal, 65_536, tooLarge)
    abort.abort(new DOMException('Explicit abort', 'AbortError'))
    await assert.rejects(pending, { name: 'AbortError', message: 'Explicit abort' })
    assert.equal(response.body.locked, false)
  }
})
