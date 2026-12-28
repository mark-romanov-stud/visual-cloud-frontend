import { Button } from '@mui/material'
import { Feedback, StructuralSkeleton } from '../../shared/ui'
import type { Ref } from 'react'
import type { Block, Diagnostic } from '../graph'
import { diagnosticNode } from './diagnostics'

interface FeedbackProps {
  loading: boolean
  loadError: string
  message: string
  errors: Diagnostic[]
  nodes: Block[]
  diagnostics: Ref<HTMLDivElement>
  workflowId?: string
  hasConflict: boolean
  correlationId: string | null
  copied: boolean
  retryLoad: () => void
  retryBlocked?: boolean
  requestRefresh: () => void
  copyDiagnostics: () => void
}

export function EditorFeedback({ loading, loadError, message, errors, nodes, diagnostics, workflowId, hasConflict, correlationId, copied, retryLoad, retryBlocked, requestRefresh, copyDiagnostics }: FeedbackProps) {
  return <>
    {loading && <div className="wf-editor-loading"><StructuralSkeleton label="Loading the editor…" variant="graph" rows={4} /></div>}
    {loadError && <Feedback as="div" kind="alert" className="panel wf-state"><p>{loadError}</p><Button variant="outlined" disabled={retryBlocked} onClick={retryLoad}>Try again</Button></Feedback>}

    {message && (
      <div className="panel wf-diagnostics" role="alert" ref={diagnostics} tabIndex={-1}>
        <strong>{message}</strong>
        {errors.length > 0 && (
          <ul>
            {errors.map((item, index) => {
              const node = nodes.find((candidate) => candidate.id === diagnosticNode(item, nodes))
              return <li key={`${item.path}:${index}`}>{node ? `${node.data.title || 'Block'}: ` : ''}{item.message}</li>
            })}
          </ul>
        )}
        {hasConflict && workflowId && (
          <div className="wf-inspector-actions">
            <Button size="small" variant="outlined" onClick={requestRefresh}>Reload latest version</Button>
            <a href={`/workflows/${encodeURIComponent(workflowId)}/edit`} target="_blank" rel="noopener">
              Review the latest version in a new tab
            </a>
          </div>
        )}
        {correlationId && (
          <Button size="small" variant="text" onClick={copyDiagnostics}>{copied ? 'Diagnostics ID copied' : `Copy diagnostics ID: ${correlationId}`}</Button>
        )}
      </div>
    )}

  </>
}
