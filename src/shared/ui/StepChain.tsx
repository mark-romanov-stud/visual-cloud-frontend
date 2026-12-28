import { Fragment } from 'react'
import { OperationIcon } from './OperationIcon'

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
      {visible.map((step, index) => <Fragment key={step ? 'step:' + step.id : 'collapsed-steps'}>
        {index > 0 && <span className="shared-step-connector" aria-hidden="true" />}
        {step ? <OperationIcon code={step.code} size="compact" /> : <span className="shared-step-overflow" aria-hidden="true">+{steps.length - 5}</span>}
      </Fragment>)}
    </span>
  }
  return <ol className="shared-step-labels launch-steps" aria-label="Workflow steps">
    {steps.map(step => <li key={step.id} title={step.label} data-operation={step.code}>{step.label}</li>)}
  </ol>
}
