# FE2 v2 acceptance

## Scope and evidence

Reference: Visual Cloud Mark Staging INT02/R2/R3 handoff, v2 dated 27 December 2026. Backend and executors versions are b68832f and e9faf2d. The source package was verified against its exact bytes and ZIP checks (76 entries). Publication baseline: 8ab12dc (115/115 local regression). The frontend must target the same-origin HTTPS API in connected mode; the separate demo is not evidence of live service behavior.

The additional implementation covers the seven previously gated frontend tasks:

| Task | Frontend behavior | Acceptance focus |
| --- | --- | --- |
| FE-2.6b | Server forecast recommendation | Current input/version only; no automatic priority change; incomplete/legacy/tied estimates |
| FE-2.8b | CSV/IMAGE preview | Lazy bounded download, logical CSV records and quoting, image validation, expiry/revocation |
| FE-2.4c | Owner-scoped workflow pins | Library/sidebar/mobile consistency, cursor isolation, rollback, account switch |
| FE-2.4d | Rename/copy/archive/restore | Exact selected version, immutable copy key, existing history preserved |
| FE-2.3b | Profile name/color | Partial writes, independent resets, authoritative session and lost-response readback |
| FE-2.3c | Email verification and reset | Explicit confirmations, memory-only tokens, neutral replies, rate limits and public routes |
| FE-2.7b | Connected cancellation | Capability gating, 202/200, SSE/GET final state, races, retained intermediate results |

Prepared fixture browser tests are not evidence of executed or deployed behavior. Real email receipt and valid-link redemption require an SES-approved test mailbox (sandbox restrictions), a separate test account, and the public frontend routes replacing the temporary Caddy pages. The test data and credentials remain outside version control.

## Local regression evidence (28 December 2026)

The integrated candidate at `1a85d0e` passed 196/196 component, contract and browser regression tests, with no failures or skips. Both production builds, TypeScript, ESLint, and Gitleaks for its reachable history passed. The connected production-build browser smoke and the offline B2/NFR03 evaluator each passed 2/2. All browser checks used local fixtures, not the public staging frontend. The seven thematic publication branches reproduce that tested implementation tree before this evidence-only documentation update. The shared mutation journal now uses an IndexedDB transaction as its authoritative cross-tab receipt ledger; a deterministic stale-localStorage browser test and the ordinary two-tab test both passed.

## Existing verified staging evidence

INT-02 browser check on 8ab12dc, 1440 × 900 viewport, local staging proxy: actual library of 55 unique saved workflows, pages 50 + 5, Lighthouse found before page two, same set across all six sort orders with and without the query, rapid search and sort, successful login/logout and no workflow mutations. This closes the missing technical multi-page evidence; joint sign-off of the new release is still required.

Earlier CSV/IMAGE, B2, NFR03 and prolonged SSE evidence does not substitute for the final connected deployment of this revision.

## Final acceptance checklist

- QA-01/02: login, email verification, owner isolation, guest, no secret logging.
- QA-03/04: pagination, search/sort, grid/list, pinned/archive and account state.
- QA-05–07: desktop/tablet/phone, theme, editor accessibility and resize with shared draft.
- QA-08–10: conflicts, forecast validity and ambiguous Save/Upload/Run/copy requests.
- QA-11–13: monotonic SSE, lost connection, CSV/IMAGE exact outputs, preview/accessibility and per-attempt provenance.
- QA-14/15: published Research, export, keyboard/focus/touch and contrast.
- QA-16/17: verification and reset with direct links, resend, expiry, rate limits and cross-device session behavior.
- QA-18/19: management/idempotency and profile changes on two devices.
- QA-20: active/queued cancellation, late response, reload, SSE/GET recovery and actual terminal status.

Record exact revision, environment, viewport, fixture versus live mode, expected/observed status, and evidence. Do not mark any unrun scenario as passed. Hosted smoke, INT-01–04 acceptance and real mail delivery remain separate release gates.
