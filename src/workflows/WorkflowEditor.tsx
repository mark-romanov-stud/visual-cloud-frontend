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

export function WorkflowEditor(props: WorkflowEditorProps) {
  const editor = useWorkflowEditor(props)
  const mobile = useMediaQuery('(max-width: 689px)')
  const { workflowId, navigate } = props
  return (
    <section className="page wf-page wf-editor wf-editor-full">
      <EditorToolbar name={editor.name} workflowId={workflowId} navigate={navigate} kind={editor.kind} kinds={props.capabilities.kinds}
        errors={editor.errors} changeName={editor.changeName} changeKind={editor.changeKind}
        loading={editor.loading} loadError={editor.loadError} saving={editor.saving}
        dirty={editor.dirty} latest={editor.latest} sendSave={editor.sendSave} />
      <EditorFeedback loading={editor.loading} loadError={editor.loadError} message={editor.message}
        errors={editor.errors} nodes={editor.nodes} diagnostics={editor.diagnostics} workflowId={workflowId}
        hasConflict={editor.hasConflict} correlationId={editor.correlationId} copied={editor.copied}
        retryLoad={editor.retryLoad} copyDiagnostics={editor.copyDiagnostics} />
      {!editor.loading && !editor.loadError && (mobile ? <MobileWorkflowEditor editor={editor} /> : <DesktopWorkflowEditor editor={editor} />)}
      <Dialog open={editor.pendingKind !== null} onClose={editor.cancelKind} aria-labelledby="format-confirm-title">
        <DialogTitle id="format-confirm-title">Change input format?</DialogTitle>
        <DialogContent>Changing to {editor.pendingKind} removes the incompatible operations from this draft. The last saved version is not changed.</DialogContent>
        <DialogActions><Button onClick={editor.cancelKind}>Keep current format</Button><Button onClick={editor.confirmKind} color="error">Change format</Button></DialogActions>
      </Dialog>
      <DiscardDialog open={editor.leaveRequested} stay={editor.stay} discardDraft={editor.discardDraft} />
    </section>
  )
}
