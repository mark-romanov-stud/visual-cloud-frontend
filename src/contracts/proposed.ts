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

// The demo may allow disabling the run-again command independently of the
// connected API. Cancellation statuses themselves use the public contract.
export type MockRunSnapshot = Omit<RunSnapshotResponse, 'capabilities'> & {
  capabilities: { can_cancel: boolean; can_run_again: boolean };
};
