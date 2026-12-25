import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'

export function DiscardDialog({ open, stay, discardDraft }: { open: boolean; stay: () => void; discardDraft: () => void }) {
  return (
    <Dialog open={open} onClose={stay} aria-labelledby="wf-discard-dialog">
      <DialogTitle id="wf-discard-dialog">Discard unsaved changes?</DialogTitle>
      <DialogContent>Leaving the editor will discard this draft.</DialogContent>
      <DialogActions className="wf-dialog">
        <Button autoFocus onClick={stay}>Stay</Button>
        <Button onClick={discardDraft}>Discard draft</Button>
      </DialogActions>
    </Dialog>
  )
}
