import type { Operation } from '../api'

/** Present only supported catalog entries in the design's operation order. */
const order = ['filter', 'transform', 'validate', 'resize', 'export']
export function catalogInDisplayOrder(operations: readonly Operation[]) {
  const rank = (code: string) => {
    const index = order.indexOf(code)
    return index < 0 ? order.length : index
  }
  return [...operations].sort((a, b) => rank(a.code) - rank(b.code))
}
