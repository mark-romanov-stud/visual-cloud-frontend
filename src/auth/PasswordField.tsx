import { forwardRef, useState } from 'react'
import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { LabelledInput } from '../shared/ui'

type Props = Omit<ComponentPropsWithoutRef<'input'>, 'type'> & {
  id: string
  label: string
  labelAction?: ReactNode
}

/** Native labelled input with an independently accessible visibility control. */
export const PasswordField = forwardRef<HTMLInputElement, Props>(function PasswordField(
  { label, labelAction, disabled, ...props }, ref,
) {
  const [visible, setVisible] = useState(false)
  const repeated = label === 'Confirm password'
  const action = visible ? 'Hide' : 'Show'
  return <div className="auth-password-field">
    <LabelledInput {...props} ref={ref} label={label} type={visible ? 'text' : 'password'} disabled={disabled} />
    {labelAction && <div className="auth-field-action">{labelAction}</div>}
    <button className="auth-password-toggle" type="button" disabled={disabled}
      aria-label={action + (repeated ? ' repeated characters' : ' characters')} aria-pressed={visible}
      title={action + (repeated ? ' confirmation' : ' password')} onClick={() => setVisible(value => !value)}>
      {visible ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
    </button>
  </div>
})
