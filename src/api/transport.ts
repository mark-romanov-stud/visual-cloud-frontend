export type Service = 'auth' | 'workflows' | 'uploads' | 'runs'

export type TransportUploadOptions = {
  signal: AbortSignal
  onProgress?: (loaded: number, total: number | null) => void
}

export const EVENT_SOURCE_CLOSED = 2

export interface RunEventSource {
  readonly readyState: number
  close(): void
  onopen: ((event: Event) => void) | null
  onerror: ((event: Event) => void) | null
  addEventListener(type: 'run_snapshot' | 'resync', listener: (event: MessageEvent<string>) => void): void
}

/** Responses follow the same public wire contract in HTTP and the browser sandbox. */
export interface Transport {
  request(service: Service, path: string, init?: RequestInit): Promise<Response>
  upload(service: Service, path: string, formData: FormData, options: TransportUploadOptions): Promise<Response>
  eventSource(path: string): RunEventSource
}
