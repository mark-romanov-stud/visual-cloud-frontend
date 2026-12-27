# Public API boundaries

The shared wire contract is in [src/contracts](../src/contracts/README.md). The original CSV baseline is backend `46a6bd5` and executors `5d9165a`; the 25 December 2026 staging handoff pins backend `b13609143655a5a4d33ac516afe733ab2e7ea64d` and executors `c5c4739947c3918f34f1bb3a89b83b8b752aa2b1`. All public browser routes use `/api/v1`. The client validates unknown JSON and preserves snake_case wire fields, separate camelCase UI models, nullable metrics, and opaque cursors.

| Service | Public operations used |
|---|---|
| Auth | POST /auth/login, GET /auth/session, POST /auth/logout, GET /auth/registration, POST /auth/register, POST /auth/email-verification/resend, POST /auth/email-verification/confirm, GET /auth/password-reset, POST /auth/password-reset/request, POST /auth/password-reset/confirm |
| Workflows | GET /operations (defaults to CSV), GET /operations?input_kind=IMAGE, GET /workflows, GET /workflows/:id, GET /workflow-versions/:id, POST /workflows, POST /workflows/:id/versions, GET /workflow-saves/:key |
| Uploads | POST /uploads, GET /uploads/:id, GET /uploads/by-request/:key, GET /uploads/:id/download |
| Runs | POST /workflow-versions/:id/forecasts, POST /runs, GET /workflow-versions/:id/runs/by-request/:key, GET /runs/:id, GET /runs/:id/events, GET /runs/:runId/nodes/:nodeId |

The browser uses cookie credentials; recover ambiguous Save, Upload and Run by idempotency key before resubmitting. Public APIs enforce owner scope; internal service routes and credentials never enter the frontend. Errors include safe code, message, field errors and correlation ID. SSE reconciles snapshots by monotonically increasing revision and closes on route/session change.

The connected API supports sequential CSV workflows and IMAGE when the current session advertises valid image formats and supported limits. The client fetches the IMAGE catalogue, identifies operations by version UUID and distinguishes the shared `export` code by input kind. Resize accepts integer width and height bounds; JPEG export requires quality and PNG export omits it. The input uploader accepts server-confirmed static PNG or JPEG with validated dimensions and pixels, and shows server metadata in launch, run and attachment views. A saved graph's first operation determines compatible input. Server-provided eligibility and accounting scope govern forecasts. Older CSV snapshots and absent historical image metadata remain readable.

Research in HTTP mode uses the checked-in published aggregate exports, not a live Research endpoint; no synthetic individual runs are mixed into those measurements. Historical CSV/IMAGE modeled costs and the final full-cost B1 result are separated. History, cancel and workflow management remain mock/demo-gated until their live contracts are implemented. Connected registration is independently gated by the public `GET /auth/registration` flag; login remains available when the flag is disabled, missing or unavailable. The separate demo branch provides browser-only execution of its own mock routes. Proposed contracts in `src/contracts/proposed.ts` are not live endpoints. JSON and HTTP operation previews do not establish connected execution support.

## Connected authentication and email links (BE-14.8/9)

On the 27 December v2 staging contract, email verification is required for all accounts. Registration and password reset availability are independent public flags. Guests may open `/register` while `GET /auth/registration` reports enabled. The registration request contains only normalized email, normalized username and the original password. Username is 3–32 ASCII letters/digits/dot/hyphen/underscore, starting with a letter or digit. New passwords require at least 15 Unicode code points and at most 1024 UTF-16 code units; confirmation stays client-only and passwords are not trimmed. A 204 registration creates no session and opens the check-email screen. The exact login error `403 EMAIL_VERIFICATION_REQUIRED` opens that screen even when registration is disabled.

