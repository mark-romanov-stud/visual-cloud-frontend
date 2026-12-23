import type { RunEventSource, Transport, TransportUploadOptions } from '../api/transport'
import { createMockEngine, type MockRequest, type MockResponse } from '../../mock/engine.mjs'
import fixtures from '../../fixtures/ui-scenarios.json'
import expectedOutput from '../../fixtures/expected-output.csv?raw'

const databaseName = 'visual-cloud-demo-v1'
const workspaceKey = 'visual-cloud-demo-workspace-v1'
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const lifetime = 60 * 60 * 1000

type StoredWorkspace = { key: string; updatedAt: number; cookie: string; state: unknown }

function workspaceId(): string {
  const id = crypto.randomUUID()
  try {
    const existing = sessionStorage.getItem(workspaceKey)
    if (existing) return existing
    sessionStorage.setItem(workspaceKey, id)
  } catch { /* private browsing can disallow session storage */ }
  return id
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('workspaces', { keyPath: 'key' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Demo storage is blocked.'))
  })
}

function readWorkspace(db: IDBDatabase, key: string): Promise<StoredWorkspace | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('workspaces', 'readwrite')
    const store = transaction.objectStore('workspaces')
    let record: StoredWorkspace | undefined
    // Expired tabs are cleared when the demo opens. All live browser contexts use separate keys.
    const cursor = store.openCursor()
    cursor.onsuccess = () => {
      const entry = cursor.result
      if (!entry) return
      const value = entry.value as StoredWorkspace
      if (value.updatedAt + lifetime <= Date.now()) entry.delete()
      else if (value.key === key) record = value
      entry.continue()
    }
    transaction.oncomplete = () => resolve(record)
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}

function writeWorkspace(db: IDBDatabase, value: StoredWorkspace): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('workspaces', 'readwrite')
    transaction.objectStore('workspaces').put(value)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}

class BrowserResponse implements MockResponse {
  destroyed = false
  headersSent = false
  status = 200
  headers = new Headers()
  private closeListeners: Array<() => void> = []
  private chunks: Uint8Array[] = []
  private resolveResult!: (response: Response) => void
  readonly result = new Promise<Response>(resolve => { this.resolveResult = resolve })

  constructor(
    private receiveCookie: (cookie: string) => void,
    private stream?: { start(status: number): void; chunk(chunk: string): void; end(): void },
  ) {}

  writeHead(status: number, headers: Record<string, string>) {
    if (this.destroyed) return
    this.status = status
    this.headers = new Headers(headers)
    this.headersSent = true
    const cookie = this.headers.get('set-cookie')
    if (cookie) this.receiveCookie(cookie.split(';', 1)[0])
    this.stream?.start(status)
  }
  write(chunk: string | Uint8Array) {
    if (this.destroyed) return
    if (this.stream) this.stream.chunk(typeof chunk === 'string' ? chunk : decoder.decode(chunk))
    else this.chunks.push(typeof chunk === 'string' ? encoder.encode(chunk) : chunk)
  }
  end(chunk?: string | Uint8Array) {
    if (this.destroyed) return
    if (chunk !== undefined) this.write(chunk)
    if (this.stream) this.stream.end()
    else {
      let body: Uint8Array<ArrayBuffer> | null = null
      if (this.status !== 204) {
        body = new Uint8Array(this.chunks.reduce((sum, part) => sum + part.byteLength, 0))
        let offset = 0
        for (const part of this.chunks) { body.set(part, offset); offset += part.byteLength }
      }
      this.resolveResult(new Response(body, { status: this.status, headers: this.headers }))
    }
    this.close()
  }
  on(_event: 'close', listener: () => void) {
    // The consumer may close while receiving the initial snapshot.
    if (this.destroyed) listener()
    else this.closeListeners.push(listener)
  }
  once(event: 'close', listener: () => void) { this.on(event, listener) }
  close() {
    if (this.destroyed) return
    this.destroyed = true
    for (const listener of this.closeListeners.splice(0)) listener()
    this.chunks = []
  }
}

async function mockRequest(path: string, init: RequestInit | undefined, cookie: string): Promise<MockRequest> {
  const request = new Request(location.origin + '/api/v1' + path, init)
  const headers = Object.fromEntries(request.headers.entries())
  headers.origin = location.origin
  if (cookie && cookie !== 'vcp_mock=') headers.cookie = cookie
  const bytes = request.body ? new Uint8Array(await request.arrayBuffer()) : new Uint8Array(0)
  return {
    method: request.method, url: new URL(request.url).pathname + new URL(request.url).search, headers,
    async *[Symbol.asyncIterator]() { if (bytes.length) yield bytes },
    resume() { /* already consumed locally */ },
  }
}

