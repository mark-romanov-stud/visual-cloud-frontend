import { useId, type ReactNode } from 'react'
import { FieldSelect } from '../../shared/ui/FieldSelect'
import { comparisonOptions, delimiterOptions, imageFormatOptions, type Block, type Diagnostic } from '../graph'
import { fieldDiagnostic } from './diagnostics'

function asFieldValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

export function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="wf-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error && <small id={`${id}-error`} className="wf-field-error">{error}</small>}
    </div>
  )
}

export function BlockParameters({ node, update, errors, disabled }: {
  node: Block
  update: (key: string, value: unknown) => void
  errors: Diagnostic[]
  disabled: boolean
}) {
  const filterHelpId=useId()
  const { parameters, operation } = node.data
  const textInput = (label: string, field: string) => {
    const error = fieldDiagnostic(errors, field)
    const id = `${filterHelpId}-${field}`
    return (
      <Field id={id} label={label} error={error}>
        <input
          id={id}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          disabled={disabled}
          value={asFieldValue(parameters[field])}
          onChange={(event) => update(field, event.target.value)}
        />
      </Field>
    )
  }

  if (operation?.input_kind === 'IMAGE') {
    if (operation.code === 'resize') return <>
      {textInput('Maximum width (px)', 'max_width')}
      {textInput('Maximum height (px)', 'max_height')}
      <p className="muted">Fits inside the bounds without enlarging or cropping. Produces PNG.</p>
    </>
    if (operation.code === 'export') {
      const error = fieldDiagnostic(errors, 'format')
      return <>
        <Field id={`${filterHelpId}-format`} label="Output format" error={error}>
          <FieldSelect id={`${filterHelpId}-format`} describedBy={error ? `${filterHelpId}-format-error` : undefined} label="Output format" invalid={Boolean(error)} variant="editor" disabled={disabled} value={asFieldValue(parameters.format)}
            onChange={value => update('format', value)} options={imageFormatOptions(operation).map(format => ({value:format,label:format}))} />
        </Field>
        {parameters.format === 'JPEG' && textInput('Quality', 'quality')}
        <p className="muted">JPEG requires quality 1–100 and at most 65,500 px per side. PNG is lossless.</p>
      </>
    }
    return <p className="muted">This image operation cannot be edited.</p>
  }
  switch (operation?.code) {
    case 'validate': {
      const error = fieldDiagnostic(errors, 'required_columns')
      return (
        <Field id={`${filterHelpId}-columns`} label="Required columns (comma-separated)" error={error}>
          <input
            id={`${filterHelpId}-columns`}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${filterHelpId}-columns-error` : undefined}
            disabled={disabled}
            value={Array.isArray(parameters.required_columns) ? parameters.required_columns.join(',') : ''}
            onChange={(event) => update('required_columns', event.target.value.split(','))}
          />
        </Field>
      )
    }
    case 'filter': {
      const operatorError = fieldDiagnostic(errors, 'operator')
      const valueError = fieldDiagnostic(errors, 'value')
      const operatorLabels: Record<string, { symbol: string; label: string }> = {
        GT: { symbol: '>', label: 'Greater than' },
        LT: { symbol: '<', label: 'Less than' },
        EQ: { symbol: '=', label: 'Equal to' },
      }
      return (
        <>
          <div className="wf-filter-fields" role="group" aria-label="Filter parameters" aria-describedby={filterHelpId} title="Keeps matching rows. No matches produce a valid empty result.">
          {textInput('Column', 'column')}
          <Field id={`${filterHelpId}-operator`} label="Operator" error={operatorError}>
            <FieldSelect id={`${filterHelpId}-operator`} describedBy={operatorError ? `${filterHelpId}-operator-error` : undefined} label="Operator" invalid={Boolean(operatorError)} variant="editor" disabled={disabled}
              value={asFieldValue(parameters.operator)} onChange={value => update('operator', value)}
              options={comparisonOptions(operation).map(option => ({value:option,label:operatorLabels[option]?.symbol??option,ariaLabel:operatorLabels[option]?.label??option}))} />
          </Field>
          <Field id={`${filterHelpId}-value`} label="Value" error={valueError}>
            <input
              id={`${filterHelpId}-value`}
              inputMode="decimal"
              aria-invalid={Boolean(valueError)}
              aria-describedby={valueError ? `${filterHelpId}-value-error` : undefined}
              disabled={disabled}
              value={asFieldValue(parameters.value)}
              onChange={(event) => update('value', event.target.value)}
            />
          </Field>
          </div>
          <p id={filterHelpId} className="wf-sr wf-filter-help">Keeps matching rows. No matches produce a valid empty result.</p>
        </>
      )
    }
    case 'transform':
      return <>{textInput('Source column', 'source')}{textInput('New column name', 'target')}</>
    case 'export': {
      const error = fieldDiagnostic(errors, 'delimiter')
      const delimiterLabels: Record<string, string> = { ',': 'Comma (,)', ';': 'Semicolon (;)' }
      return (
        <Field id={`${filterHelpId}-delimiter`} label="Delimiter" error={error}>
          <FieldSelect id={`${filterHelpId}-delimiter`} describedBy={error ? `${filterHelpId}-delimiter-error` : undefined} label="Delimiter" invalid={Boolean(error)} variant="editor" disabled={disabled}
            value={asFieldValue(parameters.delimiter)} onChange={value => update('delimiter', value)}
            options={delimiterOptions(operation).map(option=>({value:option,label:delimiterLabels[option]??option}))} />
        </Field>
      )
    }
    default:
      return <p className="muted">This operation cannot be edited in the CSV editor.</p>
  }
}
