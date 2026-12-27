import type { InputKind } from '../contracts/capabilities'

export interface WorkflowDraftSeed {
  name: string
  kind: InputKind
}

export function readDraftSeed(value: unknown, ownerId: string): WorkflowDraftSeed | undefined {
  if (!value || typeof value !== 'object') return undefined
  const candidate = value as Partial<WorkflowDraftSeed> & { ownerId?: string }
  if (candidate.ownerId !== ownerId || typeof candidate.name !== 'string' || !candidate.name.trim() ||
    !['CSV', 'IMAGE'].includes(candidate.kind ?? '')) return undefined
  return { name: candidate.name.trim().slice(0, 64), kind: candidate.kind! }
}
