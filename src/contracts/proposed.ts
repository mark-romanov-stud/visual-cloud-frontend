import type { CursorPage } from './http';
import type { AcceptedRunResponse, RunSnapshotResponse, RuntimeEnvironment } from './runs';
import type { VersionSummary } from './workflows';

/** December 16 draft §9 and S07 fixture. The public API has no history list yet. */
export type DraftResultAvailability = 'AVAILABLE' | 'PARTIAL' | 'UNAVAILABLE' | 'NOT_READY';

type DraftHistoryItem = Pick<AcceptedRunResponse, 'run_id' | 'accepted_at' | 'status' | 'priority'> & {
  finished_at: RunSnapshotResponse['run']['finished_at'];
  workflow_version: Pick<VersionSummary, 'id' | 'version'>;
  selected_environments: RuntimeEnvironment[];
  result_availability: DraftResultAvailability;
};

export type DraftHistoryPage = CursorPage<DraftHistoryItem>;

/** S08 form field identities, with no registration request or response contract. */
export type RegistrationLayoutField = 'email' | 'username' | 'password' | 'confirm_password';

/** Local demo commands implemented only by the mock adapter. */
export type MockWorkflowCommand = 'rename' | 'archive';
export type MockWorkflowPayload = { name: string } | { name?: never };

/** Mock-only extension for the existing cancellation demo. */
export const mockCancelledStatus = 'CANCELLED';

export type MockRunSnapshot = Omit<RunSnapshotResponse, 'run' | 'nodes' | 'capabilities'> & {
  run: Omit<RunSnapshotResponse['run'], 'status' | 'cancel_requested_at'> & {
    status: RunSnapshotResponse['run']['status'] | typeof mockCancelledStatus;
    cancel_requested_at: string | null;
  };
  nodes: (Omit<RunSnapshotResponse['nodes'][number], 'status'> & {
    status: RunSnapshotResponse['nodes'][number]['status'] | typeof mockCancelledStatus;
  })[];
  capabilities: { can_cancel: boolean; can_run_again: boolean };
};
