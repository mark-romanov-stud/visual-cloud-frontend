export const RETENTION_MS = 720 * 60 * 60 * 1000

/** Only newly published modern mock records receive dates. Never rewrite a
 * fixture's historical null deadline or extend an already assigned deadline. */
export function retainNewFile(record) {
  if (record.dto.expires_at === null) {
    const created = Date.parse(record.dto.created_at)
    if (!Number.isFinite(created)) throw new Error('Invalid local upload creation time.')
    record.dto.expires_at = new Date(created + RETENTION_MS).toISOString()
  }
  return record
}

export function isExpired(dto, now = Date.now()) {
  return dto.state === 'EXPIRED' || typeof dto.expires_at === 'string' && Date.parse(dto.expires_at) <= now
}

/** Read-time projection only. Run snapshots remain immutable and historical
 * revisions/decisions/measurements are never rewritten. */
export function projectRetainedFiles(value, now = Date.now()) {
  if (Array.isArray(value)) return value.map(entry => projectRetainedFiles(entry, now))
  if (typeof value !== 'object' || value === null) return value
  if (typeof value.id === 'string' && typeof value.media_kind === 'string' && value.availability && isExpired(value, now)) {
    return {...value,state:'EXPIRED',availability:{...value.availability,can_download:false,reason:'UPLOAD_EXPIRED'}}
  }
  return Object.fromEntries(Object.entries(value).map(([key,entry])=>[key,projectRetainedFiles(entry,now)]))
}
