/** Read a bounded response without trusting Content-Length or copying bytes
 * beyond the cap. The consumer supplies its own protocol-specific error. */
export async function readBoundedBody(response: Response, signal: AbortSignal, maximumBytes: number,
  tooLarge: () => Error): Promise<Blob> {
  signal.throwIfAborted()
  const type = response.headers.get('Content-Type') ?? ''
  const length = response.headers.get('Content-Length')
  if (length !== null && Number(length) > maximumBytes) {
    void response.body?.cancel().catch(() => undefined)
    throw tooLarge()
  }
  const reader = response.body?.getReader()
  if (!reader) return new Blob([], { type })
  // Abort must interrupt a pending read even for streams whose transport does
  // not automatically propagate fetch cancellation. Do not await underlying
  // cancellation, which can itself stall.
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  signal.addEventListener('abort', cancel, { once: true })
  const chunks: BlobPart[] = []
  let total = 0
  try {
    while (true) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maximumBytes) throw tooLarge()
      chunks.push(new Uint8Array(value))
    }
    signal.throwIfAborted()
    return new Blob(chunks, { type })
  } catch (error) {
    cancel()
    throw error
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

/** Error headers are authoritative even if the body stalls. Preserve the
 * request deadline's known HTTP status, but never publish after an explicit
 * owner or caller abort. */
export async function readBoundedErrorBody(response: Response, request: AbortSignal, owner: AbortSignal,
  caller: AbortSignal | undefined, maximumBytes: number, tooLarge: () => Error, timeoutMs = 2_000): Promise<string | undefined> {
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(), timeoutMs)
  const signal = AbortSignal.any([request, deadline.signal])
  let body: string | undefined
  try {
    const blob = await readBoundedBody(response, signal, maximumBytes, tooLarge)
    body = await blob.text()
  } catch {
    // Missing, oversized, malformed or stalled bodies fall back to status.
  } finally {
    clearTimeout(timer)
  }
  owner.throwIfAborted()
  caller?.throwIfAborted()
  return body
}
