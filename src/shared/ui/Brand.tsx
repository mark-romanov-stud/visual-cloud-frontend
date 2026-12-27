export function Brand({ iconOnly = false }: { iconOnly?: boolean }) {
  return <div className={iconOnly ? 'brand brand--symbol' : 'brand'} aria-label="Visual Cloud">
    <svg viewBox="0 0 32 32" width={iconOnly ? 42 : 26} height={iconOnly ? 42 : 26} aria-hidden="true">
      <path d="M7 9v9a6 6 0 0 0 6 6h11M16 24V14a6 6 0 0 1 6-6h3" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      <rect x="2" y="3" width="10" height="10" rx="3.3" fill="currentColor" />
      <rect x="20" y="3" width="10" height="10" rx="3.3" fill="currentColor" />
      <rect x="20" y="19" width="10" height="10" rx="3.3" fill="currentColor" />
    </svg>
    {!iconOnly && <span>Visual Cloud</span>}
  </div>
}

export function ModeBadge() {
  return <span className="mode">Local demo</span>
}
