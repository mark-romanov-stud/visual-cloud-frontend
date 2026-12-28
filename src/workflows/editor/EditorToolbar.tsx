import { ArrowLeft, Check } from 'lucide-react'
import { FocusedWorkspaceSlot } from '../../app/FocusedWorkspaceSlot'
import { Button } from '@mui/material'
import { Feedback, PageHeader } from '../../shared/ui'
import { FieldSelect } from '../../shared/ui/FieldSelect'
import { fieldDiagnostic } from './diagnostics'
import type { InputKind } from '../../contracts/capabilities'
import type { Diagnostic } from '../graph'
import type { SavedVersionSummary, WorkflowEditorProps } from './types'

interface ToolbarProps {
  name: string
  workflowId?: string
  navigate: WorkflowEditorProps['navigate']
  loading: boolean
  loadError: string
  saving: boolean
  dirty: boolean
  needsRecovery: boolean
  blockedName: boolean
  latest: SavedVersionSummary | null
  kind: InputKind
  kinds: readonly InputKind[]
  errors: Diagnostic[]
  changeName: (name: string) => void
  changeKind: (next: InputKind) => void
  sendSave: () => Promise<void>
}

export function EditorToolbar({ name, workflowId, navigate, loading, loadError, saving, dirty, needsRecovery, blockedName, latest, kind, kinds, errors, changeName, changeKind, sendSave }: ToolbarProps) {
  const nameError = fieldDiagnostic(errors, 'name')
  return <PageHeader className="wf-editor-toolbar">
    <div className="wf-editor-path">
      <button type="button" className="wf-editor-crumb" onClick={() => navigate('/workflows')}><ArrowLeft size={17} aria-hidden="true" />Workflows</button>
      <span aria-hidden="true" className="muted">/</span>
      {workflowId ? <h1>{name || 'Workflow'}</h1> : <>
        <h1 className="wf-sr">{name || 'New workflow'}</h1>
        <label className="wf-editor-name">
          <span className="wf-sr">Workflow name</span>
          <input value={name} onChange={event => changeName(event.target.value)} disabled={saving || loading}
            placeholder="Untitled workflow" maxLength={64} aria-invalid={Boolean(nameError)} />
        </label>
      </>}
      <FocusedWorkspaceSlot />
    </div>
    <div className="wf-editor-toolbar-actions">
      {!loading && !loadError && <Feedback as="span" className={`wf-version${!dirty && latest && !saving ? " wf-version--saved" : ""}`} kind="status">
        {!dirty && latest && !saving && <Check size={14} aria-hidden="true" />}
        {saving ? 'Saving…' : dirty ? 'Unsaved changes' : latest ? `Changes saved · v${latest.version}` : 'New workflow'}
      </Feedback>}
      <div className="wf-format-control">
        <span>Input format</span>
        <FieldSelect label="Input format" variant="toolbar" value={kind} disabled={loading || saving || !!loadError || kinds.length < 2}
          onChange={value => changeKind(value as InputKind)} options={kinds.map(value=>({value,label:value}))} />
      </div>
      <Button variant="contained" className="wf-editor-save" disabled={loading || !!loadError || saving || blockedName || (!!latest && !dirty && !needsRecovery)}
        onClick={() => void sendSave()}>
        {saving ? 'Saving…' : workflowId ? 'Save' : 'Create'}
      </Button>
    </div>
  </PageHeader>
}
