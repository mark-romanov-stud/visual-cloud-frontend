# Public API boundaries

The shared wire contract is in [src/contracts](../src/contracts/README.md). The original CSV baseline is backend `46a6bd5` and executors `5d9165a`; the 25 December 2026 staging handoff pins backend `b13609143655a5a4d33ac516afe733ab2e7ea64d` and executors `c5c4739947c3918f34f1bb3a89b83b8b752aa2b1`. All public browser routes use `/api/v1`. The client validates unknown JSON and preserves snake_case wire fields, separate camelCase UI models, nullable metrics, and opaque cursors.

| Service | Public operations used |
|---|---|
| Auth | POST /auth/login, GET /auth/session, POST /auth/logout |
| Workflows | GET /operations (defaults to CSV), GET /operations?input_kind=IMAGE, GET /workflows, GET /workflows/:id, GET /workflow-versions/:id, POST /workflows, POST /workflows/:id/versions, GET /workflow-saves/:key |
| Uploads | POST /uploads, GET /uploads/:id, GET /uploads/by-request/:key, GET /uploads/:id/download |
| Runs | POST /workflow-versions/:id/forecasts, POST /runs, GET /workflow-versions/:id/runs/by-request/:key, GET /runs/:id, GET /runs/:id/events, GET /runs/:runId/nodes/:nodeId |

The browser uses cookie credentials; recover ambiguous Save, Upload and Run by idempotency key before resubmitting. Public APIs enforce owner scope; internal service routes and credentials never enter the frontend. Errors include safe code, message, field errors and correlation ID. SSE reconciles snapshots by monotonically increasing revision and closes on route/session change.

The connected API supports sequential CSV workflows and IMAGE when the current session advertises valid image formats and supported limits. The client fetches the IMAGE catalogue, identifies operations by version UUID and distinguishes the shared `export` code by input kind. Resize accepts integer width and height bounds; JPEG export requires quality and PNG export omits it. The input uploader accepts server-confirmed static PNG or JPEG with validated dimensions and pixels, and shows server metadata in launch, run and attachment views. A saved graph's first operation determines compatible input. Server-provided eligibility and accounting scope govern forecasts. Older CSV snapshots and absent historical image metadata remain readable.

Research in HTTP mode uses the checked-in published aggregate exports, not a live Research endpoint; no synthetic individual runs are mixed into those measurements. Historical CSV/IMAGE modeled costs and the final full-cost B1 result are separated. History, cancel, registration and workflow management remain mock/demo-gated until their live contracts are implemented. The separate demo branch provides browser-only execution of its own mock routes. Proposed contracts in `src/contracts/proposed.ts` are not live endpoints. JSON and HTTP operation previews do not establish connected execution support.
