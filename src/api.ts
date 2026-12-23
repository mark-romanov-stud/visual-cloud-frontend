import type { RunEventSource, Service, Transport } from './api/transport'
import { createHttpTransport } from './api/http-transport'
export type { Service } from './api/transport'
type Decoder<T> = (value: unknown) => T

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
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export const isStaticDemo = import.meta.env.MODE === 'static-demo'
export const isDemo = import.meta.env.MODE === 'demo' || isStaticDemo
export const isMock = import.meta.env.MODE === 'mock' || isDemo
const origins: Record<Service, string> = {
  auth: import.meta.env.VITE_AUTH_ORIGIN ?? 'http://127.0.0.1:3000',
  workflows: import.meta.env.VITE_WORKFLOWS_ORIGIN ?? 'http://127.0.0.1:3002',
  uploads: import.meta.env.VITE_UPLOADS_ORIGIN ?? 'http://127.0.0.1:3003',
  runs: import.meta.env.VITE_RUNS_ORIGIN ?? 'http://127.0.0.1:3004',
}

let session = new AbortController()

function url(service: Service, path: string) {
  return (isMock ? '' : origins[service].replace(/\/$/, '')) + '/api/v1' + path
}

function activeSignal(signal?: AbortSignal | null) {
  return signal ? AbortSignal.any([session.signal, signal]) : session.signal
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

function apiError(status: number, body: unknown): ApiError {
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
    )
  } catch {
    error = status === 401
      ? new ApiError(status, 'AUTH_REQUIRED', 'Sign in to continue.')
      : new ApiError(status, 'UNEXPECTED_RESPONSE', 'The service returned an unexpected response.')
  }
  if (error.code === 'AUTH_REQUIRED' && status === 401) {
    window.dispatchEvent(new Event('visual-cloud:auth-required'))
  }
  return error
}

function decodeResponse<T>(decode: Decoder<T>, value: unknown): T {
  try {
    return decode(value)
  } catch {
    throw new ApiError(502, 'UNEXPECTED_RESPONSE', 'The service returned an unexpected response.')
  }
}

function parseResponse(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

const httpTransport = createHttpTransport(url, message =>
  new ApiError(0, 'NETWORK_ERROR', message, [], undefined, undefined, true),
)

let transportReady: Transport | null = isStaticDemo ? null : httpTransport
let pendingTransport: Promise<Transport> | null = null

function getTransport(): Promise<Transport> {
  if (transportReady) return Promise.resolve(transportReady)
  // Vite eliminates this import in the other modes. The browser engine is never a fallback for HTTP.
  if (!isStaticDemo) return Promise.resolve(httpTransport)
  pendingTransport ??= import('./demo/transport').then(module => module.createBrowserTransport()).then(
    transport => transportReady = transport,
    error => { pendingTransport = null; throw error },
  )
  return pendingTransport
}

async function fetchResponse(service: Service, path: string, init?: RequestInit) {
  const signal = activeSignal(init?.signal)
  try {
    const transport = await getTransport()
    if (signal.aborted) throw signal.reason
    return await transport.request(service, path, { ...init, signal })
  } catch (error) {
    if (signal.aborted) throw error
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not connect to the service.', [], undefined, undefined, true)
  }
}

export const api = {
  url,
  reset() {
    session.abort()
    session = new AbortController()
  },
  json(payload: unknown): RequestInit {
    return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
  },
  async request<T>(service: Service, path: string, decode: Decoder<T>, init?: RequestInit) {
    const response = await fetchResponse(service, path, init)
    if (response.status === 204) return decodeResponse(decode, undefined)
    const body = parseResponse(await response.text())
    if (!response.ok) throw apiError(response.status, body)
    return decodeResponse(decode, body)
  },
  async upload<T>(service: Service, path: string, decode: Decoder<T>, formData: FormData,
    options?: { signal?: AbortSignal; onProgress?: (loaded: number, total: number | null) => void }) {
    const signal = activeSignal(options?.signal)
    let response: Response
    try {
      if (signal.aborted) throw signal.reason
      const transport = await getTransport()
      if (signal.aborted) throw signal.reason
      response = await transport.upload(service, path, formData, { signal, onProgress: options?.onProgress })
    } catch (error) {
      if (signal.aborted || error instanceof ApiError) throw error
      throw new ApiError(0, 'NETWORK_ERROR', 'Could not connect to the upload service.', [], undefined, undefined, true)
    }
    const body = parseResponse(await response.text())
    if (!response.ok) throw apiError(response.status, body)
    return decodeResponse(decode, body)
  },
  eventSource(path: string): RunEventSource {
    // All run streams attach after an initial API read; by then the lazy static engine is loaded.
    if (!transportReady) throw new Error('The browser demo transport is not ready.')
    return transportReady.eventSource(path)
  },
  async download(path: string, signal?: AbortSignal) {
    const response = await fetchResponse('uploads', path, { signal })
    if (!response.ok) throw apiError(response.status, parseResponse(await response.text()))
    return response.blob()
  },
}
