import { ApiError } from '../api'
import { claimJournal, readJournal, retireJournal } from '../shared/recovery/journal'
import { copyWorkflow, lookupSave } from './api'
import { decodeCopyIntent } from './copy-intent'
import { executeCopyIntent } from './copy-execution'

export function readCopyReceipt(ownerId: string, workflowId: string) {
  return readJournal(ownerId, 'workflow-copy', workflowId, decodeCopyIntent)
}

export function executeCopy({ ownerId, ...options }: {
  ownerId: string; workflowId: string; versionId: string; name: string; expectedKey: string | null
  signal: AbortSignal; onReceipt: (key: string | null) => void
}) {
  const { workflowId } = options
  return executeCopyIntent({ ...options, dependencies: {
    read: () => readCopyReceipt(ownerId, workflowId),
    claim: attempt => claimJournal(ownerId, 'workflow-copy', workflowId, attempt),
    retire: attempt => retireJournal(ownerId, 'workflow-copy', workflowId, decodeCopyIntent,
      value => value.request_key === attempt.request_key && value.name === attempt.name && value.source_version_id === attempt.source_version_id),
    lookup: async (key, signal) => {
      try { return await lookupSave(key, signal) }
      catch (failure) {
        if (failure instanceof ApiError && failure.status === 404) return null
        throw failure
      }
    },
    post: copyWorkflow,
    classify: failure => {
      if (!(failure instanceof ApiError) || failure.status === 0 || failure.status >= 500) return 'uncertain'
      return [400, 404, 413].includes(failure.status) ? 'definitive' : 'retain'
    },
    createKey: () => crypto.randomUUID(),
  } })
}
