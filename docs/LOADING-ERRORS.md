# Loading and recovery feedback

The connected application and default `dev:mock` use the same React screens. Mock-parity changes API data and transport only; `dev:mock:legacy` remains available for older regression cases.

Initial reads show structural placeholders. Refresh failures keep confirmed workflow rows, pagination and scroll; pinned navigation replaces its collection only after all pages succeed. Empty libraries, search with no matches, unavailable resources and access failures remain separate states. Local pending indicators live inside the relevant action, keep other navigation usable, and stop rotating with reduced motion.

Form errors describe their field and focus the first invalid input. Submission failures preserve entered values. Exposed Retry-After deadlines guard the affected retry handlers and controls. A 401 still uses session recovery.

Save and Launch keep the existing request journal and immutable request key. A lost response triggers receipt lookup. A same-key retry is offered only where the existing API contract allows it; ambiguous outcomes never create a new intent automatically. Upload progress represents measured transfer bytes, followed separately by service acceptance and validation. Forecast loading, failure and expiry never appear as a usable estimate.

An interrupted run stream retains its last snapshot, graph and revision, shows recovery feedback, and reconnects using the existing cursor. Transport reconnection alone does not confirm the result. A validated authoritative snapshot determines the terminal outcome. Failed measurement or block-detail refreshes retain confirmed values; revoked access removes the scoped protected details. Artifact failures leave the rest of the run usable.

## Local verification

Use an unused loopback port; do not reuse a reviewer’s running server:

```sh
npm run dev:mock -- --port 5217 --strictPort
```

In another terminal:

```sh
VCP_HTTP_TEST_URL=http://127.0.0.1:5217 node --test --test-concurrency=1 tests/auth-feedback.test.mjs tests/library-feedback.test.mjs tests/recovery-feedback.test.mjs tests/rate-limit-feedback.test.mjs
VCP_HTTP_TEST_URL=http://127.0.0.1:5217 node --test tests/feedback-matrix.test.mjs
npm run check
npm run lint
npm run build:connected
```

The feedback fixtures reject external browser requests. Recovery tests use real loopback mock HTTP for supported flows and intercept only deterministic failures. The matrix mounts normal screens with API response fixtures at desktop 1440 × 900, tablet 834 × 1194, and phone 390 × 844 in dark/light themes. Screenshots and source metadata are written under ignored `test-results/loading-errors/`; optional `VCP_MATRIX_DEVICE` and `VCP_MATRIX_THEME` limit a diagnostic rerun. Captures are review evidence, not promoted golden baselines or an exact Figma pixel-match claim.

Live staging services, CORS/proxy behavior, real remote SSE interruptions and unavailable server contracts are outside these loopback checks. Connected Research uses its bundled export synchronously; it does not fabricate a live Research loading/error contract. IMAGE and BE-13 remain deferred.
