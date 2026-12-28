import { record, text } from '../api'
import type { SessionResponse } from '../contracts/http'
import { decodeInputCapabilities, type InputCapabilities } from '../contracts/capabilities'

import { decodeProfileFields, decodeSessionFeatures, type SessionFeatures } from '../contracts/session-features'

export type SessionCapabilities = InputCapabilities & SessionFeatures
export type Session = Pick<SessionResponse, 'user'> & { capabilities: SessionCapabilities }

export type SessionState = { status: 'loading' | 'guest'; notice?: string }
  | { status: 'unavailable'; message: string }
  | { status: 'authenticated'; session: Session }

export function decodeSession(value: unknown): Session {
  const body = record(value)
  const user = record(body.user)
  const advertised = record(body.capabilities)
  const capabilities = { ...decodeInputCapabilities(advertised), ...decodeSessionFeatures(advertised) }
  return { user: { id: text(user.id), email: text(user.email), username: text(user.username), ...decodeProfileFields(user) }, capabilities }
}
