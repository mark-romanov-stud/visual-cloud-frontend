import { useState } from 'react'
import { Button, Divider, Menu, MenuItem } from '@mui/material'
import { ArrowDownUp, Check, ChevronDown } from 'lucide-react'

const serverOptions = [
  ['newest', 'Newest first'],
  ['created_asc', 'Oldest first'],
  ['name_asc', 'Name A–Z'],
  ['name_desc', 'Name Z–A'],
  ['steps_desc', 'Most steps'],
  ['steps_asc', 'Fewest steps'],
] as const
const loadedOptions = [['newest', 'Newest first'], ['name', 'Name A–Z']] as const

/** A keyboard-operable radio menu mirrors the Figma order popover without
 * guessing server support. Mock data retains its original two local options. */
export function WorkflowSortControl({ value, local, change }: {
  value: string; local: boolean; change: (value: string) => void
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const options = local ? loadedOptions : serverOptions
  const label = local ? 'Sort loaded workflows' : 'Sort workflows'
  return <>
    <Button className="wf-sort-button" aria-label={label} aria-haspopup="menu" aria-expanded={Boolean(anchor)}
      onClick={event => setAnchor(event.currentTarget)}>
      <ArrowDownUp size={18} strokeWidth={1.7} aria-hidden="true" />
      <span>{options.find(([key]) => key === value)?.[1] ?? options[0][1]}</span>
      <ChevronDown size={16} strokeWidth={1.7} aria-hidden="true" className="wf-sort-chevron" />
    </Button>
    <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ paper: { className: 'wf-sort-menu' }, list: { 'aria-label': label } }}>
      {options.flatMap(([key, title], index) => [
        <MenuItem key={key} role="menuitemradio" aria-checked={key === value} selected={key === value}
          onClick={() => {setAnchor(null); change(key)}}>
          {title}{key === value && <Check size={17} strokeWidth={1.8} aria-hidden="true" />}
        </MenuItem>,
        ...(!local && (index === 1 || index === 3) ? [<Divider key={key+'-divider'} component="li" aria-hidden="true" />] : [])
        ])}
    </Menu>
  </>
}
