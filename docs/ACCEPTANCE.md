# Acceptance evidence — CSV / BE-11

Scope: the frontend slice using backend 46a6bd5 and executors 5d9165a, plus the separately labeled BE-11 static CSV research export. The implementation and evidence were prepared between 21 and 22 December 2026; the Git commits organize the current snapshot and do not claim to reconstruct earlier commit dates.

| Area | Verified evidence |
|---|---|
| CSV core | Local HTTP E2E: session, save/reopen exact version, upload, three forecast priorities, idempotent run, snapshot/SSE and download. Three successful CSV outputs exactly matched reference bytes; invalid input failed and dependants were skipped. |
| Save recovery and auth | Mock lost-response recovery and real two-tab conflict preserved the draft; two-account isolation and session cleanup were verified in the local CSV scope. |
| BE-11 | Static observed CSV comparison separated assessment (24 conditions/240 runs) from calibration (6 conditions/30 runs); time and cost sample sizes are separate; synthetic trial details are labeled. No real CSV individual trial records are supplied. |
| Component tests | Three isolated mounts: RunStatus, FileDownload, AdvancedInputPreview; 3/3 passed in Chromium. [Tests](../tests/components.test.mjs). |
| Standalone mock | Separate temporary copy without sibling repositories ran using installed dependencies; build/typecheck and one CSV graph-save/reopen E2E passed. Fresh npm install was not separately tested. |
| Adaptive | Before/after browser matrices each covered 56 captures (8 screens × 7 sizes). After fixes: no root overflow or JavaScript errors; nav available; measured touch targets >=44×44 except the external React Flow attribution link on tablet. Contrast heuristic checked 1456 pairs with no failures. |
| Design | Local generator includes 82 frames, including 13 tablet frames; 26 structural checks, no text-bound warnings. Online Figma import is unverified. |

The responsive evaluation used synthetic browser fixtures and observed browser checks, not a usability study or full WCAG certification. Native zoom, physical devices, screen reader and formal cross-browser/accessibility testing remain open. No public backend/production deployment was verified.

## Reproduce

From repository root, `npm ci`, `npm run check`, `npm run build`, start `npm run dev:mock -- --port 5174 --strictPort`. With Chromium installed, run the three component tests and CSV E2E from README. The adaptive matrix covers desktop, tablet, phone, both orientations and a reduced CSS viewport; native browser zoom was not tested. Full frontend regression on 22 December 2026 after the test selector and TS runtime import fixes: 38/38 passed, zero skipped; Node 26 and installed Chrome, isolated Vite mock plus HTTP capability gates. Typecheck and production build also passed. This is not a full real-backend regression or multi-browser certification.

IMAGE/BE-13 and missing live endpoints for registration, research, history, cancel and workflow management are not represented as delivered production capabilities. See [API boundaries](API.md).
