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
    void reader.cancel().catch(() => undefined)
    throw error
  } finally { reader.releaseLock() }
}
