import { StepChain } from '../shared/ui'
import type { WorkflowCardSummary as CardSummary } from '../contracts/workflows'

/** Graph data comes from the workflow list read model, without fetching or
 * inferring unpublished operations. The shared chain retains every step. */
export function WorkflowOperationChain({ summary }: { summary: CardSummary }) {
  if (!summary.operation_codes.length) return null
  return <span className="wf-operation-chain">
    <StepChain variant="icons" steps={summary.operation_codes.map((code, index) => ({ id: String(index), code, label: code }))} />
  </span>
}

export function WorkflowCardSummary({ summary, version, compact = false }: {
  summary: CardSummary; version?: string; compact?: boolean
}) {
  return <div className="wf-summary">
    <span>{summary.input_kind ?? '—'}</span>
    <span>{summary.node_count} {summary.node_count === 1 ? 'step' : 'steps'}</span>
    {version && <span className={compact ? 'wf-mobile-version' : undefined} aria-hidden={compact || undefined}>{version}</span>}
  </div>
}

export function WorkflowCardGraph({ summary, saved }: { summary?: CardSummary; saved: boolean }) {
  return <div className="wf-library-graph">
    {summary?.operation_codes.length ? <WorkflowOperationChain summary={summary} /> :
      <span className="wf-graph-empty">{saved ? 'Step preview unavailable' : 'No saved steps'}</span>}
  </div>
}
