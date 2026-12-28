import { useId } from 'react'
import { MenuItem, Select } from '@mui/material'
import { Check, ChevronDown } from 'lucide-react'
import './field-select.css'

export interface FieldSelectOption { value: string; label: string; ariaLabel?: string; disabled?: boolean }
export interface FieldSelectProps {
  label: string
  value: string
  options: readonly FieldSelectOption[]
  onChange: (value: string) => void
  disabled?: boolean
  invalid?: boolean
  describedBy?: string
  variant?: 'field' | 'editor' | 'toolbar'
  id?: string
  className?: string
}

/** Controlled, theme-aware selector with an accessible listbox and local
 * visual chrome, rather than a platform-dependent native OS popup. */
export function FieldSelect({label, value, options, onChange, disabled, invalid, describedBy, variant='field', id, className}: FieldSelectProps) {
  const generated=useId()
  // Invalid/missing parameters remain visibly empty, not converted to a valid
  // choice. The parent still owns validation and the underlying DTO.
  const selected=options.find(option=>option.value===value)
  return <Select<string> id={id??generated} className={`shared-field-select shared-field-select--${variant}${className?' '+className:''}`}
    value={selected?value:''} onChange={event=>onChange(event.target.value)} disabled={disabled} error={invalid}
    variant="outlined" size="small" displayEmpty IconComponent={ChevronDown}
    inputProps={{'aria-label':label,'aria-invalid':Boolean(invalid),'aria-describedby':describedBy}}
    renderValue={()=>selected?.label??''}
    MenuProps={{anchorOrigin:{vertical:'bottom',horizontal:'left'},transformOrigin:{vertical:'top',horizontal:'left'},
      slotProps:{paper:{className:'shared-field-select-paper'},list:{className:'shared-field-select-list'}}}}>
    {options.map(option=><MenuItem key={option.value} value={option.value} disabled={option.disabled} disableRipple
      aria-label={option.ariaLabel??option.label}>
      <span className="shared-field-select-option">{option.label}</span>
      {option.value===value&&<Check size={16} aria-hidden="true" className="shared-field-select-check" />}
    </MenuItem>)}
  </Select>
}
