# Workflow run history

The frontend uses the published owner-scoped contract in backend 1053487:
`GET /api/v1/runs?workflow_id=<uuid>&cursor=<uuid>`. Each page holds up to
50 runs, ordered by accepted time descending and run id descending. The
next cursor is the final run id. Status and UTC date filters apply only
to the current loaded page, not the complete server history; pagination
remains available when a filtered page is empty.

The response contains immutable workflow version identity, run status,
priority, accepted/started/finished timestamps, steps and selected
environments, plus safe failure diagnostics. It does not expose file
availability: opening the exact run retrieves its authoritative snapshot.
History is available for owned active and archived workflows; copies have
independent empty history.

Connected mode requires the literal advertised session capability
`history: true`. Backend PR12 (5f9a972) corrects the staging Auth flag;
re-login to obtain the updated session. Management support does not imply
History availability. A 503 retains the last confirmed owner-scoped page
and offers a retry; 401/403/404 do not retain private rows.
Modern local mock advertises the capability and executes actual synthetic
successful and failed CSV seed runs for the demo owner, with genuine
local artifacts. All subsequently accepted local runs also appear.
Legacy mock retains its original behavior.

Archived Duplicate uses the existing workflow management capability and
published copy endpoint. Backend 1053487 permits copying the owner's
published version while archived; staging 201 plus idempotent replay
were verified. Older deployments may reject the request safely with 404,
and the existing receipt recovery remains intact. No restore/rearchive
workaround is used.

Run the modern browser checks against local `npm run dev:mock`:
`VCP_MOCK_PARITY_URL=http://127.0.0.1:5173 node --test tests/parity/history.test.mjs`.
Connected compatibility tests use the separate local HTTP fixture origin.
