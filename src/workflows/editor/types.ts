import type { InputCapabilities } from '../../contracts/capabilities'

export interface WorkflowEditorProps {
  workflowId?: string
  navigate: (path: string) => void
  capabilities: InputCapabilities
}

export interface SavedVersionSummary { id: string; version: number }
