import { Workflow } from 'lucide-react'

export function Brand() {
  return <div className="brand"><span className="brand-icon"><Workflow size={18} aria-hidden="true" /></span>
    <span>Visual Cloud</span></div>
}

export function ModeBadge() {
  return <span className="mode">Local demo</span>
}
