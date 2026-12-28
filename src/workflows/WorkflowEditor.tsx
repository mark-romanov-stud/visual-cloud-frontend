import { useState } from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, useMediaQuery } from '@mui/material'
import { EditorToolbar } from './editor/EditorToolbar'
import { EditorFeedback } from './editor/EditorFeedback'
import { DesktopWorkflowEditor } from './editor/DesktopWorkflowEditor'
import { MobileWorkflowEditor } from './editor/MobileWorkflowEditor'
import { DiscardDialog } from './editor/DiscardDialog'
import { useWorkflowEditor } from './editor/useWorkflowEditor'
import type { WorkflowEditorProps } from './editor/types'
import '@xyflow/react/dist/style.css'
import './workflows.css'
import './editor/editor.css'

export function WorkflowEditor(props: WorkflowEditorProps) {
  const editor = useWorkflowEditor(props)
  const [refresh, setRefresh] = useState(false)
  const mobile = useMediaQuery('(max-width: 689px)')
  const { workflowId, navigate } = props
  return (
    <section className="page wf-page wf-editor wf-editor-full">
      <EditorToolbar name={editor.name} workflowId={workflowId} navigate={navigate} kind={editor.kind} kinds={props.capabilities.kinds}
        errors={editor.errors} changeName={editor.changeName} changeKind={editor.changeKind}
        loading={editor.loading} loadError={editor.loadError} saving={editor.saving} checkingSave={editor.checkingSave} retryBlocked={editor.saveRetryBlocked}
        dirty={editor.dirty} needsRecovery={editor.needsRecovery} blockedName={editor.savedName !== undefined} latest={editor.latest} sendSave={editor.sendSave} />
      <div className="wf-editor-feedback">
      <EditorFeedback loading={editor.loading} loadError={editor.loadError} message={editor.message}
        errors={editor.errors} nodes={editor.nodes} diagnostics={editor.diagnostics} workflowId={workflowId}
        hasConflict={editor.hasConflict} correlationId={editor.correlationId} copied={editor.copied}
        retryLoad={editor.retryLoad} retryBlocked={editor.loadRetryBlocked} requestRefresh={() => setRefresh(true)} copyDiagnostics={editor.copyDiagnostics} />
      {editor.recoveryNotice && <div role="status" className="panel wf-state">{editor.recoveryNotice}</div>}
      {editor.savedName !== undefined && <div role="alert" className="panel wf-state">
        The workflow was created as “{editor.savedName}”. Your edited name “{editor.name}” cannot be submitted as a new version. Continue using the saved name to keep editing the graph.
        <Button onClick={editor.acceptSavedName}>Use saved name</Button>
      </div>}
      </div>
      {!editor.loading && !editor.loadError && (mobile ? <MobileWorkflowEditor editor={editor} /> : <DesktopWorkflowEditor editor={editor} />)}
      <Dialog open={editor.pendingKind !== null} onClose={editor.cancelKind} aria-labelledby="format-confirm-title">
        <DialogTitle id="format-confirm-title">Change input format?</DialogTitle>
        <DialogContent>Changing to {editor.pendingKind} removes incompatible operations from the current graph. The last saved version is not changed.</DialogContent>
        <DialogActions><Button onClick={editor.cancelKind}>Keep current format</Button><Button onClick={editor.confirmKind} color="error">Change format</Button></DialogActions>
      </Dialog>
      <Dialog open={refresh} onClose={() => setRefresh(false)} aria-labelledby="refresh-version-title">
        <DialogTitle id="refresh-version-title">Reload latest version?</DialogTitle>
        <DialogContent>Reloading the latest saved graph will discard your unsaved changes.</DialogContent>
        <DialogActions><Button autoFocus onClick={() => setRefresh(false)}>Keep editing</Button>
          <Button onClick={() => { setRefresh(false); editor.refreshLatest() }} color="error">Discard and reload</Button></DialogActions>
      </Dialog>
      <DiscardDialog open={editor.leaveRequested} stay={editor.stay} discardDraft={editor.discardDraft} />
    </section>
  )
}
