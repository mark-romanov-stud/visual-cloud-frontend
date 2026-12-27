# FE 2.0 integration and acceptance

Reference: FE 2.0 staging handoff dated 2026-12-27. The starting revision is
`dd9117c2e66d7bd20df073c3d79e83565e5e0e93`. The connected application
uses the real same-origin API; synthetic browser scenarios do not constitute
staging acceptance.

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
