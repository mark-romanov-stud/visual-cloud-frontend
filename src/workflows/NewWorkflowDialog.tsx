import { useState, type FormEvent } from 'react'
import { Button, DialogActions, DialogContent, DialogTitle, IconButton } from '@mui/material'
import { X } from 'lucide-react'
import type { InputCapabilities, InputKind } from '../contracts/capabilities'
import { AdaptivePanel, Feedback, LabelledInput } from '../shared/ui'
import { FieldSelect } from '../shared/ui/FieldSelect'
import type { WorkflowDraftSeed } from './draft-seed'

export function NewWorkflowDialog({ capabilities, close, create }: {
  capabilities: InputCapabilities; close: () => void; create: (seed: WorkflowDraftSeed) => void
}) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<InputKind>(capabilities.kinds.includes('CSV') ? 'CSV' : 'IMAGE')
  const [error, setError] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim() || !capabilities.kinds.includes(kind)) { setError(true); return }
    create({ name: name.trim(), kind })
  }
  return <AdaptivePanel open onClose={close} labelledBy="new-workflow-title">
    <form className="wf-dialog wf-library-dialog" onSubmit={submit} noValidate>
      <DialogTitle id="new-workflow-heading"><span id="new-workflow-title">New workflow</span><IconButton aria-label="Close dialog" onClick={close}><X size={20} aria-hidden="true" /></IconButton></DialogTitle>
      <DialogContent>
        <div className="wf-form-fields">
          <LabelledInput id="new-workflow-name" label="Workflow name" placeholder="Untitled workflow" autoFocus maxLength={64} required
            value={name} onChange={event => { setName(event.target.value); setError(false) }}
            aria-invalid={error} aria-describedby={error ? 'new-workflow-error' : undefined} />
          <span>Input format</span>
          <FieldSelect id="new-workflow-kind" label="Input format" value={kind}
            options={capabilities.kinds.map(value => ({ value, label:value }))} onChange={value => setKind(value as InputKind)} />
          {kind === 'CSV' && capabilities.jsonToCsv && <small className="muted">You can also upload JSON. The server converts it to CSV for this workflow.</small>}
          {error && <Feedback id="new-workflow-error" kind="alert" className="error">Enter a name and choose an available input format.</Feedback>}
        </div>
      </DialogContent>
      <DialogActions><Button variant="outlined" onClick={close}>Cancel</Button><Button type="submit" variant="contained">Continue</Button></DialogActions>
    </form>
  </AdaptivePanel>
}
