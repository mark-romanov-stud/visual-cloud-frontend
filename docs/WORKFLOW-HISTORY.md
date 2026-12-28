# Workflow run history preview

Workflow history implements the US18 Should list-to-run flow in local development. Start `npm run dev:mock -- --port 5207 --strictPort`, sign in with the local demo account, open a saved workflow's actions menu and choose **Run history**. The route is `/workflows/:id/history`. This replaces the legacy global `/history` preview; history belongs to a workflow, including an archived workflow.

The screen uses the existing workspace, Compact theme tokens, FieldSelect, Feedback and RunStatus components. It shows status, accepted/finished time, immutable version, priority, selected environments and result availability. Desktop uses a table; tablet and phone use cards with the same data. Dates filter accepted time using inclusive UTC calendar-day boundaries in this preview. A missing finish time or empty environment list displays **No data**. Result availability is metadata; downloads remain in the existing run detail.

Status, dates and the current opaque cursor survive reload and run-detail navigation in the URL. The preceding cursor trail is scoped to the owner, workflow and filters in the browser's current history entry. Changing filters resets pagination. A directly opened cursor URL offers **Back to first page** when the previous cursor is unknown. The run detail uses native browser Back when opened from this list, preserving that entry and returning keyboard focus to the selected run. Direct run links retain their usual Workflows action. No graph version is replaced with the latest saved version.

## Contract and integration gate

The locally inspected backend revision `b68832f` has known-run snapshot/SSE/node routes but no workflow-run list route. The December 16 contract draft §9 proposes:

```text
GET /workflows/:id/runs?status=...&from=...&to=...&cursor=...
{ items, next_cursor }
```

The existing S07 fixture supplies `run_id`, `accepted_at`, nullable `finished_at`, `status`, `workflow_version: {id, version}`, `priority`, `selected_environments` and `result_availability`. The decoder validates these draft/fixture fields. This is not a claim that the final backend DTO, status/result enums, date semantics, ordering, page size or service ownership is published. Priority is displayed, never sent as a filter.

`src/history/availability.ts` enables the route and workflow-menu entry only in explicitly selected development mock modes. Connected development and all production builds keep the entry and route unavailable, even if a test session contains an unrecognized `history: true`. No endpoint is probed, no new server flag is invented and no fixture enters connected mode. `src/history/api.ts` is the narrow integration boundary. `mock/history.mjs` serves draft lists behind authenticated HTTP; fixture rows belong only to the fixture owner and canonical workflow, one row per page. Other owned workflows return empty lists. These are sample histories, not a complete list of runs executed during the mock session.

Before enabling connected history, confirm the published endpoint, service origin, DTO/enums, date inclusivity/time zone, cursor scope/order and error semantics against the backend. Replace the draft adapter with that confirmed decoder, explicitly wire availability, then perform authorized live acceptance. Known-run links remain independently supported. Loading, list failure/retry, empty and unavailable states use existing Feedback; this feature does not introduce a shared loading/error framework.

## Archived Duplicate gate

Duplicate remains hidden for archived workflows on desktop and phone. Current backend copy-source validation rejects an archived source with a safe 404; there is no published capability for archived copy. Viewing archive history performs only reads. Restore, active Duplicate, owner authorization and existing same-key copy receipts retain their behavior. The frontend does not restore/copy/rearchive or send an archived copy request.

Enable archived Duplicate only after backend support is confirmed. Acceptance must establish, on desktop and phone:

- The original remains archived, with unchanged ID, graph/version, metadata and history; the copy action never restores or repins it.
- The new workflow is independent, active, version 1 and unpinned, with new identities, copied graph settings, no files and no run history.
- Foreign-owner source IDs and copy receipts remain safely unavailable; no cross-owner graph/history/file access is possible.
- An uncertain response, stale lookup or concurrent retry retains the same immutable name/source/version/request key and resolves to one copy; successful receipt replay still works after later source archive.
- Restore and active Duplicate continue working. A failed archived copy keeps the original unchanged and presents recoverable feedback.

## Ownership and acceptance checklist

| Area | Frontend | Backend / integration prerequisite |
| --- | --- | --- |
| History UX | Workflow menu and route, responsive list, filters/pagination, exact run navigation, feedback, keyboard/touch and both themes | Confirm final fields and list semantics |
| API / fixture | Strict draft decoder and mock HTTP adapter, owner/cursor/failure fixtures | Publish owner-scoped list API and supported filters; confirm origin and errors |
| Archive capability / recovery | Keep Duplicate hidden; preserve Restore and receipt recovery; desktop/phone gate tests | Deploy archived-copy support; confirm capability/enablement mechanism; verify independent active v1 and original unchanged |

Reproduce local acceptance with separate loopback ports (no staging):

```sh
npm run dev:mock -- --port 5207 --strictPort
# In another terminal, for gate tests with all API responses intercepted:
npm run dev -- --port 5208 --strictPort
# In a third terminal:
VCP_TEST_URL=http://127.0.0.1:5207 VCP_HTTP_TEST_URL=http://127.0.0.1:5208 node --test --test-concurrency=1 tests/history.test.mjs tests/history-archive-gate.test.mjs tests/contracts/history-model.test.mjs tests/contracts/history-mock.test.mjs tests/contracts/workflow-management-v2.test.mjs
npm run check
npm run lint
npm run build
```

The targeted suite covers UI entry, list→exact details→Back, cursor/filter restoration and reload, failed/empty lists, retry, stale reads, invalid periods/cursors and cursor cycles, owner-safe 404, connected gates, archive immutability/Restore and existing idempotent copy receipts. Screenshot tests capture desktop 1440×900, tablet 834×1194 and phone 390×844 in dark/light themes, compare repeated screenshots pixel-for-pixel and check overflow/touch targets; phone paged captures verify the bottom controls after scrolling. Artifacts are written to ignored `test-results/history/`. These are repeatability checks and reviewed captures, not approved Figma history goldens: the supplied native reference package has no history frame.

Live history, successful archived copying, staging, physical touch devices and non-Chromium engines remain unverified. No deployment or remote publication is required by these checks.
