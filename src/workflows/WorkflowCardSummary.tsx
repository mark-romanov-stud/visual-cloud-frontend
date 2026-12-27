import { StepChain } from '../shared/ui'
import type { WorkflowCardSummary as CardSummary } from '../contracts/workflows'

export function WorkflowCardSummary({ summary }: { summary: CardSummary }) {
  return <div className="wf-summary">
    <span>{summary.input_kind ?? '—'}</span>
    <span>{summary.node_count} {summary.node_count === 1 ? 'step' : 'steps'}</span>
    <StepChain variant="icons" steps={summary.operation_codes.map((code, index) => ({ id: String(index), code, label: code }))} />
  </div>
}
