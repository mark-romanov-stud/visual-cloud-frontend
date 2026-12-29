/** A confirmed session end invalidates pagination in the current browser
 * entry, including while its protected route is hidden by the sign-in form.
 * Preserve unrelated state (including the navigation index) and filters. */
export function clearCurrentHistoryPaging() {
  const url = new URL(location.href)
  const isHistory = /^\/workflows\/[a-zA-Z0-9-]+\/history$/.test(url.pathname)
  const state = history.state
  const next = state && typeof state === 'object' && !Array.isArray(state) ? { ...state } : {}
  const hasPaging = Object.hasOwn(next, 'historyPaging')
  const hasCursor = isHistory && url.searchParams.has('cursor')
  if (!hasPaging && !hasCursor) return
  delete next.historyPaging
  if (hasCursor) url.searchParams.delete('cursor')
  history.replaceState(next, '', url)
}
