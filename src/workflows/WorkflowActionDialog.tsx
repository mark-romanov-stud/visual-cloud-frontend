import { useRef, useState, type FormEvent } from 'react'
import { Button, DialogActions, DialogContent, DialogTitle, IconButton } from '@mui/material'
import { X } from 'lucide-react'
import { AdaptivePanel, Feedback } from '../shared/ui'
import { ApiError, isMock } from '../api'
import type { WorkflowCard } from '../contracts/workflows'
import { manageWorkflow, updateMockWorkflow } from './api'
import { validManagementName } from './copy-intent'
import { executeCopy, readCopyReceipt } from './copy-recovery'
import { useLibraryScope } from './WorkflowLibraryProvider'

export type ManagementAction = 'rename' | 'copy' | 'archive' | 'restore'
export interface ManagementSelection { kind: ManagementAction; workflow: WorkflowCard }

const titles: Record<ManagementAction, string> = {
  rename: 'Rename workflow', copy: 'Copy workflow', archive: 'Archive workflow', restore: 'Restore workflow',
}
const buttonLabels: Record<ManagementAction, string> = {
  rename: 'Save name', copy: 'Create copy', archive: 'Archive workflow', restore: 'Restore workflow',
}

export function WorkflowActionDialog({ selection, close, onSuccess, onUnavailable }: {
  selection: ManagementSelection; close: () => void; onUnavailable: () => void
  onSuccess: (message: string, focusSearch: boolean) => void
}) {
  const { ownerId, managementEnabled, begin, notify, locked } = useLibraryScope()
  const { kind, workflow } = selection
  const copy = kind === 'copy'
  const [initialReceipt] = useState(() => copy ? readCopyReceipt(ownerId, workflow.id) : { kind: 'empty' as const })
  const [name, setName] = useState(() => initialReceipt.kind === 'pending'
    ? initialReceipt.value.name : copy ? Array.from(workflow.name).slice(0, 115).join('') + ' copy' : workflow.name)
  const [receiptKey, setReceiptKey] = useState<string | null>(() => initialReceipt.kind === 'pending' ? initialReceipt.value.request_key : null)
  const expectedKey = useRef(receiptKey)
  const [failure, setFailure] = useState(initialReceipt.kind === 'unavailable' ? 'Copy recovery storage is unavailable.' : '')
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const nameAction = kind === 'rename' || copy
  const enabled = isMock ? kind === 'rename' || kind === 'archive' : managementEnabled
  const blocked = busy || locked.has(workflow.id)

  function setReceipt(key: string | null) {
    expectedKey.current = key
    setReceiptKey(key)
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!enabled || submitting.current || blocked) return
    if (nameAction && !receiptKey && !validManagementName(name)) {
      setFailure('Enter a workflow name of 1–120 characters.')
      return
    }
    const lock = begin(workflow.id)
    if (!lock) return
    submitting.current = true
    setBusy(true)
    setFailure('')
    try {
      if (copy && !isMock) {
        if (!workflow.latest_version) throw new Error('Save a version before copying.')
        const response = await executeCopy({ ownerId, workflowId: workflow.id, versionId: workflow.latest_version.id,
          name, expectedKey: expectedKey.current, signal: lock.signal, onReceipt: setReceipt })
        if (!lock.signal.aborted) {
          notify()
          onSuccess('Created copy ' + response.workflow.name + '.', false)
        }
      } else {
        const updated = isMock
          ? await updateMockWorkflow(workflow.id, kind === 'rename' ? 'rename' : 'archive', kind === 'rename' ? { name: name.trim() } : {})
          : await manageWorkflow(workflow.id, kind === 'rename' ? 'rename' : kind === 'archive' ? 'archive' : 'restore', name, lock.signal)
        if (!lock.signal.aborted) {
          const card = { ...workflow, ...updated }
          notify({ card, insert: true })
          const message = kind === 'rename' ? 'Renamed to ' : kind === 'archive' ? 'Archived ' : 'Restored '
          onSuccess(message + updated.name + '.', kind !== 'rename')
        }
      }
    } catch (error) {
      if (!lock.signal.aborted) {
        // A 404 and any ambiguous response invalidate stale actions. Copy
        // receipts survive unknown outcomes and conflicts, never mint a key.
        if (error instanceof ApiError && error.status === 404) {
          notify({ removeId: workflow.id })
          onUnavailable()
          return
        }
        notify()
        setFailure(error instanceof ApiError
          ? error.message
          : error instanceof Error ? error.message : 'The workflow action could not be confirmed.')
      }
    } finally {
      submitting.current = false
      if (!lock.signal.aborted) setBusy(false)
      lock.release()
    }
  }

  return <AdaptivePanel open labelledBy="workflow-action-title" onClose={() => !busy && close()}>
    <form className="wf-dialog wf-library-dialog" onSubmit={submit}>
      <DialogTitle id="workflow-action-heading" aria-labelledby="workflow-action-title"><span id="workflow-action-title">{titles[kind]}{!nameAction && <span aria-hidden="true">?</span>}</span><IconButton aria-label="Close dialog" disabled={busy} onClick={close}><X size={20} aria-hidden="true" /></IconButton></DialogTitle>
      <DialogContent>
        {nameAction ? <label className="wf-field">Workflow name
          <input autoFocus value={name} onChange={event => setName(event.target.value)} disabled={blocked || Boolean(receiptKey)}
            maxLength={240} aria-required="true" aria-invalid={Boolean(failure && !validManagementName(name))} />
        </label> : kind === 'archive'
          ? <p>“{workflow.name}” will move to Archived and be unpinned. You can restore it at any time. Saved versions and previous runs stay available.</p>
          : <p>“{workflow.name}” will return to Active without a pin. You can edit and run it again.</p>}
        {copy && <p className="muted">{receiptKey
          ? 'A previous copy is pending. Check its receipt and safely retry the original request.'
          : 'Copies the selected saved version without files, runs, or pins.'}</p>}
        {failure && <Feedback kind="alert" className="wf-field-error">{failure}</Feedback>}
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" autoFocus={!nameAction} disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" variant="contained" aria-label={!busy && !nameAction ? buttonLabels[kind] : undefined} disabled={blocked || !enabled || initialReceipt.kind === 'unavailable'}>
          {busy ? 'Working…' : copy && receiptKey ? 'Check and retry copy' : kind === 'archive' ? 'Archive' : kind === 'restore' ? 'Restore' : buttonLabels[kind]}
        </Button>
      </DialogActions>
    </form>
  </AdaptivePanel>
}
