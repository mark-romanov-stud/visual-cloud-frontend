import type { Alternative, Priority } from './api';

export type ForecastRecommendation =
  | { recommendedPriority: Priority; recommendationReason: string }
  | { recommendedPriority: null; recommendationReason: null };

function noRecommendation(): ForecastRecommendation {
  return { recommendedPriority: null, recommendationReason: null };
}

/** Compare already-decoded nonnegative decimals without display rounding. */
function compareDecimal(left: string, right: string): number {
  const [leftWhole, leftFraction = ''] = left.split('.');
  const [rightWhole, rightFraction = ''] = right.split('.');
  const a = leftWhole.replace(/^0+(?=\d)/, '');
  const b = rightWhole.replace(/^0+(?=\d)/, '');
  if (a.length !== b.length) return a.length - b.length;
  if (a !== b) return a < b ? -1 : 1;
  const scale = Math.max(leftFraction.length, rightFraction.length);
  const x = leftFraction.padEnd(scale, '0');
  const y = rightFraction.padEnd(scale, '0');
  return x === y ? 0 : x < y ? -1 : 1;
}

/** Never choose or manufacture an advisory. Only accept the server's claim
 * when the current alternatives support its unique joint cost/time minimum. */
export function readRecommendation(
  priority: unknown, reason: unknown, alternatives: readonly Alternative[],
): ForecastRecommendation {
  if (typeof reason !== 'string' || reason.trim().length === 0) return noRecommendation();
  const allowed = alternatives.filter(item => item.allowed);
  const recommended = allowed.find(item => item.priority === priority);
  if (allowed.length < 2 || !recommended || recommended.cost === null || recommended.duration === null)
    return noRecommendation();

  for (const item of allowed) {
    if (item.cost === null || item.duration === null || item.reason !== null
        || (item.evidence !== 'MEASURED' && item.evidence !== 'LIMITED')) return noRecommendation();
    const costComparison = compareDecimal(recommended.cost, item.cost);
    if (costComparison > 0 || recommended.duration > item.duration
        || (item !== recommended && costComparison === 0 && recommended.duration === item.duration))
      return noRecommendation();
  }
  return { recommendedPriority: recommended.priority, recommendationReason: reason };
}
