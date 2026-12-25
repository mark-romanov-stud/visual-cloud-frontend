# BE-09 connected frontend acceptance

## Scope and reproducibility

This verification was performed on 25–26 December 2026 using the authorized staging test accounts, Chromium 159, Node.js 24 and the loopback Vite HTTPS proxy (`http://127.0.0.1:5173`). The tested functional implementation is the merged `main` revision `ab843560da4fde84b3a6d44464258761c2372145`. The subsequent keyboard focus correction is `83876aa1ad35a1e6ea86387a9f8e337e0a322b68`; it changes only the global MUI focus outline and adds its component regression. The adaptive retest and the separate interruption attempt used that same source change before it was committed. The functional timing and action measurements retain their original revision.

The staging backend/executor revision pins supplied in the handoff are `b13609143655a5a4d33ac516afe733ab2e7ea64d` and `c5c4739947c3918f34f1bb3a89b83b8b752aa2b1`. Local source revisions match; the deployed revisions are attributed to the handoff, not independently queried from production infrastructure. The Netlify interactive demo is independent and unchanged.

## Acceptance matrix

| Criterion | Result | Evidence / boundary |
| --- | --- | --- |
| Sign-in, reload, logout | Passed on real API (25 Dec) | [Staging verification](STAGING.md); session returns 401 after logout. |
| CSV version reuse | Passed on real API | A and B on one immutable version; exact expected output bytes (22 B each). Three additional B2 runs succeeded. |
| CSV empty result | Passed on real API | 12 B, SHA-256 `b644cc6c3f9e1516ffa3b600bcac2b01d6aa83ddae2a414c662f450ec7d9d28f`. |
| CSV invalid input | Passed on real API | `INPUT_COLUMN_MISSING`: Required column is missing; Validate failed, three downstream blocks SKIPPED, zero outputs. |
| IMAGE JPEG and PNG | Passed on real API | JPEG outputs for landscape and portrait are 800×600 and 300×600. PNG export omits JPEG quality; final and intermediate 800×600 PNG both 1,124,263 B, hash `ff8c4114f988bd1a4a005b641b81b9ad496b0da11ba2fff691da64467d06ed15`. |
| IMAGE input validation | Passed on real API | Unsupported type 415; invalid PNG/JPEG, animation, excess decoded pixels and kind mismatch 422; oversized payload 413. Frontend also guards wrong input kind and advertised byte limit without sending that invalid upload. |
| Owner scope | Passed on real API | 29 HTTP 404 responses across the tested synthetic CSV and IMAGE versions, uploads, snapshots, streams, node details and downloads. |
| SSE replay/resync | Passed on real API | Actual revisions 1–4, resumed cursor 1 → 2–4, Last-Event-ID precedence and out-of-range resync. The initial connection abort recovered terminal status; a separate ten-block run finished before the offline fault was triggered. Prolonged live midstream stale/reconnect therefore remains **partial**. |
| Save/Upload/Run recovery, stale forecast, version conflict, late metric and legacy capability | Local fixture regression passed | Deterministic fault injection and local contract assertions; not classified as real-API fault acceptance. |
| HTTP capabilities / proposed routes / Research | Passed in local HTTP fixture checks | 60 observed historical conditions, full-cost B1 6/8 (target 6/8); unavailable proposed APIs are not called. |
| Adaptive and keyboard | Passed after CSS correction | 96/96 checks: 32 each on desktop 1440, tablet 834 and phone 390. Original 93/96 retained; MUI Open/Inspect/Download lacked a durable explicit focus ring on desktop. After correction all measured Tab focus indicators, Enter/Escape, no page overflow, existing artifact GETs and touch-size checks passed. Browser emulation is not a full WCAG/physical device/zoom audit. |
| NFR03 | Threshold met, conditional on clock provenance | 95/100 within ≤2 s; see method below. |
| B2 | **Open** | VCP: four actions in each of three accepted runs; matched Workflow Studio baseline still required. |

## NFR03 — UI status latency

Five fresh, successful 10-block CSV runs used the same saved graph, with five independent Chromium contexts and sequential execution under normal connectivity. The independently subscribed SSE stream from cursor zero served as control. Only contiguous real server transitions corroborated by the actual DOM revision, visible node statuses and first render observation were credited. The five first block starts were absent from the control sequence because its first replay revision already had that block running; all five were counted as failures, not reconstructed. All five outputs were verified.

| Session | Pass / expected | Missing control | Conservative maximum (ms) | Clock uncertainty (ms) |
| --- | ---: | ---: | ---: | ---: |
| 1 | 19/20 | 1 | 1919 | ±225 |
| 2 | 19/20 | 1 | 1574 | ±294 |
| 3 | 19/20 | 1 | 1702 | ±245 |
| 4 | 19/20 | 1 | 1822 | ±262.5 |
| 5 | 19/20 | 1 | 1494 | ±169 |
| **Total** | **95/100** | **5** | **1919** | — |

