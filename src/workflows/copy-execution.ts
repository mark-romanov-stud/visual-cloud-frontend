import type { CopyWorkflowRequest, WorkflowResponse, WorkflowVersionResponse } from '../contracts/workflows'
import type { JournalRead } from '../shared/recovery/journal'
import { decodeCopyIntent, validManagementName } from './copy-intent.ts'

interface CopyResult {
  workflow: WorkflowResponse
  version: WorkflowVersionResponse
}

export interface CopyDependencies<T extends CopyResult> {
  read: () => JournalRead<CopyWorkflowRequest>
  claim: (attempt: CopyWorkflowRequest) => Promise<boolean>
  retire: (attempt: CopyWorkflowRequest) => Promise<boolean>
  lookup: (key: string, signal: AbortSignal) => Promise<T | null>
  post: (attempt: CopyWorkflowRequest, signal: AbortSignal) => Promise<T>
  classify: (error: unknown) => 'uncertain' | 'definitive' | 'retain'
  createKey: () => string
}

/** One copy intent per source workflow/owner. Version and name are immutable
 * once the receipt exists, including after reload, timeout or a version change. */
export async function executeCopyIntent<T extends CopyResult>({ workflowId, versionId, name, expectedKey, signal, onReceipt, dependencies }: {
  workflowId: string; versionId: string; name: string; expectedKey: string | null
  signal: AbortSignal; onReceipt: (key: string | null) => void; dependencies: CopyDependencies<T>
}) {
  const { read, claim, retire, lookup, post, classify, createKey } = dependencies
  const receipt = read()
  if (receipt.kind === 'unavailable') throw new Error('Copy recovery storage is unavailable. Restore browser storage before copying.')
  if ((receipt.kind === 'pending' && receipt.value.request_key !== expectedKey) ||
      (receipt.kind === 'empty' && expectedKey !== null)) {
    throw new Error('The pending copy changed in another tab. Close and reopen this dialog to review its status.')
  }
  if (receipt.kind === 'empty' && !validManagementName(name)) throw new Error('Enter a workflow name of 1–120 characters.')
  const attempt = receipt.kind === 'pending' ? receipt.value : decodeCopyIntent({
    name: name.trim(), source_version_id: versionId, request_key: createKey(),
  })
  if (!attempt) throw new Error('Copy requires a valid saved version.')
  const stillPending = () => {
    const current = read()
    return current.kind === 'pending' && current.value.request_key === attempt.request_key
      && current.value.name === attempt.name && current.value.source_version_id === attempt.source_version_id
  }
  const confirm = async (result: T) => {
    signal.throwIfAborted()
    if (result.workflow.id === workflowId || result.workflow.name !== attempt.name || result.workflow.archived_at !== null ||
        result.workflow.is_pinned === true || result.version.version !== 1 || result.version.workflow_id !== result.workflow.id) {
      throw new Error('The previous copy could not be confirmed. Retry its original request.')
    }
    if (!await retire(attempt)) throw new Error('The copy is confirmed, but its recovery record could not be cleared. Restore browser storage before continuing.')
    signal.throwIfAborted()
    onReceipt(null)
    return result
  }

  if (receipt.kind === 'empty') {
    signal.throwIfAborted()
    if (!await claim(attempt)) {
      throw new Error('The copy could not be reserved safely. Reopen this dialog to review any pending copy.')
    }
    signal.throwIfAborted()
    onReceipt(attempt.request_key)
  } else {
    const recovered = await lookup(attempt.request_key, signal)
    signal.throwIfAborted()
    if (recovered) return confirm(recovered)
  }
  // Another tab may have confirmed/retired the copy while the lookup ran.
  if (!stillPending()) throw new Error('The pending copy changed. Reopen this dialog before continuing.')
  signal.throwIfAborted()
  let result: T
  try {
    result = await post(attempt, signal)
  } catch (failure) {
    signal.throwIfAborted()
    const disposition = classify(failure)
    if (disposition !== 'uncertain') {
      // Only a definitive rejection on the first attempt can retire the new
      // receipt. Never replace a request-key conflict or an ambiguous retry.
      if (receipt.kind === 'empty' && disposition === 'definitive') {
        if (await retire(attempt) && !signal.aborted) onReceipt(null)
      }
      throw failure
    }
    const recovered = await lookup(attempt.request_key, signal)
    signal.throwIfAborted()
    if (recovered) return confirm(recovered)
    throw new Error('The copy could not be confirmed. Retry to check or resend the same request.', { cause: failure })
  }
  return confirm(result)
}