- `POST /auth/email-verification/resend` sends `{email}`; `POST /auth/email-verification/confirm` sends `{token}`. Both expect 204. The public `/verify-email` route consumes the fragment in memory and requires an explicit confirmation.
- `GET /auth/password-reset` gates the sign-in reset link. `POST /auth/password-reset/request` sends `{email}`; `POST /auth/password-reset/confirm` sends only `{token,new_password}`. Both expect 204. The public `/reset-password` route remains available independently of requesting new mail. A successful reset discards the token and revalidates session state across tabs; other accounts are not automatically signed out.
- Request responses are intentionally neutral. A 204 is not evidence that an email arrived. A 429 uses Retry-After or a 60-second default; new email requests have a 60-second cooldown following acceptance. Expired and used links lead to an explicit new request. No automatic mutation retries are made. The connected build and staging proxy use same-origin requests. The separate demo remains unchanged.

Frontend fixture tests simulate email endpoints without sending emails. Real delivery and actual token redemption require a dedicated SES-approved test address and the public frontend deployment at `/verify-email` and `/reset-password`, replacing the staging proxy's temporary pages. The existing-account staging smoke intentionally blocks mail mutations; full cross-device verification/reset remains a joint acceptance step.

## Workflow library metadata (BE-14.1–2)

The expanded `GET /workflows` list on staging adds `input_kind` (`CSV`, `IMAGE` or `null`), `node_count` (0–30), and `operation_codes` in execution order; duplicate codes are meaningful. A missing summary indicates a legacy response, whereas `latest_version: null` with an explicit empty summary indicates a workflow without a published version. The detail endpoint keeps its previous DTO. The list does not fetch individual graphs.

Search is a literal case-insensitive substring (`q`, trimmed, up to 120 characters); supported sort values are `created_asc`, `created_desc` (default), `name_asc`, `name_desc`, `steps_asc`, and `steps_desc`. The server query controls appear after an expanded nonempty list confirms support. A legacy response retains the ordinary list without advertising server search. The client treats `next_cursor` as opaque, retains the exact query when loading the next page, discards superseded requests, and restarts the same query without its cursor on `400 INVALID_REQUEST`. No server search is simulated by filtering just the loaded page. Mock-only management remains unchanged.

Contract source: [BE-14 backend API](https://github.com/andreikanavalausdc/visual-cloud-backend/blob/b25948fbe9bcec9faac7cba49dcd569ea33956c8/docs/api.md#listing-workflows). Test the legacy, expanded, pagination, stale-response, and invalid-cursor paths using `tests/contracts/workflow-library.test.mjs` and `tests/workflow-library-be14.test.mjs`. Actual staging browser acceptance must use the connected staging proxy and an authorized test account.

### INT-01 frontend confirmation (27 December 2026)

The BE-14 contract is from backend PR #1 (main `b25948f`; the handoff
identifies the staging Workflows service as `b303e9a`). The reference
Orders example in `be14/workflows.json` has `input_kind: "CSV"`,
`node_count: 4`, `operation_codes: ["validate","filter","filter","export"]`
and a published version. Both repeated filters are preserved. Empty has
a null version/kind and zero steps; missing summary fields on a legacy
response are not equivalent to Empty. The published sample pages contain
50+12 legacy and 50+8 queried items; clients must use fresh server cursors.

The frontend confirms the submitted field names, all six sort values,
version-null handling, literal query and opaque cursor behavior, supported
by local contract/browser tests and a real staging owner list/search/sort
smoke. Joint PR sign-off and live multi-page acceptance are still open.

| Open API decision | Owner | Connected UI rule |
|---|---|---|
| BE-14.3 pins | Backend | Pinned is unavailable until persisted owner-scoped pins and a query-independent list exist. |
| BE-14.4 workflow metadata/copy/archive/restore | Backend | No connected rename/copy/archive mutation; semantics and idempotency remain to agree. |
| BE-14.5 profile | Backend | Session identity is read-only; no fabricated display name/color update. |
| BE-14.6 recommendation | Backend + frontend | Actual allowed forecasts remain authoritative; no recommended mode until DTO and decision criteria are agreed. |
| BE-14.7 preview | Backend + frontend | Existing authorized download remains; preview limits/content rules still require agreement. |
| BE-14.8/9 mail | Backend + frontend | Public pages and request flows implemented; real delivery, token redemption and public routes require joint SES and deployment acceptance. |
| BE-14.10 cancel | Backend + executors | No cancel control with false `can_cancel`; server terminal status wins. |
