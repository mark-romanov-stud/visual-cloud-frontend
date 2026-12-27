# FE 2.0 integration and acceptance

Reference: FE 2.0 staging handoff dated 2026-12-27. The starting revision is
`dd9117c2e66d7bd20df073c3d79e83565e5e0e93`. The connected application
uses the real same-origin API; synthetic browser scenarios do not constitute
staging acceptance.
Revision identifiers in historical evidence refer to the tested implementation
snapshots before the publication branches were reorganized. They are not
claims that every later publication snapshot has passed live staging checks.

## BE-14 workflow summaries and query (FE-2.4b)

- Handoff manifest: 33/33 SHA-256 files verified.
- Staging through the local Vite proxy: authenticated owner, nine workflow
  summaries, all six explicit sort values returned HTTP 200, search by an
  existing workflow name and sorting in the UI, then sign-out.
- No workflow, run or account was created in this smoke check.
- Synthetic browser and contract tests cover opaque pagination, literal
  server search, duplicate operation codes, stale responses, invalid cursor
  recovery and legacy responses. No per-card graph requests are needed.
- The live collection fits on one page. Cross-page search is verified by
  synthetic responses, not a live multi-page staging dataset.

## Theme foundation and connected authentication (FE-2.1 / FE-2.3a)

- Light and dark MUI palettes, shared CSS surface/semantic tokens, a theme
  preference, accessible brand symbol and keyboard-focus indicator.
- Login and registration use the redesigned centered form and preserve the
  existing availability, validation, error-handling and redirect contracts.
- Local browser fixtures verify the registration flag, invalid inputs,
  normalized request, HTTP 204, redirect, empty workspace, 400/409/429/403,
  both themes, mobile primary-button contrast and size, and persisted theme.
- Eight local screenshots cover both auth routes, two themes and widths of
  1440 and 390 CSS pixels. These depict fixture-backed UI, not staging
  deployment. New post-redesign live registration is not part of this check.
- Regression: 58/60 initially passed; two test-harness issues were corrected
  (theme provider import and cursor-restart synchronization). Related rerun:
  17/17 passed, including both previously failing tests. TypeScript, ESLint
  and the connected production build passed.

Remaining R1 work includes navigation, shared adaptive settings/step and file
components, visual library and new-workflow entry, Research, and combined
browser acceptance. No backend-dependent action is simulated in connected mode.

## Adaptive navigation (FE-2.2)

- A single navigation component moves from a desktop rail to a bottom bar
  below 690 CSS pixels. Collapsing the rail preserves active route and
  draft state; the account menu provides read-only session details and
  sign-out. Pinned is unavailable until its server contract exists.
- Playwright exercised widths 1440, 690, 689 and 390, retained the same
  unsaved draft, checked document overflow and touch targets, confirmed
  Escape restores profile trigger focus, and rechecked sign-out guards.
- Related browser regression: 22/22. The expanded overflow assertion
  also passed. TypeScript, ESLint and connected build passed.
- Full-screen editing/launch and interactive mobile editing remain R2 work.

## Workflow library and draft creation (FE-2.4a)

- Grid and list share the BE-14 query, card summary, version and action
  components. View preference is stored independently on either side of
  the 690px breakpoint.
- Workflow title opens its editor, the play button prepares its saved
  immutable version, and the action menu contains only supported actions.
  A workflow without a saved version cannot be run.
- The creation dialog requests a name and a session-supported input format.
  It seeds the existing editor route without a workflow-create request.
  The subsequent Save retains validation and idempotent recovery.
- Related browser and domain checks: 18/18, including no POST when opening
  a draft, persistence/independence of layout, current API capability gates,
  search, cursor, save, reopen and conflict recovery; 12 fixture screenshots
  capture both views and the creation dialog at desktop/mobile in both themes.
- Launch is lazy-loaded by route; the connected entry bundle is below the
  existing chunk-warning threshold without adjusting that threshold.
- The historical BE09 B2 evidence is unchanged. The redesigned action menu
  introduces one extra click to the quick-file path; the B2 harness now
  counts it. A new measurement belongs to INT-04 after the R2 UI is ready.

Combined R1 regression after the library/navigation changes: **62/62 passed**,
no skipped tests. The offline B2/NFR03 evaluator and ESLint also passed.

## Research (FE-2.9)

The two published JSON exports are identical to the new handoff and their
pinned SHA-256 checks remain intact. B1 displays the global 6/8 result
independently of the CSV/IMAGE filter. Review exposes the published workload
ratios and evidence source, not invented individual trials. Methodology and
selection-specific JSON exports are available. Historical comparison keeps
evaluation/calibration, workload and input format independent; Include
Fargate filters displayed modes and exported rows without changing the
underlying accounting or full-phase totals. Missing values are not zero.

