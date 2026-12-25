import { useEffect, useRef, useState } from 'react'
import type { Edge } from '@xyflow/react'
import { ApiError } from '../../api'
import { lookupSave, saveWorkflow, type SaveResponse } from '../api'
import { graphPayload, validateDraft, type Block, type Diagnostic } from '../graph'
import { errorText, isUnknownOutcome } from './diagnostics'
import type { SavedVersionSummary } from './types'

interface PendingSave {
  fingerprint: string
  key: string
  uncertain: boolean
}

interface SaveOptions {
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
  onSaved: (response: SaveResponse) => void
}

export function useWorkflowSave({ workflowId, latest, name, nodes, edges, loading, showErrors, clearSaveFeedback, saveApiFailure, setMessage, onSaved }: SaveOptions) {
  const [saving, setSaving] = useState(false)
  const pending = useRef<PendingSave | null>(null)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  function finishSave(response: SaveResponse) {
    pending.current = null
    onSaved(response)
  }

  async function sendSave() {
    if (request.current || loading) return
    const problems = validateDraft(name, nodes, edges)
    if (problems.length) {
      showErrors(problems, 'Fix the marked fields and connections to save.')
      return
    }
    clearSaveFeedback()

    const graph = graphPayload(nodes, edges)
    const content = workflowId
      ? { base_version_id: latest?.id ?? null, graph }
      : { name: name.trim(), graph }
    const fingerprint = JSON.stringify(content)
    const old = pending.current
    const attempt = old?.fingerprint === fingerprint
      ? old
      : { fingerprint, key: crypto.randomUUID(), uncertain: false }
    const path = workflowId ? `/workflows/${encodeURIComponent(workflowId)}/versions` : '/workflows'
    pending.current = attempt

    const lifetime = new AbortController()
    request.current = lifetime
    setSaving(true)
    const operationSignal = () => AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)])
    const originalPost = () => saveWorkflow(path, { ...content, request_key: attempt.key }, operationSignal())

    async function lookup(): Promise<SaveResponse | null> {
      try {
        return await lookupSave(attempt.key, operationSignal())
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }
    }

    try {
      if (attempt.uncertain) {
        const recovered = await lookup()
        if (recovered && !lifetime.signal.aborted) {
          finishSave(recovered)
          return
        }
      }

      try {
        const response = await originalPost()
        if (!lifetime.signal.aborted) finishSave(response)
      } catch (error) {
        if (lifetime.signal.aborted || !isUnknownOutcome(error)) throw error
        attempt.uncertain = true
        const recovered = await lookup()
        if (lifetime.signal.aborted) return
        if (recovered) finishSave(recovered)
        else setMessage('The save could not be confirmed. Your edits are here. Save again to check and safely retry.')
      }
    } catch (error) {
      if (lifetime.signal.aborted) return
      if (error instanceof ApiError) {
        saveApiFailure(error)
        showErrors(error.fieldErrors, errorText(error, 'The workflow could not be saved.'))
      } else {
        setMessage(attempt.uncertain
          ? 'The save could not be confirmed. Your edits are here. Save again to check its status.'
          : 'The workflow could not be saved. Your edits are here.')
      }
    } finally {
      if (request.current === lifetime) request.current = null
      if (!lifetime.signal.aborted) setSaving(false)
    }
  }

  return { saving, sendSave }
}
