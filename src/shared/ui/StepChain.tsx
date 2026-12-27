import { ArrowLeftRight, FileDown, Filter, Scan, ShieldCheck, Workflow } from 'lucide-react'

export const operationIcons = new Map([
  ['validate', ShieldCheck],
  ['filter', Filter],
  ['transform', ArrowLeftRight],
  ['export', FileDown],
  ['resize', Scan],
])

export interface ChainStep {
  id: string
  label: string
  code?: string
}

/** Ordered visual operation chain. Compact mode collapses only the middle,
 * preserving the complete accessible label and duplicate operations. */
export function StepChain({ steps, variant = 'labels' }: { steps: readonly ChainStep[]; variant?: 'icons' | 'labels' }) {
  if (!steps.length) return null
  if (variant === 'icons') {
    const visible = steps.length > 6 ? [...steps.slice(0, 3), null, ...steps.slice(-2)] : steps
    return <span className="shared-step-icons" role="img" aria-label={`Operations: ${steps.map(step => step.label).join(', ')}`}>
      {visible.map((step, index) => {
        if (!step) return <span key={index} aria-hidden="true">+{steps.length - 5}</span>
        const Icon = operationIcons.get(step.code ?? '') ?? Workflow
        return <Icon key={step.id} size={16} aria-hidden="true" />
      })}
    </span>
  }
  return <ol className="shared-step-labels launch-steps" aria-label="Workflow steps">
    {steps.map(step => <li key={step.id} title={step.label}>{step.label}</li>)}
  </ol>
}
