import { ArrowLeft, Check } from 'lucide-react'
import { Button } from '@mui/material'
import { Feedback, PageHeader, PendingIndicator } from '../../shared/ui'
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
  checkingSave?: boolean
  retryBlocked?: boolean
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

export function EditorToolbar({ name, workflowId, navigate, loading, loadError, saving, checkingSave = false, retryBlocked = false, dirty, needsRecovery, blockedName, latest, kind, kinds, errors, changeName, changeKind, sendSave }: ToolbarProps) {
  const nameError = fieldDiagnostic(errors, 'name')
  return <PageHeader className="wf-editor-toolbar">
    <div className="wf-editor-path">
      <button type="button" className="wf-editor-crumb" onClick={() => navigate('/workflows')}><ArrowLeft size={17} aria-hidden="true" />Workflows</button>
      <span aria-hidden="true" className="muted">/</span>
      {workflowId ? <h1>{name || 'Workflow'}</h1> : <>
        <h1 className="wf-sr">{name || 'New workflow'}</h1>
        <div className="wf-editor-name">
          <label htmlFor="workflow-name" className="wf-sr">Workflow name</label>
          <input id="workflow-name" value={name} onChange={event => changeName(event.target.value)} disabled={saving || loading}
            placeholder="Untitled workflow" maxLength={64} aria-invalid={Boolean(nameError)} aria-describedby={nameError ? 'workflow-name-error' : undefined} />
          {nameError && <small id="workflow-name-error" className="wf-field-error">{nameError}</small>}
        </div>
      </>}
    </div>
    <div className="wf-editor-toolbar-actions">
      {!loading && !loadError && <Feedback as="span" data-pending={saving || undefined} className={`wf-version${!dirty && latest && !saving ? " wf-version--saved" : ""}`} kind="status">
        {!dirty && latest && !saving && <Check size={14} aria-hidden="true" />}
        {saving ? checkingSave ? 'Checking whether the save completed…' : 'Saving…' : dirty ? 'Unsaved changes' : latest ? `Saved · v${latest.version}` : 'New workflow'}
      </Feedback>}
      <div className="wf-format-control">
        <span>Input format</span>
        <FieldSelect label="Input format" variant="toolbar" value={kind} disabled={loading || saving || !!loadError || kinds.length < 2}
          onChange={value => changeKind(value as InputKind)} options={kinds.map(value=>({value,label:value}))} />
      </div>
      <Button variant="contained" className="wf-editor-save" disabled={loading || !!loadError || saving || retryBlocked || blockedName || (!!latest && !dirty && !needsRecovery)}
        aria-busy={saving} onClick={() => void sendSave()}>
        {saving && <PendingIndicator />}
        {saving ? 'Saving…' : workflowId ? 'Save' : 'Create'}
      </Button>
    </div>
  </PageHeader>
}