function abortIfNeeded(signal?: AbortSignal | null) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError')
}

export function createBrowserTransport(): Transport {
  const key = workspaceId()
  let cookie = ''
  let db: IDBDatabase | undefined
  let warned = false
  let pendingWrite = Promise.resolve()
  let engineReady: Promise<ReturnType<typeof createMockEngine>> | undefined
  const storageWarning = () => {
    if (!warned) console.warn('Demo browser storage is unavailable; this workspace lasts until reload.')
    warned = true
  }
  function persist(state: unknown) {
    if (!db) return
    const value = { key, updatedAt: Date.now(), cookie, state }
    const database = db
    pendingWrite = pendingWrite.then(() => writeWorkspace(database, value)).catch(storageWarning)
    return pendingWrite
  }
  function engine() {
    engineReady ??= (async () => {
      let restoredState: unknown
      try {
        db = await openDatabase()
        const record = await readWorkspace(db, key)
        if (record) { restoredState = record.state; cookie = record.cookie }
      } catch { storageWarning() }
      try {
        return createMockEngine({ fixtures, fixtureOutputBytes: encoder.encode(expectedOutput), publicDemo: true,
          publicOrigin: location.origin, restoredState, onChange: persist })
      } catch {
        // A stale or corrupted saved workspace can be safely replaced in demo mode.
        cookie = ''
        return createMockEngine({ fixtures, fixtureOutputBytes: encoder.encode(expectedOutput), publicDemo: true,
          publicOrigin: location.origin, onChange: persist })
      }
    })()
    return engineReady
  }
  const receiveCookie = (value: string) => { cookie = value }

  async function request(_service: string, path: string, init?: RequestInit): Promise<Response> {
    abortIfNeeded(init?.signal)
    const route = await engine()
    abortIfNeeded(init?.signal)
    const incoming = await mockRequest(path, init, cookie)
    abortIfNeeded(init?.signal)
    const response = new BrowserResponse(receiveCookie)
    await route(incoming, response, () => { response.writeHead(404, {}); response.end() })
    abortIfNeeded(init?.signal)
    return response.result
  }

  async function upload(service: string, path: string, formData: FormData, options: TransportUploadOptions) {
    abortIfNeeded(options.signal)
    const total = [...formData.values()].reduce((sum, part) => sum + (typeof part === 'string' ? encoder.encode(part).length : part.size), 0)
    options.onProgress?.(0, total)
    const response = await request(service, path, { method: 'POST', body: formData, signal: options.signal })
    abortIfNeeded(options.signal)
    options.onProgress?.(total, total)
    return response
  }

  function eventSource(path: string): RunEventSource {
    const target = new EventTarget()
    let state = 0
    let response: BrowserResponse | undefined
    let buffer = ''
    const source: RunEventSource = {
      get readyState() { return state },
      onopen: null,
      onerror: null,
      addEventListener(type, listener) { target.addEventListener(type, listener as EventListener) },
      close() { state = 2; response?.close() },
    }
    function error() {
      if (state === 2) return
      state = 2
      source.onerror?.(new Event('error'))
      response?.close()
    }
    function dispatch(chunk: string) {
      if (state !== 1) return
      buffer += chunk
      let delimiter: number
      while ((delimiter = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, delimiter)
        buffer = buffer.slice(delimiter + 2)
        const lines = frame.split('\n')
        const event = lines.find(line => line.startsWith('event: '))?.slice(7)
        if (event !== 'run_snapshot' && event !== 'resync') continue
        const data = lines.filter(line => line.startsWith('data: ')).map(line => line.slice(6)).join('\n')
        const lastEventId = lines.find(line => line.startsWith('id: '))?.slice(4) ?? ''
        target.dispatchEvent(new MessageEvent(event, { data, lastEventId }))
      }
    }
    void (async () => {
      try {
        const route = await engine()
        const incoming = await mockRequest(path, undefined, cookie)
        if (state === 2) return
        response = new BrowserResponse(receiveCookie, {
          start(status) {
            if (status !== 200) { error(); return }
            state = 1
            source.onopen?.(new Event('open'))
          },
          chunk: dispatch, end: error,
        })
        await route(incoming, response, error)
      } catch { error() }
    })()
    return source
  }
  return { request, upload, eventSource }
}
