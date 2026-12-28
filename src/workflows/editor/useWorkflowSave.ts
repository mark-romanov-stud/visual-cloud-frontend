import { useEffect, useRef, useState } from 'react'
import type { Edge } from '@xyflow/react'
import { ApiError } from '../../api'
import { readJournal, claimJournal, retireJournal, type JournalRead } from '../../shared/recovery/journal'
import { lookupSave, saveWorkflow, type SaveResponse } from '../api'
import { graphPayload, validateDraft, type Block, type Diagnostic } from '../graph'
import { errorText, isUnknownOutcome } from './diagnostics'
import { decodeSaveIntent, type SaveContent, type SaveIntent } from './save-intent'
import type { SavedVersionSummary } from './types'
import { retryAfterMessage, useRetryAfter } from '../../shared/recovery/retry-after'
import { retryAfterSeconds } from '../../auth/mail-validation'

interface SaveOptions {
  ownerId: string
  initialReceipt: JournalRead<SaveIntent>
  recoveredDraft: boolean
  recoveredKey?: string | null
  onReceipt: (key: string | null) => void
  workflowId?: string
  latest: SavedVersionSummary | null
  name: string
  nodes: Block[]
  edges: Edge[]
  loading: boolean
  showErrors: (errors: Diagnostic[], summary: string) => void
  clearSaveFeedback: () => void
  saveApiFailure: (error: ApiError) => void
  setMessage: (message: string) => void
  onSaved: (response: SaveResponse, changed: boolean) => void
}

