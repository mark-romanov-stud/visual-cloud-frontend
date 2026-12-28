import type { RunEventSource, Service, Transport, TransportUploadOptions } from './transport'
import { fileServerClock } from './server-clock'

/** Native HTTP adapter; the facade owns wire decoding and application errors. */
export function createHttpTransport(url: (service: Service, path: string) => string,
  networkError: (message: string) => Error): Transport {
  function httpUpload(service: Service, path: string, formData: FormData,
    { signal, onProgress }: TransportUploadOptions): Promise<Response> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason)
        return
      }
      const request = new XMLHttpRequest()
      const abort = () => request.abort()
      const ticket = fileServerClock.begin()
      request.open('POST', url(service, path))
      request.addEventListener('readystatechange', () => {
        if (request.readyState === XMLHttpRequest.HEADERS_RECEIVED && !signal.aborted && (service === 'uploads' || service === 'runs')) {
          fileServerClock.observe(ticket, request.getResponseHeader('X-Server-Time-Ms'))
        }
      })
      request.withCredentials = true
      request.timeout = 120_000
      signal.addEventListener('abort', abort, { once: true })
      request.addEventListener('loadend', () => signal.removeEventListener('abort', abort), { once: true })
      request.upload.addEventListener('progress', event => onProgress?.(
        event.loaded, event.lengthComputable ? event.total : null,
      ))
      request.addEventListener('load', () => {
        try {
          const status = request.status
          // Response prohibits a body for HTTP statuses that cannot carry one.
          const body = [204, 205, 304].includes(status) ? null : request.responseText
          const headers = new Headers()
          for (const line of request.getAllResponseHeaders().trim().split(/\r?\n/)) {
            const separator = line.indexOf(':')
            if (separator > 0) headers.append(line.slice(0, separator).trim(), line.slice(separator + 1).trim())
          }
          resolve(new Response(body, { status, headers }))
        } catch (error) {
          reject(error)
        }
      })
      request.addEventListener('error', () => reject(
        networkError('Could not connect to the upload service.'),
      ))
      request.addEventListener('timeout', () => reject(
        networkError('The upload response timed out.'),
      ))
      request.addEventListener('abort', () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError')))
      request.send(formData)
    })
  }

  function httpEventSource(path: string): RunEventSource {
    const source = new EventSource(url('runs', path), { withCredentials: true })
    return {
      get readyState() { return source.readyState },
      close: () => source.close(),
      get onopen() { return source.onopen },
      set onopen(listener) { source.onopen = listener },
      get onerror() { return source.onerror },
      set onerror(listener) { source.onerror = listener },
      addEventListener(type, listener) {
        source.addEventListener(type, event => listener(event as MessageEvent<string>))
      },
    }
  }

  return {
    request: async (service, path, init) => {
      const ticket = fileServerClock.begin()
      const response = await fetch(url(service, path), { ...init, credentials: 'include' })
      if (!init?.signal?.aborted && (service === 'uploads' || service === 'runs')) {
        fileServerClock.observe(ticket, response.headers.get('X-Server-Time-Ms'))
      }
      return response
    },
    upload: httpUpload,
    eventSource: httpEventSource,
  }
}
