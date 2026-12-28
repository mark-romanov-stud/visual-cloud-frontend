import type { ReactNode } from 'react'
import { comparisonOptions, delimiterOptions, imageFormatOptions, type Block, type Diagnostic } from '../graph'
import { fieldDiagnostic } from './diagnostics'

function asFieldValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="wf-field">
      <span>{label}</span>
      {children}
      {error && <small className="wf-field-error">{error}</small>}
    </label>
  )
}

export function BlockParameters({ node, update, errors, disabled }: {
  node: Block
  update: (key: string, value: unknown) => void
  errors: Diagnostic[]
  disabled: boolean
}) {
  const { parameters, operation } = node.data
  const textInput = (label: string, field: string) => {
    const error = fieldDiagnostic(errors, field)
    return (
      <Field label={label} error={error}>
        <input
          aria-invalid={Boolean(error)}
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
        <Field label="Output format" error={error}>
          <select aria-invalid={Boolean(error)} disabled={disabled} value={asFieldValue(parameters.format)}
            onChange={(event) => update('format', event.target.value)}>
            {imageFormatOptions(operation).map(format => <option key={format} value={format}>{format}</option>)}
          </select>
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
        <Field label="Required columns (comma-separated)" error={error}>
          <input
            aria-invalid={Boolean(error)}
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
          <div className="wf-filter-fields">
          {textInput('Column', 'column')}
          <Field label="Operator" error={operatorError}>
            <select
              aria-invalid={Boolean(operatorError)}
              disabled={disabled}
              value={asFieldValue(parameters.operator)}
              onChange={(event) => update('operator', event.target.value)}
            >
              {comparisonOptions(operation).map((option) =>
                <option key={option} value={option} aria-label={operatorLabels[option]?.label ?? option}>{operatorLabels[option]?.symbol ?? option}</option>)}
            </select>
          </Field>
          <Field label="Value" error={valueError}>
            <input
              inputMode="decimal"
              aria-invalid={Boolean(valueError)}
              disabled={disabled}
              value={asFieldValue(parameters.value)}
              onChange={(event) => update('value', event.target.value)}
            />
          </Field>
          </div>
          <p className="muted wf-filter-help">Keeps matching rows. No matches produce a valid empty result.</p>
        </>
      )
    }
    case 'transform':
      return <>{textInput('Source column', 'source')}{textInput('New column name', 'target')}</>
    case 'export': {
      const error = fieldDiagnostic(errors, 'delimiter')
      const delimiterLabels: Record<string, string> = { ',': 'Comma (,)', ';': 'Semicolon (;)' }
      return (
        <Field label="Delimiter" error={error}>
          <select
            aria-invalid={Boolean(error)}
            disabled={disabled}
            value={asFieldValue(parameters.delimiter)}
            onChange={(event) => update('delimiter', event.target.value)}
          >
            {delimiterOptions(operation).map((option) => (
              <option key={option} value={option}>{delimiterLabels[option] ?? option}</option>
            ))}
          </select>
        </Field>
      )
    }
    default:
      return <p className="muted">This operation cannot be edited in the CSV editor.</p>
  }
}
