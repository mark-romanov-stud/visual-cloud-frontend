import './presentation.css';
import type { RunSnapshot } from './model';

const statusNames: Record<string, string> = {
  ACCEPTED: 'Accepted',
  PENDING: 'Pending',
  QUEUED: 'Queued',
  RUNNING: 'Running',
  SUCCEEDED: 'Succeeded',
  FAILED: 'Failed',
  SKIPPED: 'Skipped',
  CANCELLED: 'Cancelled',
  CANCELLING: 'Cancelling',
};

const statusMarks: Record<string, string> = {
  ACCEPTED: '◷',
  PENDING: '○',
  QUEUED: '◷',
  RUNNING: '↻',
  SUCCEEDED: '✓',
  FAILED: '!',
  SKIPPED: '–',
  CANCELLED: '×',
  CANCELLING: '↻',
};

const priorities: Record<string, string> = {
  BALANCED: 'Balanced',
  FASTEST: 'Fastest predicted',
  CHEAPEST: 'Cheapest predicted',
};

const environmentNames: Record<string, string> = {
  WORKER: 'Persistent worker',
  LAMBDA: 'AWS Lambda',
  FARGATE: 'ECS Fargate',
};

// Preserve the server's diagnostic code while making its meaning accessible.
export function RunReason({ value }: { value: string | null | undefined }) {
  if (!value) return null;
  let explanation: string | undefined;
  switch (value) {
    case 'RUN_CANCELLED':
      explanation = 'The run was cancelled.';
      break;
    case 'PREVIOUS_BLOCK_FAILED':
      explanation = 'An earlier block failed, so this block did not run.';
      break;
    case 'LOCAL_EXECUTION':
      explanation = 'Local execution; modeled AWS cost is unavailable.';
      break;
  }
  return <>{explanation && <>{explanation} </>}<span>{value}</span></>;
}

export function statusName(status: string) {
  return statusNames[status] ?? status;
}

export function RunStatus({ value, completedLabel = false }: { value: string; completedLabel?: boolean }) {
  return <span className={`run-status run-status--${value.toLowerCase()}`}>
    <span aria-hidden="true">{statusMarks[value] ?? '•'}</span>
    <span>{completedLabel && value === "SUCCEEDED" ? "Completed" : statusName(value)}</span>
  </span>;
}

export function readablePriority(value: string) {
  return priorities[value] ?? value;
}

export function readableEnvironment(value: string) {
  return environmentNames[value] ?? value;
}

export function dateLabel(value: string | null) {
  return value === null ? 'No data' : new Intl.DateTimeFormat('en', {
    dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(value));
}

export function durationLabel(milliseconds: number | null) {
  return milliseconds === null ? 'No data' : `${(milliseconds / 1000).toLocaleString('en', { maximumFractionDigits: 3 })} s`;
}

export function sizeLabel(bytes: number | null) {
  if (bytes === null) return 'Size unavailable';
  if (bytes >= 2 ** 20) return `${(bytes / 2 ** 20).toFixed(1)} MiB`;
  if (bytes >= 2 ** 10) return `${(bytes / 2 ** 10).toFixed(1)} KiB`;
  return `${bytes} B`;
}

export function costLabel(value: string | null, currency?: string) {
  if (value === null || !currency) return 'No data';
  return `${value.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '.00')} ${currency}`;
}

// Only a single saved path has a reliable sequential step number.
export function orderedRunNodeIds(snapshot: RunSnapshot): string[] | null {
  const { nodes, edges } = snapshot.workflow;
  if (!nodes.length || edges.length !== nodes.length - 1) return null;
  const inbound = new Set(edges.map(edge => edge.target));
  const roots = nodes.filter(node => !inbound.has(node.id));
  if (roots.length !== 1) return null;
  const ordered: string[] = [];
  let current: string | undefined = roots[0].id;
  while (current && !ordered.includes(current)) {
    ordered.push(current);
    const outgoing = edges.filter(edge => edge.source === current);
    current = outgoing.length === 1 ? outgoing[0].target : undefined;
  }
  return ordered.length === nodes.length ? ordered : null;
}
