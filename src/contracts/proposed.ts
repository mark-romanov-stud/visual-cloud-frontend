import type { RunSnapshotResponse } from './runs';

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
