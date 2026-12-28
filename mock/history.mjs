const statuses = new Set(['ACCEPTED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED'])
const queryKeys = new Set(['status', 'from', 'to', 'cursor'])

function timestamp(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null
  // Date.parse normalizes some impossible calendar dates and 24:00 to the next day.
  const calendar = new Date(value.slice(0, 10) + 'T00:00:00Z')
  if (!Number.isFinite(calendar.valueOf()) || calendar.toISOString().slice(0, 10) !== value.slice(0, 10) ||
      Number(value.slice(11, 13)) > 23) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** Local draft §9 transport only. The live backend has not published this route,
 * its filter semantics, page size or cursor encoding. No capability is advertised.
 * Keep fixture paging here so the production history components need no mock paths. */
export function createHistoryMock({ items, fixtureOwner, fixtureWorkflowId, hasWorkflow, json, problem, unavailable }) {
  return function history(request, response, requestUrl, owner) {
    const match = requestUrl.pathname.match(/^\/api\/v1\/workflows\/([^/]+)\/runs$/)
    if (request.method !== 'GET' || !match) return false
    const workflowId = match[1]
    if (!hasWorkflow(workflowId, owner)) { unavailable(response); return true }
    const invalid = () => { problem(response, 400, 'INVALID_REQUEST', 'Invalid run history query.'); return true }
    const query = requestUrl.searchParams
    for (const [key, value] of query) {
      if (!queryKeys.has(key) || query.getAll(key).length !== 1 || !value) return invalid()
    }
    const status = query.get('status') ?? ''
    const from = query.get('from') ?? '', to = query.get('to') ?? ''
    const fromTime = from ? timestamp(from) : null, toTime = to ? timestamp(to) : null
    if (status && !statuses.has(status) || from && fromTime === null || to && toTime === null ||
        fromTime !== null && toTime !== null && fromTime > toTime) return invalid()
    const fixture = owner === fixtureOwner && workflowId === fixtureWorkflowId ? items : []
    const filtered = fixture.filter(item => (!status || item.status === status) &&
      (fromTime === null || Date.parse(item.accepted_at) >= fromTime) &&
      (toTime === null || Date.parse(item.accepted_at) <= toTime))
    const scope = ['draft-history', owner, workflowId, status, from, to]
    const cursor = query.get('cursor')
    let start = 0
    if (cursor) {
      let decoded
      try {
        if (cursor.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(cursor)) return invalid()
        const bytes = Buffer.from(cursor, 'base64url')
        if (bytes.toString('base64url') !== cursor) return invalid()
        decoded = JSON.parse(bytes.toString('utf8'))
      } catch { return invalid() }
      if (!Array.isArray(decoded) || decoded.length !== 2 || JSON.stringify(decoded[0]) !== JSON.stringify(scope)) return invalid()
      const index = filtered.findIndex(item => item.run_id === decoded[1])
      if (index < 0) return invalid()
      start = index + 1
    }
    // One row per page deliberately exercises opaque cursor navigation with the two supplied rows.
    const page = filtered.slice(start, start + 1)
    const next_cursor = start + page.length < filtered.length
      ? Buffer.from(JSON.stringify([scope, page.at(-1).run_id])).toString('base64url') : null
    json(response, 200, { items: page, next_cursor })
    return true
  }
}
