import { forwardRef } from 'react'
import type { ComponentPropsWithoutRef, ReactNode } from 'react'

type LabelledInputProps = ComponentPropsWithoutRef<'input'> & {
  id: string
  label: ReactNode
}

/** A label/input pair with no wrapper, preserving native form semantics. */
export const LabelledInput = forwardRef<HTMLInputElement, LabelledInputProps>(
  function LabelledInput({ label, id, className, ...props }, ref) {
    return <>
      <label className="shared-input-label" htmlFor={id}>{label}</label>
      <input {...props} id={id} ref={ref} className={['shared-labelled-input', className].filter(Boolean).join(' ')} />
    </>
  },
)