Conservative upper-bound median 1485 ms, p95 1822 ms, maximum 1919 ms among the 95 measured passing transitions; maximum midpoint estimate 1694 ms. Six before/after HTTP Date samples per session bracketed the offset using RTT and one-second Date precision. Caddy supplies the HTTP Date; the relation to the Runs service UTC clock was assumed, not independently measured, so the criterion's numeric threshold is met **under this documented clock assumption**. Confirm shared clock provenance with the hosting owner for unconditional acceptance. Error/SKIPPED and network interruption belong to separate scenarios; real Cancel API is not yet available. An offline normalization corrected a decorative checkmark in terminal status text, leaving every transition row unchanged; original evidence is retained privately.

## B2 — preliminary VCP action count

| Trial | VCP actions A_P | AWS Workflow Studio A_WS | Accepted | Result |
| --- | ---: | --- | --- | --- |
| 1 | 4 | Not measured | Yes | Within VCP threshold; comparison open |
| 2 | 4 | Not measured | Yes | Within VCP threshold; comparison open |
| 3 | 4 | Not measured | Yes | Within VCP threshold; comparison open |

The identical saved CSV version used `input-repeat.csv` (SHA-256 `fb1c8af7d69856ec6329e03bcd2685e1f3f5d20acc3cce0ac4ffe0f91ec17afa`). Count: Run with new file click, file selection, file confirmation, Run workflow click; default Balanced requires no change. Playwright emulates the native picker as one operation but counts selection and confirmation separately. Automation wall to accepted response: 1355.3, 1382.4, 1329.8 ms, excluding login/setup; not human performance times. All three progressed to SUCCEEDED. The handoff requires A_P ≤ 6 and A_P ≤ A_WS for each of three matched pairs. No comparative claim is made until the hosting owner supplies the same-convention Workflow Studio baseline.

## Local verification and commands

- Full local browser, component and contract regression after focus correction: **45/45**, including the new keyboard focus test.
- ESLint, TypeScript, connected production build, and the two independent offline acceptance evaluator/report-format checks passed. The previous merged `main` CI was green; the acceptance branch must have its own PR CI before merging.
- The acceptance scripts below are intentionally opt-in. CI runs only the local suite and named offline evaluator tests; it never creates staging runs. Credentials and resource identifiers are supplied separately from repository files. Store all raw evidence in ignored `test-results/be09/`; never commit passwords, cookies, request keys or authenticated traces. Use synthetic input only.

```sh
npm ci
npm run lint
npm run check
npm run build:connected
npm run test:acceptance:offline
npm run dev:staging
```

In another terminal set `VCP_SMOKE_ACCOUNTS_FILE` to an absolute, private file outside the repository. Set the exact backend/executor SHA variables and synthetic fixture resource IDs from the authorized test record. Run each opt-in suite only when authorized; never blindly repeat a command that accepted a real run:

```sh
# Five fresh runs; VCP_NFR03_BACKEND_SHA and VCP_NFR03_EXECUTORS_SHA required.
VCP_NFR03_RUN=1 node --test tests/staging/nfr03.test.mjs
# Three fresh runs; VCP_B2_ORIGIN and VCP_B2_VERSION_ID required.
VCP_BE09_B2=1 node --test tests/staging/b2.test.mjs
# Read-only; requires VCP_BE09_IMAGE_RUN_A and VCP_BE09_IMAGE_RUN_B.
VCP_BE09_ADAPTIVE=1 node --test tests/staging/adaptive.test.mjs
# Up to three fresh runs; requires VCP_BE09_CSV_VERSION_ID, VCP_BE09_CSV_RUN_ID, VCP_BE09_IMAGE_RUN_ID.
VCP_BE09_EXTENDED=1 node --test tests/staging/extended.test.mjs
# Separate approved prolonged-network test; use VCP_BE09_MIDSTREAM_VERSION_ID and a sufficiently slow synthetic CSV.
# Specify VCP_BE09_MIDSTREAM_FIXTURE (absolute path) and a unique VCP_BE09_MIDSTREAM_LABEL for a new intentional trial.
VCP_BE09_MIDSTREAM=1 node --test tests/staging/extended/midstream.test.mjs
```

## Handoff status

Functional integration, expanded API error and isolation checks, and responsive keyboard acceptance are verified. Final BE-09 acceptance remains open for the matched B2 comparison, unconditional clock-provenance confirmation if required, and a reproduced prolonged midstream live connection failure/recovery. The connected `dist/` build is ready for coordination with the backend owner under a single HTTPS origin. No deployment, backend code, AWS infrastructure or demo change was made during this acceptance batch.
