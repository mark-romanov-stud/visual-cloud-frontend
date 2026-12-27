import { useEffect, useRef, useState } from 'react'
import type { Edge } from '@xyflow/react'
import { ApiError } from '../../api'
import { readJournal, claimJournal, retireJournal } from '../../shared/recovery/journal'
import { lookupSave, saveWorkflow, type SaveResponse } from '../api'
import { graphPayload, validateDraft, type Block, type Diagnostic } from '../graph'
import { errorText, isUnknownOutcome } from './diagnostics'
import { decodeSaveIntent, type SaveContent, type SaveIntent } from './save-intent'
import type { SavedVersionSummary } from './types'

interface SaveOptions {
  ownerId: string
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

export function useWorkflowSave({ ownerId, workflowId, latest, name, nodes, edges, loading, showErrors, clearSaveFeedback, saveApiFailure, setMessage, onSaved }: SaveOptions) {
  const [saving, setSaving] = useState(false)
  const request = useRef<AbortController | null>(null)
  const scope = workflowId ?? 'new'
  const read = () => readJournal(ownerId, 'workflow-save', scope, decodeSaveIntent)
  const [needsRecovery, setNeedsRecovery] = useState(() => read().kind !== 'empty')

  useEffect(() => () => request.current?.abort(), [])

  async function sendSave() {
    if (request.current || loading) return
    clearSaveFeedback()
    const receipt = read()
    if (receipt.kind === 'unavailable') {
      setMessage('The previous save record cannot be read. Saving is paused to avoid creating a duplicate. Restore browser storage and try again.')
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
      onSaved(response, JSON.stringify(content) !== JSON.stringify(attempt.content))
    }
    async function lookup(): Promise<SaveResponse | null> {
      try {
        return await lookupSave(attempt.key, operationSignal())
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }
    }

    try {
      // Serialize the durable claim across tabs before the network can accept it.
      // A stale tab may not replace another tab's newer pending key.
      const claimed = await claimJournal(ownerId, 'workflow-save', scope, attempt)
      if (lifetime.signal.aborted) return
      if (!claimed) {
        setNeedsRecovery(read().kind !== 'empty')
        setMessage('The save record cannot be claimed. Saving is paused to avoid creating a duplicate. Check browser storage or another pending save, then try again.')
        return
      }
      setNeedsRecovery(true)
      if (receipt.kind === 'pending') {
        const recovered = await lookup()
        if (lifetime.signal.aborted) return
        if (recovered) { await finishSave(recovered); return }
        // 404 alone is not evidence the original POST failed. Replay the exact key and content.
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
            if (definitive && await retire() && !lifetime.signal.aborted) setNeedsRecovery(false)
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
      if (error instanceof ApiError && !isUnknownOutcome(error)) {
        saveApiFailure(error)
        showErrors(error.fieldErrors, errorText(error, 'The workflow could not be confirmed. Your edits are here.'))
      } else {
        setMessage('The save could not be confirmed. Your edits are here. Save again to check its status.')
      }
    } finally {
      if (request.current === lifetime) request.current = null
      if (!lifetime.signal.aborted) setSaving(false)
    }
  }
  return { saving, needsRecovery, sendSave }
}
