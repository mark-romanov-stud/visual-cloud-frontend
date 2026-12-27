import { api } from '../api'
import { decodeSession, type Session } from '../auth/session'
import type { ProfileChanges } from './model'

export type ProfileUpdateResult = { kind: 'saved' | 'reconciled'; session: Session }
export type ProfileUpdater = (ownerId: string, changes: ProfileChanges, signal: AbortSignal) => Promise<ProfileUpdateResult>

export function saveProfile(changes: ProfileChanges, signal: AbortSignal) {
  return api.request('auth', '/auth/profile', decodeSession, { ...api.json(changes), signal })
}
export function readProfileSession(signal: AbortSignal) {
  return api.request('auth', '/auth/session', decodeSession, { signal })
}
