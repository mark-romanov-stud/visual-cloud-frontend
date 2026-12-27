import type { InputCapabilities } from '../../contracts/capabilities'
import type { WorkflowDraftSeed } from '../draft-seed'

export interface WorkflowEditorProps {
  ownerId: string
  workflowId?: string
  initialDraft?: WorkflowDraftSeed
  navigate: (path: string) => void
  capabilities: InputCapabilities
}

export interface SavedVersionSummary { id: string; version: number }
