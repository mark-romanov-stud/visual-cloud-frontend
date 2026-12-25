import { record, text } from '../api'
import type { SessionResponse } from '../contracts/http'
import { decodeInputCapabilities, type InputCapabilities } from '../contracts/capabilities'

export type Session = Pick<SessionResponse, 'user'> & { capabilities: InputCapabilities }

export type SessionState = { status: 'loading' | 'guest'; notice?: string }
  | { status: 'unavailable'; message: string }
  | { status: 'authenticated'; session: Session }

export function decodeSession(value: unknown): Session {
  const body = record(value)
  const user = record(body.user)
  const capabilities = decodeInputCapabilities(record(body.capabilities))
  return { user: { id: text(user.id), email: text(user.email), username: text(user.username) }, capabilities }
}
