# Public browser contracts

The types in this directory mirror the public HTTP DTOs and RTOs in `visual-cloud-backend` revision `46a6bd587f4a671bfb4e5eae14da12e6a60ec5c3`. The corresponding `visual-cloud-executors` revision is `5d9165a4f541baf95a5272fd47cd4b109c1c9858`. Executor and service-to-service interfaces stay outside the browser contract.

| Module | Source paths inside the backend |
| --- | --- |
| `http.ts` | `apps/auth/src/domain/auth/contracts/rto/session.rto.ts`, `apps/auth/src/domain/auth/constants/session-capabilities.constants.ts`, `libs/shared/src/contracts/user-profile.ts`, `libs/bootstrap/src/http.ts`, `apps/workflows/src/domain/workflow/controllers/workflows.controller.ts` |
| `workflows.ts` | `apps/workflows/src/domain/workflow/contracts/` (`dto/workflow.dto.ts`, `rto/workflow.rto.ts`, `workflow.types.ts`) and `controllers/workflows.controller.ts` in the same domain |
| `runs.ts` | `apps/uploads/src/domain/upload/contracts/` (`dto/upload.dto.ts`, `rto/upload.rto.ts`), `apps/runs/src/domain/run/contracts/` (public DTO/RTO files, status, snapshot and operation schemas), `apps/runs/src/domain/run/helpers/map-upload-snapshot-to-upload-rto.helper.ts`, `apps/runs/src/domain/run/controllers/run-events-stream.ts`, `apps/runs/src/domain/selection/contracts/selection.types.ts` |
| `proposed.ts` | Demonstration extension types and the mock adapter |

The service DTO/RTO source supplies the payload types where the API's Swagger document does not expose a complete schema. To refresh, use `git -C ../visual-cloud-backend show <revision>:<path>` from `frontend/`, compare the Swagger paths if the services are already running, and update the contract and provenance together.

Runtime decoders still validate the JSON fields consumed by the UI. These TypeScript types capture wire shapes, while constraints such as UUIDs, size bounds and nonnegative snapshot revisions remain in the backend schemas. SSE carries a full snapshot in both `run_snapshot` and `resync` with the decimal revision as its event ID. The stream resumes from `Last-Event-ID` or `after_revision`, with the header taking precedence. The pending retry in a snapshot is a delivery retry.

`DataKind` covers CSV, JSON and IMAGE for operation metadata. The BE-11 CSV shapes remain supported; the BE-12/BE-13 staging extension additionally consumes the IMAGE session capabilities, Resize/Export catalogue and image upload metadata, confirmed by the integration handoff and current backend revision `b13609143655a5a4d33ac516afe733ab2e7ea64d`. `capabilities.ts` decodes the available input kinds and limits (defaults to CSV for legacy sessions). Worker candidate capacity evidence is optional. Public browser support for JSON remains unchanged. BE-14.10 exposes CANCELLED as a public terminal run, node and attempt status. The per-run `can_cancel` capability governs the connected cancellation command; the demo command remains separate.

The December 26 staging registration handoff adds the public `GET /auth/registration` availability and `POST /auth/register` request in `http.ts`. The guest flag is authoritative, independent of signed-in session capabilities. Registration returns 204 with no session; login remains separate. See [API boundaries](../../docs/API.md).
