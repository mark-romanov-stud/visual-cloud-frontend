import { Button } from '@mui/material'
import { Feedback, PageHeader } from '../../shared/ui'
import { launchPath } from '../api'
import type { SavedVersionSummary, WorkflowEditorProps } from './types'

interface ToolbarProps {
  name: string
  workflowId?: string
  navigate: WorkflowEditorProps['navigate']
  loading: boolean
  loadError: string
  saving: boolean
  dirty: boolean
  latest: SavedVersionSummary | null
  sendSave: () => Promise<void>
}

export function EditorToolbar({ name, workflowId, navigate, loading, loadError, saving, dirty, latest, sendSave }: ToolbarProps) {
  return <>
    <div className="wf-crumb">
      <button type="button" onClick={() => navigate('/workflows')}>Workflows</button>
      <span aria-hidden="true">/</span>
      <span>{name || 'New workflow'}</span>
    </div>

    <PageHeader className="wf-heading">
      <div className="wf-editor-title">
        <h1>{name || 'New workflow'}</h1>
        {!loading && !loadError && (
          <Feedback as="span" className="wf-version" kind="status">
            {saving ? 'Saving…' : dirty ? 'Unsaved changes' : latest ? `Changes saved · v${latest.version}` : 'Local draft'}
          </Feedback>
        )}
      </div>
      <div className="wf-row-actions">
        <Button className="wf-authoring" size="small" variant="outlined" disabled={loading || !!loadError || saving || (!!latest && !dirty)} onClick={() => void sendSave()}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
        <Button
          size="small"
          variant="contained"
          disabled={!latest || dirty || saving || loading}
          onClick={() => workflowId && latest && navigate(launchPath(workflowId, latest.id))}
        >Prepare run</Button>
      </div>
    </PageHeader>
    <p className="wf-narrow-note muted">Graph preview is read-only. Use a wider screen to edit the workflow.</p>

  </>
}
