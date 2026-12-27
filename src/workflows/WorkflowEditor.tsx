import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { EditorToolbar } from './editor/EditorToolbar'
import { EditorFeedback } from './editor/EditorFeedback'
import { EditorDraftFields } from './editor/EditorDraftFields'
import { OperationPalette } from './editor/OperationPalette'
import { WorkflowCanvas } from './editor/WorkflowCanvas'
import { WorkflowInspector } from './editor/WorkflowInspector'
import { DiscardDialog } from './editor/DiscardDialog'
import { useWorkflowEditor } from './editor/useWorkflowEditor'
import type { WorkflowEditorProps } from './editor/types'
import '@xyflow/react/dist/style.css'
import './workflows.css'

export function WorkflowEditor(props: WorkflowEditorProps) {
  const editor = useWorkflowEditor(props)
  const { workflowId, navigate } = props
  return (
    <section className="page wf-page wf-editor">
      <EditorToolbar name={editor.name} workflowId={workflowId} navigate={navigate}
        loading={editor.loading} loadError={editor.loadError} saving={editor.saving}
        dirty={editor.dirty} latest={editor.latest} sendSave={editor.sendSave} />
      <EditorFeedback loading={editor.loading} loadError={editor.loadError} message={editor.message}
        errors={editor.errors} nodes={editor.nodes} diagnostics={editor.diagnostics} workflowId={workflowId}
        hasConflict={editor.hasConflict} correlationId={editor.correlationId} copied={editor.copied}
        retryLoad={editor.retryLoad} copyDiagnostics={editor.copyDiagnostics} />
      {!editor.loading && !editor.loadError && <>
        <EditorDraftFields nodes={editor.nodes} workflowId={workflowId} name={editor.name}
          saving={editor.saving} errors={editor.errors} changeName={editor.changeName} />
        <div className="wf-editor-layout">
          <OperationPalette kind={editor.kind} imageEnabled={editor.imageEnabled} nodeCount={editor.nodes.length}
            saving={editor.saving} visibleOperations={editor.visibleOperations}
            changeKind={editor.changeKind} addBlock={editor.addBlock} />
          <WorkflowCanvas nodeCount={editor.nodes.length} displayNodes={editor.displayNodes} displayEdges={editor.displayEdges}
            saving={editor.saving} changeNodes={editor.changeNodes} changeEdges={editor.changeEdges}
            connect={editor.connect} selectBlock={editor.selectBlock} clearSelection={editor.clearSelection} />
          <WorkflowInspector current={editor.current} selectedEdge={editor.selectedEdge} selectedErrors={editor.selectedErrors}
            ordered={editor.ordered} saving={editor.saving}
            changeBlockTitle={editor.changeBlockTitle} changeParameter={editor.changeParameter}
            removeBlock={editor.removeBlock} moveBlock={editor.moveBlock} />
        </div>
      </>}
      <Dialog open={editor.pendingKind !== null} onClose={editor.cancelKind} aria-labelledby="format-confirm-title">
        <DialogTitle id="format-confirm-title">Change input format?</DialogTitle>
        <DialogContent>Changing to {editor.pendingKind} removes the incompatible operations from this draft. The last saved version is not changed.</DialogContent>
        <DialogActions><Button onClick={editor.cancelKind}>Keep current format</Button><Button onClick={editor.confirmKind} color="error">Change format</Button></DialogActions>
      </Dialog>
      <DiscardDialog open={editor.leaveRequested} stay={editor.stay} discardDraft={editor.discardDraft} />
    </section>
  )
}
