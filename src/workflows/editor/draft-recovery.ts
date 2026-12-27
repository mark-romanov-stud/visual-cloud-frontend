import type { DraftState } from './draft-model'

interface RecoveredDraft {
  draft: DraftState
  savedName?: string
  notice?: string
  pendingKey?: string | null
}

// Memory only: never expose an old owner's unsaved material to a new session.
const drafts = new Map<string, Map<string, RecoveredDraft>>()
const scope = (workflowId?: string) => workflowId ?? 'new'

export function readEditorDraft(ownerId: string, workflowId?: string): RecoveredDraft | undefined {
  return drafts.get(ownerId)?.get(scope(workflowId))
}

export function rememberEditorDraft(ownerId: string, workflowId: string | undefined, value: RecoveredDraft) {
  let owner = drafts.get(ownerId)
  if (!owner) { owner = new Map(); drafts.set(ownerId, owner) }
  owner.set(scope(workflowId), value)
}

export function clearEditorDraft(ownerId: string, workflowId?: string) {
  drafts.get(ownerId)?.delete(scope(workflowId))
}

export function clearEditorDraftsExcept(ownerId: string | null) {
  for (const owner of drafts.keys()) if (owner !== ownerId) drafts.delete(owner)
}
