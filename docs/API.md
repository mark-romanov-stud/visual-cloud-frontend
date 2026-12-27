# Public API boundaries

The shared wire contract is in [src/contracts](../src/contracts/README.md). The original CSV baseline is backend `46a6bd5` and executors `5d9165a`; the 25 December 2026 staging handoff pins backend `b13609143655a5a4d33ac516afe733ab2e7ea64d` and executors `c5c4739947c3918f34f1bb3a89b83b8b752aa2b1`. All public browser routes use `/api/v1`. The client validates unknown JSON and preserves snake_case wire fields, separate camelCase UI models, nullable metrics, and opaque cursors.

| Service | Public operations used |
|---|---|
| Auth | POST /auth/login, GET /auth/session, POST /auth/logout, GET /auth/registration, POST /auth/register |
| Workflows | GET /operations (defaults to CSV), GET /operations?input_kind=IMAGE, GET /workflows, GET /workflows/:id, GET /workflow-versions/:id, POST /workflows, POST /workflows/:id/versions, GET /workflow-saves/:key |
| Uploads | POST /uploads, GET /uploads/:id, GET /uploads/by-request/:key, GET /uploads/:id/download |
| Runs | POST /workflow-versions/:id/forecasts, POST /runs, GET /workflow-versions/:id/runs/by-request/:key, GET /runs/:id, GET /runs/:id/events, GET /runs/:runId/nodes/:nodeId |

The browser uses cookie credentials; recover ambiguous Save, Upload and Run by idempotency key before resubmitting. Public APIs enforce owner scope; internal service routes and credentials never enter the frontend. Errors include safe code, message, field errors and correlation ID. SSE reconciles snapshots by monotonically increasing revision and closes on route/session change.

The connected API supports sequential CSV workflows and IMAGE when the current session advertises valid image formats and supported limits. The client fetches the IMAGE catalogue, identifies operations by version UUID and distinguishes the shared `export` code by input kind. Resize accepts integer width and height bounds; JPEG export requires quality and PNG export omits it. The input uploader accepts server-confirmed static PNG or JPEG with validated dimensions and pixels, and shows server metadata in launch, run and attachment views. A saved graph's first operation determines compatible input. Server-provided eligibility and accounting scope govern forecasts. Older CSV snapshots and absent historical image metadata remain readable.

Research in HTTP mode uses the checked-in published aggregate exports, not a live Research endpoint; no synthetic individual runs are mixed into those measurements. Historical CSV/IMAGE modeled costs and the final full-cost B1 result are separated. History, cancel and workflow management remain mock/demo-gated until their live contracts are implemented. Connected registration is independently gated by the public `GET /auth/registration` flag; login remains available when the flag is disabled, missing or unavailable. The separate demo branch provides browser-only execution of its own mock routes. Proposed contracts in `src/contracts/proposed.ts` are not live endpoints. JSON and HTTP operation previews do not establish connected execution support.

## Connected self-registration (26 December 2026)

`GET /auth/registration` returns `{ "enabled": true }` on staging. Guests may open `/register` only while the flag is enabled. `POST /auth/register` sends only normalized email, normalized username and password. Username is 3–32 ASCII letters/digits/dot/hyphen/underscore, starting with a letter or digit; password requires at least 15 characters. Confirmation is client-only. The response is 204 without a session: users must sign in separately. No invitation code or email-confirmation flow is required. Invalid fields (400), unavailable registration (409), rate limiting (429 with `Retry-After`) and origin rejection (403) have safe user-facing messages; no automatic registration retry is made. The connected build uses same-origin requests, with the local staging Vite proxy for development. The separate demo remains unchanged.

## Workflow library metadata (BE-14.1–2)

The expanded `GET /workflows` list on staging adds `input_kind` (`CSV`, `IMAGE` or `null`), `node_count` (0–30), and `operation_codes` in execution order; duplicate codes are meaningful. A missing summary indicates a legacy response, whereas `latest_version: null` with an explicit empty summary indicates a workflow without a published version. The detail endpoint keeps its previous DTO. The list does not fetch individual graphs.

Search is a literal case-insensitive substring (`q`, trimmed, up to 120 characters); supported sort values are `created_asc`, `created_desc` (default), `name_asc`, `name_desc`, `steps_asc`, and `steps_desc`. The server query controls appear after an expanded nonempty list confirms support. A legacy response retains the ordinary list without advertising server search. The client treats `next_cursor` as opaque, retains the exact query when loading the next page, discards superseded requests, and restarts the same query without its cursor on `400 INVALID_REQUEST`. No server search is simulated by filtering just the loaded page. Mock-only management remains unchanged.

Contract source: [BE-14 backend API](https://github.com/andreikanavalausdc/visual-cloud-backend/blob/b25948fbe9bcec9faac7cba49dcd569ea33956c8/docs/api.md#listing-workflows). Test the legacy, expanded, pagination, stale-response, and invalid-cursor paths using `tests/contracts/workflow-library.test.mjs` and `tests/workflow-library-be14.test.mjs`. Actual staging browser acceptance must use the connected staging proxy and an authorized test account.
