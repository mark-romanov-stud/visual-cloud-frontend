import { useState } from 'react'

export function Diagnostic({ id }: { id: string }) {
  const [copied, setCopied] = useState(false)
  return <span className="diagnostic"><code>{id}</code>
    <button type="button" onClick={() => {
      void navigator.clipboard.writeText(id).then(() => setCopied(true), () => setCopied(false))
    }}>{copied ? 'Copied' : 'Copy ID'}</button></span>
}
