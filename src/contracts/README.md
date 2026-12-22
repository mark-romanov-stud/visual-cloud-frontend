# Public browser contracts

The types in this directory mirror the public HTTP DTOs and RTOs in `visual-cloud-backend` revision `46a6bd587f4a671bfb4e5eae14da12e6a60ec5c3`, from the 16 December handoff. The corresponding `visual-cloud-executors` revision is `5d9165a4f541baf95a5272fd47cd4b109c1c9858`. Executor and service-to-service interfaces stay outside the browser contract.

| Module | Source paths inside the backend |
| --- | --- |
| `http.ts` | `apps/auth/src/domain/auth/contracts/rto/session.rto.ts`, `apps/auth/src/domain/auth/constants/session-capabilities.constants.ts`, `libs/shared/src/contracts/user-profile.ts`, `libs/bootstrap/src/http.ts`, `apps/workflows/src/domain/workflow/controllers/workflows.controller.ts` |
| `workflows.ts` | `apps/workflows/src/domain/workflow/contracts/` (`dto/workflow.dto.ts`, `rto/workflow.rto.ts`, `workflow.types.ts`) and `controllers/workflows.controller.ts` in the same domain |
| `runs.ts` | `apps/uploads/src/domain/upload/contracts/` (`dto/upload.dto.ts`, `rto/upload.rto.ts`), `apps/runs/src/domain/run/contracts/` (public DTO/RTO files, status, snapshot and operation schemas), `apps/runs/src/domain/run/helpers/map-upload-snapshot-to-upload-rto.helper.ts`, `apps/runs/src/domain/run/controllers/run-events-stream.ts`, `apps/runs/src/domain/selection/contracts/selection.types.ts` |
| `proposed.ts` | Existing cancellation demo fixtures and adapter in `frontend/mock/` |

The running localhost services on ports 3000, 3002, 3003 and 3004 served `/swagger/json` with 3, 6, 4 and 6 paths respectively and no `components.schemas` entries. The committed DTO/RTO source supplies the payload types. To refresh, use `git -C ../visual-cloud-backend show <revision>:<path>` from `frontend/`, compare the Swagger paths if the services are already running, and update the contract and provenance together.

Runtime decoders still validate the JSON fields consumed by the UI. These TypeScript types capture wire shapes, while constraints such as UUIDs, size bounds and nonnegative snapshot revisions remain in the backend schemas. SSE carries a full snapshot in both `run_snapshot` and `resync` with the decimal revision as its event ID. The stream resumes from `Last-Event-ID` or `after_revision`, with the header taking precedence. The pending retry in a snapshot is a delivery retry.

`DataKind` covers CSV, JSON and IMAGE for operation metadata. This revision accepts CSV on public upload and advertises only CSV. The demo cancellation extension is separate from the public run statuses and capabilities.
