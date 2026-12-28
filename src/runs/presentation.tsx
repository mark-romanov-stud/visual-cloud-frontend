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

export function statusName(status: string) {
  return statusNames[status] ?? status;
}

export function RunStatus({ value }: { value: string }) {
  return <span className={`run-status run-status--${value.toLowerCase()}`}>
    <span aria-hidden="true">{statusMarks[value] ?? '•'}</span>
    <span>{statusName(value)}</span>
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