export function useWorkflowSave({ ownerId, initialReceipt, recoveredDraft, recoveredKey, onReceipt, workflowId, latest, name, nodes, edges, loading, showErrors, clearSaveFeedback, saveApiFailure, setMessage, onSaved }: SaveOptions) {
  const [saving, setSaving] = useState(false)
  const [checkingSave, setCheckingSave] = useState(false)
  const retry = useRetryAfter(retryAfterSeconds)
  const request = useRef<AbortController | null>(null)
  const scope = workflowId ?? 'new'
  const read = () => readJournal(ownerId, 'workflow-save', scope, decodeSaveIntent)
  const [receiptKey, setReceiptKey] = useState<string | null>(() => recoveredDraft ? recoveredKey ?? null
    : initialReceipt.kind === 'pending' ? initialReceipt.value.key : null)
  const expectedKey = useRef(receiptKey)
  const [needsRecovery, setNeedsRecovery] = useState(() => initialReceipt.kind !== 'empty' || Boolean(recoveredKey))
  function recordKey(key: string | null) {
    expectedKey.current = key
    setReceiptKey(key)
    onReceipt(key)
  }
  function staleReceipt() {
    setNeedsRecovery(true)
    setMessage('This save was reconciled or replaced in another tab, or belongs to a different set of edits. Your edits are unchanged. Return to Workflows to review the saved graph, or reload this editor to reconcile the pending save explicitly.')
  }

  useEffect(() => () => request.current?.abort(), [])

  async function sendSave() {
    if (request.current || loading || retry.isBlocked()) return
    clearSaveFeedback()
    const receipt = read()
    if (receipt.kind === 'unavailable') {
      setMessage('The previous save record cannot be read. Saving is paused to avoid creating a duplicate. Restore browser storage and try again.')
      return
    }
    if ((receipt.kind === 'pending' && receipt.value.key !== expectedKey.current) ||
        (receipt.kind === 'empty' && (expectedKey.current !== null || needsRecovery))) {
      staleReceipt()
      return
    }
    const graph = graphPayload(nodes, edges)
    const content: SaveContent | null = workflowId
      ? latest ? { base_version_id: latest.id, graph } : null
      : { name: name.trim(), graph }
    let attempt: SaveIntent
    if (receipt.kind === 'pending') {
      attempt = receipt.value
      if (attempt.workflowId !== (workflowId ?? null)) {
        setMessage('The previous save record belongs to a different workflow. Saving is paused to avoid a duplicate.')
        return
      }
    } else {
      const problems = validateDraft(name, nodes, edges)
      if (problems.length || !content) {
        showErrors(problems, 'Fix the marked fields and connections to save.')
        return
      }
      attempt = { key: crypto.randomUUID(), workflowId: workflowId ?? null, content }
    }

    const lifetime = new AbortController()
    request.current = lifetime
    setSaving(true)
    const operationSignal = () => AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)])
    const path = attempt.workflowId ? `/workflows/${encodeURIComponent(attempt.workflowId)}/versions` : '/workflows'
    const originalPost = () => saveWorkflow(path, { ...attempt.content, request_key: attempt.key }, operationSignal())
    const retire = () => retireJournal(ownerId, 'workflow-save', scope, decodeSaveIntent, old => old.key === attempt.key)
    async function finishSave(response: SaveResponse) {
      if (lifetime.signal.aborted) return
      const retired = await retire()
      if (lifetime.signal.aborted) return
      if (!retired) {
        setMessage('The earlier save was confirmed, but its recovery record cannot be cleared. Restore browser storage and try again before sending another save.')
        return
      }
      setNeedsRecovery(false)
      recordKey(null)
      onSaved(response, JSON.stringify(content) !== JSON.stringify(attempt.content))
    }
    async function lookup(): Promise<SaveResponse | null> {
      setCheckingSave(true)
      try {
        return await lookupSave(attempt.key, operationSignal())
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      } finally {
        if (!lifetime.signal.aborted) setCheckingSave(false)
      }
    }

    try {
      if (receipt.kind === 'empty') {
        // A new intent must be claimed across tabs before the network mutation.
        const claimed = await claimJournal(ownerId, 'workflow-save', scope, attempt)
        if (lifetime.signal.aborted) return
        if (!claimed) {
          setNeedsRecovery(read().kind !== 'empty')
          setMessage('The save record cannot be claimed. Saving is paused to avoid creating a duplicate. Check browser storage or another pending save, then try again.')
          return
        }
        recordKey(attempt.key)
        setNeedsRecovery(true)
      } else {
        // Never recreate a retired key or automatically attach an unrelated draft to another tab's save.
        const stillPending = () => {
          const current = read()
          return current.kind === 'pending' && current.value.key === attempt.key
        }
        if (!stillPending()) { staleReceipt(); return }
        const recovered = await lookup()
        if (lifetime.signal.aborted) return
        if (recovered) { await finishSave(recovered); return }
        // A stale 404 does not prove the POST failed; only replay the exact key if still pending.
        if (!stillPending()) { staleReceipt(); return }
      }
      try {
        await finishSave(await originalPost())
      } catch (error) {
        if (lifetime.signal.aborted) return
        if (!isUnknownOutcome(error)) {
          // The backend checks recorded saves under its request-key transaction lock
          // before version/graph validation. Those named domain errors prove no
          // earlier commit for this key. Generic pre-lock rejection does not.
          if (error instanceof ApiError && error.code !== 'REQUEST_KEY_CONFLICT') {
            const definitive = (error.status === 409 && error.code === 'VERSION_CONFLICT') ||
              (error.status === 422 && ['GRAPH_INVALID', 'PARAMETERS_INVALID'].includes(error.code)) ||
              (receipt.kind === 'empty' && [400, 409, 422].includes(error.status))
            if (definitive && await retire() && !lifetime.signal.aborted) { setNeedsRecovery(false); recordKey(null) }
          }
          throw error
        }
        const recovered = await lookup()
        if (lifetime.signal.aborted) return
        if (recovered) await finishSave(recovered)
        else setMessage('The save could not be confirmed. Your edits are here. Save again to check and safely retry.')
      }
    } catch (error) {
      if (lifetime.signal.aborted) return
      const retryAt = retry.pause(error)
      if (error instanceof ApiError && !isUnknownOutcome(error)) {
        saveApiFailure(error)
        showErrors(error.fieldErrors, errorText(error, 'The workflow could not be confirmed. Your edits are here.') + retryAfterMessage(retryAt))
      } else {
        setMessage('The save could not be confirmed. Your edits are here. Save again to check its status.')
      }
    } finally {
      if (request.current === lifetime) request.current = null
      if (!lifetime.signal.aborted) setSaving(false)
    }
  }
  return { saving, checkingSave, saveRetryBlocked: retry.blocked, needsRecovery, receiptKey, sendSave }
}
