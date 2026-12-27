/**
 * A durable, same-origin/browser mutation receipt. Scope every slot by owner
 * and resource; callers must decode the stored intent before using it.
 * Store only the original API intent (no credentials or file bytes).
 * An unreadable/unwritable receipt is not evidence that a mutation did not run.
 */
export type JournalRead<T> =
  | { kind: 'empty' }
  | { kind: 'pending'; value: T }
  | { kind: 'unavailable' }

export type RecoveryOperation = 'workflow-save' | 'run-start'

function storageKey(ownerId: string, operation: RecoveryOperation, scope: string) {
  return ['vcp', 'mutation-recovery', 'v1', ownerId, operation, scope]
    .map(encodeURIComponent).join(':')
}

export function readJournal<T>(
  ownerId: string, operation: RecoveryOperation, scope: string,
  decode: (value: unknown) => T | null,
): JournalRead<T> {
  try {
    const raw = localStorage.getItem(storageKey(ownerId, operation, scope))
    if (raw === null) return { kind: 'empty' }
    const value = decode(JSON.parse(raw) as unknown)
    return value === null ? { kind: 'unavailable' } : { kind: 'pending', value }
  } catch {
    return { kind: 'unavailable' }
  }
}

export function writeJournal<T>(
  ownerId: string, operation: RecoveryOperation, scope: string, value: T,
): boolean {
  try {
    const key = storageKey(ownerId, operation, scope)
    const serialized = JSON.stringify(value)
    const existing = localStorage.getItem(key)
    // An unresolved intent is immutable. A caller must reconcile it before
    // starting another mutation, including when another tab has left a receipt.
    if (existing !== null && existing !== serialized) return false
    localStorage.setItem(key, serialized)
    return true
  } catch {
    return false
  }
}

/** Only retire a receipt that still describes the same original intent. */
export function clearJournal<T>(
  ownerId: string, operation: RecoveryOperation, scope: string,
  decode: (value: unknown) => T | null, matches: (value: T) => boolean,
): boolean {
  const receipt = readJournal(ownerId, operation, scope, decode)
  if (receipt.kind === 'empty') return true
  if (receipt.kind !== 'pending' || !matches(receipt.value)) return false
  try {
    localStorage.removeItem(storageKey(ownerId, operation, scope))
    return true
  } catch {
    return false
  }
}

/**
 * Serialize receipt claims and retirements across tabs in the same browser
 * origin. The lock covers only synchronous storage operations, never the API
 * request. A browser without Web Locks cannot safely claim/retire a receipt.
 */
async function withJournalLock(
  ownerId: string, operation: RecoveryOperation, scope: string, change: () => boolean,
): Promise<boolean> {
  try {
    if (!navigator.locks) return false
    return await navigator.locks.request(storageKey(ownerId, operation, scope), { mode: 'exclusive' }, change)
  } catch {
    return false
  }
}

export function claimJournal<T>(
  ownerId: string, operation: RecoveryOperation, scope: string, value: T,
): Promise<boolean> {
  return withJournalLock(ownerId, operation, scope, () => writeJournal(ownerId, operation, scope, value))
}

export function retireJournal<T>(
  ownerId: string, operation: RecoveryOperation, scope: string,
  decode: (value: unknown) => T | null, matches: (value: T) => boolean,
): Promise<boolean> {
  return withJournalLock(ownerId, operation, scope, () => clearJournal(ownerId, operation, scope, decode, matches))
}
