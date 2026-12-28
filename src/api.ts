import type { RunEventSource, Service, Transport } from './api/transport'
import { createHttpTransport } from './api/http-transport'
import { fileServerClock } from './api/server-clock'
import { readBoundedBody, readBoundedErrorBody } from './api/bounded-body'
export type { Service } from './api/transport'
type Decoder<T> = (value: unknown) => T
type ResponseDecoder<T> = (value: unknown, status: number) => T

export function record(value: unknown, label = 'response'): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid ' + label)
  }
  return Object.fromEntries(Object.entries(value))
}

export function text(value: unknown, label = 'response value'): string {
  if (typeof value !== 'string') throw new Error('Invalid ' + label)
  return value
}

export function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid capability')
  return value
}

export function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error('Invalid size')
  }
  return value
}

export function items<T>(value: unknown, decode: Decoder<T>): T[] {
  if (!Array.isArray(value)) throw new Error('Invalid list')
  return value.map((entry: unknown) => decode(entry))
}

interface FieldError {
  path: string
  code: string
  message: string
  node_client_id?: string
  edge?: { source_client_id: string; target_client_id: string }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fieldErrors: FieldError[] = [],
    public correlationId?: string,
    public currentVersionId?: string,
    public retryable = false,
    public retryAfter?: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

// Legacy synthetic routes are intentionally distinct from the local connected-contract mock.
export const isMock = import.meta.env.MODE === 'mock'
export const isLocalMock = isMock || import.meta.env.MODE === 'mock-parity'
const origins: Record<Service, string> = {
  auth: import.meta.env.VITE_AUTH_ORIGIN ?? 'http://127.0.0.1:3000',
  workflows: import.meta.env.VITE_WORKFLOWS_ORIGIN ?? 'http://127.0.0.1:3002',
  uploads: import.meta.env.VITE_UPLOADS_ORIGIN ?? 'http://127.0.0.1:3003',
  runs: import.meta.env.VITE_RUNS_ORIGIN ?? 'http://127.0.0.1:3004',
}

let session = new AbortController()

function url(service: Service, path: string) {
  return (isLocalMock ? '' : origins[service].replace(/\/$/, '')) + '/api/v1' + path
}

type RequestOptions = RequestInit & { timeoutMs?: number }
const defaultTimeoutMs = 30_000
const uploadTimeoutMs = 120_000

function networkFailure(message = 'Could not connect to the service.') {
  return new ApiError(0, 'NETWORK_ERROR', message, [], undefined, undefined, true)
}

/** Keep one deadline active until the response body has been consumed. A timeout
 * does not establish whether a mutation succeeded; callers reconcile by key. */
async function bounded<T>(caller: AbortSignal | null | undefined, timeoutMs: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const owner = session.signal
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs)
  const signal = AbortSignal.any([owner, deadline.signal, ...(caller ? [caller] : [])])
  try {
    signal.throwIfAborted()
    return await run(signal)
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (owner.aborted) throw owner.reason
    if (caller?.aborted) {
      if (caller.reason instanceof DOMException && caller.reason.name === 'TimeoutError') {
        throw networkFailure('The service response timed out. Please try again.')
      }
      throw caller.reason
    }
    if (deadline.signal.aborted) throw networkFailure('The service response timed out. Please try again.')
    throw networkFailure()
  } finally {
    clearTimeout(timer)
  }
}

function decodeFieldError(value: unknown): FieldError {
  const field = record(value)
  const edge = field.edge == null ? undefined : record(field.edge)
  return {
    path: text(field.path),
    code: text(field.code),
    message: text(field.message),
    ...(typeof field.node_client_id === 'string' ? { node_client_id: field.node_client_id } : {}),
    ...(edge ? { edge: {
      source_client_id: text(edge.source_client_id), target_client_id: text(edge.target_client_id),
    } } : {}),
  }
}

function apiError(status: number, body: unknown, retryAfter?: string): ApiError {
  let error: ApiError
  try {
    const data = record(record(body).error)
    const code = text(data.code)
    error = new ApiError(
      status,
      code,
      status >= 500 ? 'The service is temporarily unavailable.' : text(data.message),
      data.field_errors == null ? [] : items(data.field_errors, decodeFieldError),
      typeof data.correlation_id === 'string' ? data.correlation_id : undefined,
      typeof data.current_version_id === 'string' ? data.current_version_id : undefined,
      data.retryable === true,
      retryAfter,
    )
  } catch {
    error = status === 401
      ? new ApiError(status, 'AUTH_REQUIRED', 'Sign in to continue.')
      : new ApiError(status, 'UNEXPECTED_RESPONSE', 'The service returned an unexpected response.')
  }
  error.retryAfter = retryAfter
  if (error.code === 'AUTH_REQUIRED' && status === 401) {
    window.dispatchEvent(new Event('visual-cloud:auth-required'))
  }
  return error
}

