export interface MockRequest extends AsyncIterable<Uint8Array> {
  url: string
  method: string
  headers: Record<string, string>
  resume(): void
}
export interface MockResponse {
  readonly destroyed: boolean
  readonly headersSent: boolean
  writeHead(status: number, headers: Record<string, string>): void
  write(chunk: string | Uint8Array): void
  end(chunk?: string | Uint8Array): void
  on(event: 'close', listener: () => void): void
  once(event: 'close', listener: () => void): void
}
export function createMockEngine(options: {
  fixtures: unknown
  fixtureOutputBytes: Uint8Array
  publicDemo?: boolean
  publicOrigin?: string
  restoredState?: unknown
  onChange?: (state: unknown) => void | Promise<void>
}): (request: MockRequest, response: MockResponse, next: () => void) => void | Promise<void>
