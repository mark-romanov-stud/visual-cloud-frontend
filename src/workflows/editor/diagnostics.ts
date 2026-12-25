import { ApiError } from '../../api'
import type { Block, Diagnostic } from '../graph'

export function diagnosticNode(error: Diagnostic, nodes: Block[]) {
  const index = /^graph\.nodes\[(\d+)\]/.exec(error.path)?.[1]
  return error.node_client_id ?? (index === undefined ? undefined : nodes[Number(index)]?.id)
}

export function fieldDiagnostic(errors: Diagnostic[], suffix: string) {
  return errors.find((item) => item.path === suffix || item.path.endsWith(`.${suffix}`))?.message
}

export function errorText(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'This workflow is unavailable.'
    return error.message || fallback
  }
  return fallback
}

export function isUnknownOutcome(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status === 0 || error.status === 408 || error.status >= 500
}