function decodeResponse<T>(decode: ResponseDecoder<T>, value: unknown, status: number): T {
  try {
    return decode(value, status)
  } catch {
    throw new ApiError(502, 'UNEXPECTED_RESPONSE', 'The service returned an unexpected response.')
  }
}

function parseErrorResponse(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

const httpTransport = createHttpTransport(url, message =>
  new ApiError(0, 'NETWORK_ERROR', message, [], undefined, undefined, true),
)

function getTransport(): Promise<Transport> {
  return Promise.resolve(httpTransport)
}

function unexpectedResponse(): ApiError {
  return new ApiError(502, 'UNEXPECTED_RESPONSE', 'The service returned an unexpected response.')
}

async function checkResponse(response: Response, signal: AbortSignal) {
  if (!response.ok) {
    const body = parseErrorResponse(await response.text())
    signal.throwIfAborted()
    throw apiError(response.status, body, response.headers.get('Retry-After') ?? undefined)
  }
}

async function readJson<T>(response: Response, signal: AbortSignal, decode: ResponseDecoder<T>) {
  await checkResponse(response, signal)
  signal.throwIfAborted()
  // The mock cancel endpoint also has a documented 204 response.
  if (response.status === 204) return decodeResponse(decode, undefined, response.status)
  const raw = await response.text()
  signal.throwIfAborted()
  let body: unknown
  try { body = JSON.parse(raw) } catch { throw unexpectedResponse() }
  return decodeResponse(decode, body, response.status)
}

export const api = {
  url,
  reset() {
    session.abort()
    session = new AbortController()
    fileServerClock.invalidate()
  },
  json(payload: unknown): RequestInit {
    return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
  },
  async request<T>(service: Service, path: string, decode: ResponseDecoder<T>, options: RequestOptions = {}) {
    const { signal: caller, timeoutMs = defaultTimeoutMs, ...init } = options
    return bounded(caller, timeoutMs, async signal => {
      const transport = await getTransport()
      signal.throwIfAborted()
      const response = await transport.request(service, path, { ...init, signal })
      return readJson(response, signal, decode)
    })
  },
  async requestNoContent(service: Service, path: string, options: RequestOptions = {}) {
    const { signal: caller, timeoutMs = defaultTimeoutMs, ...init } = options
    return bounded(caller, timeoutMs, async signal => {
      const transport = await getTransport()
      signal.throwIfAborted()
      const response = await transport.request(service, path, { ...init, signal })
      await checkResponse(response, signal)
      signal.throwIfAborted()
      if (response.status !== 204) throw unexpectedResponse()
    })
  },
  async upload<T>(service: Service, path: string, decode: Decoder<T>, formData: FormData,
    options?: { signal?: AbortSignal; timeoutMs?: number; onProgress?: (loaded: number, total: number | null) => void }) {
    return bounded(options?.signal, options?.timeoutMs ?? uploadTimeoutMs, async signal => {
      const transport = await getTransport()
      signal.throwIfAborted()
      const response = await transport.upload(service, path, formData, { signal, onProgress: options?.onProgress })
      return readJson(response, signal, decode)
    })
  },
  eventSource(path: string): RunEventSource {
    return httpTransport.eventSource(path)
  },
  async download(path: string, caller?: AbortSignal, maximumBytes?: number) {
    const owner = session.signal
    return bounded(caller, uploadTimeoutMs, async signal => {
      const transport = await getTransport()
      signal.throwIfAborted()
      const response = await transport.request('uploads', path, { signal })
      if (maximumBytes !== undefined) {
        const tooLarge = () => new ApiError(502, 'DOWNLOAD_SIZE_LIMIT', 'The file exceeds the preview limit.')
        if (!response.ok) {
          // Keep the real HTTP status, including 401/404/410, even when an
          // erroneous response has a missing, malformed, or oversized body.
          const raw = await readBoundedErrorBody(response, signal, owner, caller, 65_536, tooLarge)
          owner.throwIfAborted()
          caller?.throwIfAborted()
          const body = raw === undefined ? undefined : parseErrorResponse(raw)
          throw apiError(response.status, body, response.headers.get('Retry-After') ?? undefined)
        }
        return readBoundedBody(response, signal, maximumBytes, tooLarge)
      }
      await checkResponse(response, signal)
      const bytes = await response.blob()
      signal.throwIfAborted()
      return bytes
    })
  },
}
