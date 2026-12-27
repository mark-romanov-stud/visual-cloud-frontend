import { CheckCircle, Filter, ArrowLeftRight, Download, ImageIcon, CircleHelp } from 'lucide-react'
import type { WorkflowCardSummary as CardSummary } from '../contracts/workflows'

const icons = { validate: CheckCircle, filter: Filter, transform: ArrowLeftRight, export: Download, resize: ImageIcon }

export function WorkflowCardSummary({ summary }: { summary: CardSummary }) {
  const all = summary.operation_codes
  const visible = all.length > 6 ? [...all.slice(0, 3), null, ...all.slice(-2)] : all
  return <div className="wf-summary">
    <span>{summary.input_kind ?? '—'}</span>
    <span>{summary.node_count} {summary.node_count === 1 ? 'step' : 'steps'}</span>
    {all.length > 0 && <span className="wf-operation-chain" role="img" aria-label={`Operations: ${all.join(', ')}`}>
      {visible.map((code, index) => {
        if (code === null) return <span key={index} aria-hidden="true">+{all.length - 5}</span>
        const Icon = Object.hasOwn(icons, code) ? icons[code as keyof typeof icons] : CircleHelp
        return <Icon key={index} size={16} aria-hidden="true" />
      })}
    </span>}
  </div>
}
