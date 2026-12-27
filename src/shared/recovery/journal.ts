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

export type RecoveryOperation = 'workflow-save' | 'run-start' | 'workflow-copy'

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

type JournalChange = (current: string | null) => { accepted: boolean; value: string | null };

const databaseName = 'vcp-mutation-recovery';
const storeName = 'receipts';

function openLedger(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Recovery ledger is blocked'));
  });
}

/**
 * Web Locks serialize callers, but localStorage snapshots can be stale across
 * renderer processes even after a lock handoff. The IndexedDB transaction is
 * the authoritative compare-and-set; localStorage is only a synchronous UI
 * mirror. Null tombstones distinguish retired slots from unmigrated ones.
 */
async function updateLedger(key: string, change: JournalChange): Promise<boolean> {
  const legacy = localStorage.getItem(key);
  // Never interpret an unreadable/corrupt legacy receipt as empty.
  if (legacy !== null) JSON.parse(legacy);
  const db = await openLedger();
  try {
    const decision = await new Promise<ReturnType<JournalChange>>((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readwrite', { durability: 'strict' });
      const store = transaction.objectStore(storeName);
      const request = store.get(key);
      let result: ReturnType<JournalChange> | undefined;
      transaction.oncomplete = () => result ? resolve(result) : reject(new Error('Missing ledger decision'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Ledger transaction aborted'));
      transaction.onerror = () => reject(transaction.error);
      request.onsuccess = () => {
        try {
          const stored: unknown = request.result;
          if (stored !== undefined && stored !== null && typeof stored !== 'string') {
            throw new Error('Invalid recovery ledger');
          }
          const current = stored === undefined ? legacy : stored;
          if (current !== null) JSON.parse(current);
          result = change(current);
          store.put(result.value, key);
        } catch {
          transaction.abort();
        }
      };
    });
    // The durable receipt is committed before the UI mirror or a network POST.
    // If updating the mirror fails, fail closed; the ledger still owns the slot.
    if (decision.value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, decision.value);
    return decision.accepted;
  } finally {
    db.close();
  }
}

/** Serialize both the durable ledger update and the local UI mirror, never API requests. */
async function withJournalLock(
  ownerId: string, operation: RecoveryOperation, scope: string, change: JournalChange,
): Promise<boolean> {
  try {
    if (!navigator.locks || !globalThis.indexedDB) return false;
    const key = storageKey(ownerId, operation, scope);
    return await navigator.locks.request(key, { mode: 'exclusive' }, () => updateLedger(key, change));
  } catch {
    return false;
  }
}

export function claimJournal<T>(
  ownerId: string, operation: RecoveryOperation, scope: string, value: T,
): Promise<boolean> {
  const serialized = JSON.stringify(value);
  return withJournalLock(ownerId, operation, scope, current =>
    current !== null && current !== serialized
      ? { accepted: false, value: current }
      : { accepted: true, value: serialized });
}

export function retireJournal<T>(
  ownerId: string, operation: RecoveryOperation, scope: string,
  decode: (value: unknown) => T | null, matches: (value: T) => boolean,
): Promise<boolean> {
  return withJournalLock(ownerId, operation, scope, current => {
    if (current === null) return { accepted: true, value: null };
    const receipt = decode(JSON.parse(current) as unknown);
    return receipt !== null && matches(receipt)
      ? { accepted: true, value: null }
      : { accepted: false, value: current };
  });
}
