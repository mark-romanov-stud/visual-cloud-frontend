import type { CopyWorkflowRequest } from '../contracts/workflows'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function validManagementName(name: string) {
  const size = Array.from(name.trim()).length
  return size >= 1 && size <= 120
}

export function decodeCopyIntent(value: unknown): CopyWorkflowRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const body = value as Partial<CopyWorkflowRequest>
  if (typeof body.name !== 'string' || body.name !== body.name.trim() || !validManagementName(body.name) ||
      typeof body.source_version_id !== 'string' || !uuid.test(body.source_version_id) ||
      typeof body.request_key !== 'string' || !uuid.test(body.request_key)) return null
  return { name: body.name, source_version_id: body.source_version_id, request_key: body.request_key }
}
