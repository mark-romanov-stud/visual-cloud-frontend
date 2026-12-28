import { ArrowLeftRight, FileDown, Filter, Scan, ShieldCheck, Workflow } from 'lucide-react'

export const operationIcons = new Map([
  ['validate', ShieldCheck],
  ['filter', Filter],
  ['transform', ArrowLeftRight],
  ['export', FileDown],
  ['resize', Scan],
])

/** Decorative operation symbol. The parent supplies its accessible label. */
export function OperationIcon({ code, size = 'regular' }: { code?: string; size?: 'compact' | 'regular' }) {
  const Icon = operationIcons.get(code ?? '') ?? Workflow
  return <span className={`shared-operation-icon shared-operation-icon--${size}`} data-operation={code} aria-hidden="true">
    <Icon size={size === 'compact' ? 16 : 20} strokeWidth={1.7} />
  </span>
}
