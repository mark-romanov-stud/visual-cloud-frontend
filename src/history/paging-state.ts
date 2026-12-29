const generationKey = 'vcp:history-session-generation'
let generation: string | undefined

function nextGeneration() {
  generation = crypto.randomUUID()
  try { sessionStorage.setItem(generationKey, generation) } catch { /* Memory still protects this document. */ }
  return generation
}

/** A per-tab lifecycle marker, not a credential. Reload keeps the marker;
 * confirmed logout, expiry or a new login replaces it so older browser
 * history entries cannot restore state even for the same owner. */
export function historySessionGeneration() {
  if (generation) return generation
  try { generation = sessionStorage.getItem(generationKey) || undefined } catch { /* Fail closed after a reload without storage. */ }
  return generation ?? nextGeneration()
}

export function resetHistorySession() {
  nextGeneration()
  clearCurrentHistoryPaging()
}

/** A confirmed session end invalidates pagination in the current browser
 * entry, including while its protected route is hidden by the sign-in form.
 * Preserve unrelated state (including the navigation index) and filters. */
function clearCurrentHistoryPaging() {
  const url = new URL(location.href)
  const isHistory = /^\/workflows\/[a-zA-Z0-9-]+\/history$/.test(url.pathname)
  const state = history.state
  const next = state && typeof state === 'object' && !Array.isArray(state) ? { ...state } : {}
  const hasPaging = Object.hasOwn(next, 'historyPaging')
  const hasReturn = Object.hasOwn(next, 'workflowHistory')
  const hasCursor = isHistory && url.searchParams.has('cursor')
  if (!hasPaging && !hasReturn && !hasCursor) return
  delete next.historyPaging
  delete next.workflowHistory
  if (hasCursor) url.searchParams.delete('cursor')
  history.replaceState(next, '', url)
}