Five related Research tests passed, including downloads checked against the
selected input, phase, workload and displayed modes; connected build, types
and ESLint passed. Eight local screenshots cover Research on desktop/mobile
in both themes. No staging Research endpoint is assumed.

## Shared UI foundation (FE-2.1 follow-up)

The ordered StepChain is shared by workflow summaries and saved-version
launch views, including duplicate operations and compact middle collapse.
FileCard contains presentation slots only and is shared by the launch input
and run artifact download components. Upload and download lifecycle,
validation and recovery remain under the existing feature controllers.
AdaptivePanel provides an anchored desktop popover or a modal dialog,
and a bottom sheet below 690 CSS pixels; callers supply content and own
its state. New workflow, account profile and B1 review use the shared panel.

25/25 related regression checks passed. The component harness verifies
the complete accessible operation sequence, duplicate codes, accessible
file actions, Escape and backdrop dismissal, focus restoration, and panel
layout at 1440, 690, 689 and 390 CSS pixels. TypeScript, ESLint and connected
build pass.

## Exact connected baseline and R1 smoke (27 December 2026)

A clean `git archive` of `dd9117c2e66d7bd20df073c3d79e83565e5e0e93`
was run using its own locked dependencies and the staging Vite proxy.
Node v24.14.1; Chromium 159.0.8154.113. The existing authorized owner
authenticated, viewed the nine-record library, opened a saved editor,
opened the immutable saved-version launch and viewed Research. Five
connected baseline screenshots were captured.

The same browser session then used the R1 worktree at `ae6deaf`.
The actual staging library loaded, grid/list and the draft creation
dialog opened, the phone library and published Research opened, and
logout returned to the redesigned login. The advertised registration
link and form opened. Library layout had no document overflow at
1440, 1024, 768, 690, 689, 375 and 320 CSS pixels. Seven R1 screenshots
were captured with account fields masked. The read-only smoke created
no accounts, workflows, files or runs. This is local connected
integration, not deployment to the public staging frontend.

## Remaining joint acceptance

- INT-01: frontend implementation and staging metadata agree with BE-14.1–2.
  Joint PR confirmation and the outstanding API decisions below remain open.
- INT-02: actual staging has nine workflows in the owner test account.
  The existing viewer test account has one workflow. Neither account has
  a next page; multi-page and literal search cases are reproduced using
  the backend's synthetic fixtures. A live second-page match and joint
  review of this R1 revision remain open. Do not fabricate 50 workflows
  just to mark this checklist complete.
- R2/R3: no new execution or account-management API is implied by the UI.
  INT-03 and INT-04 require the R2 final UI and joint evidence.


### Current R1 registration integration

A single synthetic test account was created via the connected redesigned
form: HTTP 204, no authenticated session, login HTTP 200, empty workflow
library, logout, duplicate HTTP 409. The confirmation field was not sent.
Two registration requests represented one creation and one rejected duplicate.
The existing viewer signed in and had one listed workflow with no next page.
No workflows, uploads or runs were created. Account identifiers, credentials,
cookies and personal data are omitted from this evidence. The public staging
frontend still uses `assets/index-50R1mlBh.js`; these checks use the local
R1 build with the same HTTPS API, not a deployed R1 build.

### R1 adaptive acceptance

The automated connected fixture matrix covers both themes and nine
viewport/orientation pairs (320×568, 375×667, 689×900, 690×900,
768×1024, 1024×768, 1440×900, 667×375 and 844×390).
For each pair/theme: login, registration, list, grid and Research layouts
have no document overflow (90 view checks). Essential login, registration,
navigation, search, new workflow, run, filter and export controls meet
44 CSS px on a touch-enabled context; rail versus bottom bar uses the
exact 690px breakpoint; the rail collapse animation respects reduced motion.
The isolated layout test confirms the other user does not inherit the
first user's view preference. Component tests confirm Escape/backdrop
dismissal and focus restoration. This is coverage of R1, not a claim
of comprehensive WCAG compliance or R2/R3 final acceptance.

Final combined R1 verification: **65/65** tests passed, zero skipped.
Offline B2/NFR03 evaluator: 2/2; TypeScript, ESLint and connected build passed
without warnings. The local frontend R1 implementation is complete. Joint
INT-01 and INT-02 still require PR agreement and the real multi-page dataset.

## R2 draft foundation (FE-2.5a)

