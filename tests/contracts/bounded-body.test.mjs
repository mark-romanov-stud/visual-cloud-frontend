import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readBoundedBody } from '../../src/api/bounded-body.ts'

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
