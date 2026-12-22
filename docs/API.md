# Public API boundaries

The shared wire contract is in [src/contracts](../src/contracts/README.md). The verified CSV baseline is [backend 46a6bd5](https://github.com/andreikanavalausdc/visual-cloud-backend/tree/46a6bd5) and [executors 5d9165a](https://github.com/andreikanavalausdc/visual-cloud-executors/tree/5d9165a). All public browser routes use `/api/v1`. The client validates unknown JSON and preserves snake_case wire fields, separate camelCase UI models, nullable metrics, and opaque cursors.

| Service | Public operations used |
|---|---|
| Auth | POST /auth/login, GET /auth/session, POST /auth/logout |
| Workflows | GET /operations, GET /workflows, GET /workflows/:id, GET /workflow-versions/:id, POST /workflows, POST /workflows/:id/versions, GET /workflow-saves/:key |
| Uploads | POST /uploads, GET /uploads/:id, GET /uploads/by-request/:key, GET /uploads/:id/download |
| Runs | POST /workflow-versions/:id/forecasts, POST /runs, GET /workflow-versions/:id/runs/by-request/:key, GET /runs/:id, GET /runs/:id/events, GET /runs/:runId/nodes/:nodeId |

The browser uses cookie credentials; recover ambiguous Save, Upload and Run by idempotency key before resubmitting. Public APIs enforce owner scope; internal service routes and credentials never enter the frontend. Errors include safe code, message, field errors and correlation ID. SSE reconciles snapshots by monotonically increasing revision and closes on route/session change.

The established API supports CSV and sequential graphs. The UI demos for unavailable capabilities are explicitly mock-gated: Research (static BE-11 plus synthetic details), history, cancel, registration and workflow management. Proposed contracts in `src/contracts/proposed.ts` are not live endpoints. IMAGE/BE-13 is deferred, even though a newer BE-12 backend branch exists.