The route now owns one atomic DraftState (name, input kind, nodes, edges,
saved version, selection). Order is derived from the directed chain, not
array position or visual coordinates. Appending connects the terminal block;
deleting reconnects adjacent blocks; moving a block swaps its two canvas
slots and rewrites edges while preserving IDs and parameter values. Unsupported
operations, malformed chains and the 31st block are rejected. Explicit input
format confirmation is required to clear incompatible steps; the last saved
version remains valid until a new successful Save. The existing optimistic
version check and idempotent retry/lookup flow are retained. The dirty guard
also handles browser Back/Forward through the internal history index.

The related draft model/browser tests cover first/middle/last deletion, reorder,
position collision, 30-block limit, format cancel/confirm, typed connections,
save/reopen, stale version conflict, lost save response and Escape versus
confirmed Back navigation. All targeted failures were corrected and rerun;
TypeScript and ESLint pass. No live staging data was created.

## R2 desktop editor and Launch checkpoint

FE-2.5b replaces the permanent operation palette/inspector with a focused
full-width editor route, breadcrumb and Input format/Create/Save toolbar,
right-click or keyboard-accessible catalog, and anchored operation settings.
The existing React Flow graph, draft controller, selection/validation
and recovery remain intact. Create/Save returns to the updated library;
Play prepares the immutable saved version. Global navigation and the
profile/logout guard remain available in a compact header.
Desktop regression covered context menu, keyboard settings, long titles,
canonical edge persistence, stale conflict, lost save, and explicit format
confirmation. Mobile integration is checked separately.

FE-2.6a was implemented on an isolated worktree and integrated as
`2ef6638`. Saved graph parameters are opened as overlays; the file card
supports choose, replace and remove, previous forecasts become invalid,
and a single priority control displays the current estimates or unavailable
state. The connected UI does not invent a recommendation or price.
Existing recovery keys and duplicate-submit protections remain in place.
Targeted Launch E2E: 6/6; types, lint and connected build pass. Eight local
screenshots in `submission-fe2/r2-launch`. FE-2.6b remains awaiting backend.

## R2 combined desktop/mobile editor (FE-2.5c)

The mobile editor component and CSS were independently implemented at
`12e0760`, then integrated at `bcad4ea`. The breakpoint switches between
desktop and mobile views while the route owns a single controller. The
mobile vertical chain uses the same operation catalogue and parameter
validation, with add/settings bottom sheets, move up/down and delete.
Desktop settings open beside the selected node when space permits,
otherwise the overlay remains inside the viewport. The toolbar is shared.

The integrated regression passed 26/26 targeted checks, including real
local mock Save→library→Play, canonical order after reordering/deleting,
desktop-to-phone and phone-to-desktop parameter/selection preservation,
320 px no overflow, 44 px controls, Escape focus restoration, CSV and
IMAGE catalogue handling, and no resize-triggered network writes or dirty
changes. Nine related component/mobile checks passed after visual toolbar
and overlay improvements. Local screenshots are recorded in
`submission-fe2/r2-desktop` and `submission-fe2/r2-mobile`.

## R2 run progress and result (FE-2.7 / FE-2.8a)

The isolated Run implementation was integrated at `9df5722`. Linear saved
graphs show the ordered numbered status chain, while nonlinear legacy graphs
retain their saved topology. PENDING / RUNNING / SUCCEEDED / FAILED / SKIPPED
are derived from actual revision snapshots; running progress is indeterminate,
not an invented percentage. The existing single EventSource per run and
replay/resync lifecycle remain; old resync revisions cannot roll back
the displayed state. Local regression confirms one connection across
inspection and responsive view changes, stale state, monotonic revisions
and terminal recovery. The result uses actual mode, observed time and modeled
cost (unavailable is not zero), downloadable final file and Run details.
Node inspection associates parameters, decisions, environment, measurements
and intermediate output with the selected attempt; the duplicate
intermediate file summary was removed. Targeted run regression 9/9 passed.
FE-2.8b preview and FE-2.6b recommendation remain gated.

### R2 real API acceptance harness

`tests/staging/fe2-r2.test.mjs` is opt-in with `VCP_FE2_R2=1`,
an absolute `VCP_R2_EVIDENCE_DIR`, private `VCP_SMOKE_ACCOUNTS_FILE`,
and the same-origin local staging Vite proxy. It uses the two authorized
test accounts, publishes one CSV and one IMAGE graph through the UI,
checks all four CSV and both IMAGE inputs, exact CSV output, JPEG/PNG
dimensions and downloads, actual SSE frames, initial interruption/recovery,
and foreign version/run/file and guest denial. The durable journal records
save and run request keys before completion to recover an accepted request
rather than duplicate it. The initial SSE-abort case is not evidence of
a prolonged live midstream outage or NFR03 timing remeasurement.
