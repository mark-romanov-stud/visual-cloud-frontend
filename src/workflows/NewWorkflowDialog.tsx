import { useState, type FormEvent } from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, useMediaQuery } from '@mui/material'
import type { InputCapabilities, InputKind } from '../contracts/capabilities'
import { Feedback, LabelledInput } from '../shared/ui'
import type { WorkflowDraftSeed } from './draft-seed'

export function NewWorkflowDialog({ capabilities, close, create }: {
  capabilities: InputCapabilities; close: () => void; create: (seed: WorkflowDraftSeed) => void
}) {
  const mobile = useMediaQuery('(max-width: 689px)')
  const [name, setName] = useState('')
  const [kind, setKind] = useState<InputKind>(capabilities.kinds.includes('CSV') ? 'CSV' : 'IMAGE')
  const [error, setError] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim() || !capabilities.kinds.includes(kind)) { setError(true); return }
    create({ name: name.trim(), kind })
  }
  return <Dialog open onClose={close} fullWidth maxWidth="xs" aria-labelledby="new-workflow-title"
    slotProps={{ paper: { sx: mobile ? { alignSelf: 'flex-end', margin: 0, borderRadius: '18px 18px 0 0', width: '100%', maxWidth: 'none' } : {} } }}>
    <form className="wf-dialog" onSubmit={submit} noValidate>
      <DialogTitle id="new-workflow-title">New workflow</DialogTitle>
      <DialogContent>
        <div className="wf-form-fields">
          <LabelledInput id="new-workflow-name" label="Workflow name" autoFocus maxLength={64} required
            value={name} onChange={event => { setName(event.target.value); setError(false) }}
            aria-invalid={error} aria-describedby={error ? 'new-workflow-error' : undefined} />
          <label htmlFor="new-workflow-kind">Input format</label>
          <select id="new-workflow-kind" value={kind} onChange={event => setKind(event.target.value as InputKind)}>
            {capabilities.kinds.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
          {error && <Feedback id="new-workflow-error" kind="alert" className="error">Enter a name and choose an available input format.</Feedback>}
        </div>
      </DialogContent>
      <DialogActions><Button onClick={close}>Cancel</Button><Button type="submit" variant="contained">Create draft</Button></DialogActions>
    </form>
  </Dialog>
}
