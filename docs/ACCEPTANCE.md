# Verification and acceptance

This specification defines the observable behavior of the frontend, the automated checks used to verify it, and the remaining limitations. Verification covers connected CSV and IMAGE workflows, published research data and the separate demo branch. The latter simulates service responses and execution state; it is not evidence of live cloud execution.

## Functional acceptance

| Scenario | Expected result | Verification |
| --- | --- | --- |
| Sign in and session restoration | A valid session opens the workspace; authentication errors are visible and expired sessions are handled centrally. | Browser tests: `tests/auth.test.mjs` |
| Create and reopen a workflow | Valid operations and edges are saved and restored from the corresponding immutable version. Invalid graphs cannot be saved. | `tests/workflows.test.mjs` |
| Update and recover a workflow | An ambiguous save response is recovered without duplicating a version; conflicts preserve the user's draft. | `tests/workflows.test.mjs`; local HTTP verification |
| Upload and forecast | File status, validation feedback and available priorities are visible. A new input invalidates the previous estimate. | `tests/launch.test.mjs` |
| Launch and observe a run | The accepted run is displayed by its exact identifier, status updates reconcile with the snapshot, and block details are inspectable. | `tests/runs.test.mjs` |
| Download and reuse | Compatible inputs produce their reference CSV outputs, including an empty result. The same saved version can be reused without duplicating the workflow. | Connected local API and production demo tests |
| Error recovery | Failures remain inspectable; controls expose waiting and error states. An interrupted browser-demo run is restored as a recoverable failure. | Run, workflow and static demo tests |
| History and workspace management | A demo visitor can inspect previous runs, create or rename workflows and navigate to the correct result. | History, workflow management and static demo tests |
| IMAGE | Resize and Export image use the same immutable version for two different inputs; confirmed JPEG and PNG dimensions match the expected bounds. | `tests/contracts/image.test.mjs` and opt-in `tests/staging/image.test.mjs` |
| Research | Calibration and evaluation are distinguishable; time and cost values retain their own sample counts. Observed full-cost B1 stands apart from historical modeled costs. | `tests/research.test.mjs`, `tests/research-live.test.mjs` and [research provenance](../fixtures/README.md) |

## Requirements traceability

| Frontend requirement | Implementation and evidence |
| --- | --- |
| Modern SPA and bundler | React, TypeScript, Vite; production builds in all supported modes. |
| Architecture diagram, user flow and rationale | [Architecture](ARCHITECTURE.md), [usage and flow](USAGE.md). |
| Component-based pages and API service layer | Feature directories in [src](../src/), API facade and transport contracts. |
| Form validation, error handling and loading states | Login, editor, launch and run views; central API-error decoding and session invalidation. An unexpected-render error boundary is a possible further hardening step. |
| At least three component tests | `tests/components.test.mjs`: RunStatus, FileDownload and AdvancedInputPreview; independently mounted without live API requests. |
| End-to-end tests | CSV workflow, repeat execution and result retrieval; production demo smoke tests. |

| Adaptive UI requirement | Verification and limitations |
| --- | --- |
| Desktop, tablet, phone and orientation changes | Tested desktop, portrait/landscape tablet, portrait/landscape phone and two narrower viewport cases. |
| Responsive layout and navigation | 56 screen/viewport combinations; no root horizontal overflow or JavaScript errors observed. Full overlap and all-state coverage are not established. |
| Browser zoom | A reduced CSS viewport approximated 200% reflow; native browser zoom remains to be verified. |
| Touch targets of at least 44 px | Tested controls meet 44 × 44 px except the React Flow attribution link on tablet (53 × 12 px). |
| WCAG 2.1 AA text contrast | 1,456 heuristic text/background comparisons reported no violations of the measured thresholds. This is not exhaustive contrast testing or WCAG certification. |
| Consistent colour and typography | Shared Graphite styles and reusable components across layouts. |
| Mockups for three device variants | 82 editable design frames verified in Figma, including 13 tablet frames; 10 component sets and 83 variants. External reviewer access must still be checked. [Design package](DESIGN.md). |

## Verification results

Local verification on 22–23 December 2026 used Chromium and Node.js 26.

| Test group | Result |
| --- | --- |
| Isolated component mounts | 3 / 3 passed |
| Domain and contract checks | 3 / 3 passed |
| Browser regression | 32 / 32 passed |
| Production Node demo smoke (demo branch) | 1 / 1 passed |
| Production static demo smoke (demo branch) | 1 / 1 passed |
| TypeScript and production HTTP build | Passed |
| Additional visual demo walkthroughs | 2 / 2 passed; 25 screenshots |

The 38 regression checks include mock scenarios and HTTP capability checks; not every scenario was executed against a live backend. The static production smoke uses a file-only server and observed no outgoing API requests, external HTTP requests or page errors. Two inputs processed by the same version produced exact fixture bytes. The local API verification separately confirmed successful CSV results with valid, repeat and empty-result fixtures.

On 25 December 2026, the connected IMAGE and published Research batch passed a clean 43/43 local regression on Node.js 24 and Chromium, including three added IMAGE contract assertions and two real-aggregate Research checks. Staging IMAGE acceptance separately passed 1/1 in resumed-landscape/fresh-portrait mode (details in [STAGING](STAGING.md)). This does not claim public deployment or NFR03/B2 completion.

On 26 December 2026, the component-architecture refactor passed all **44/44** local regression checks on Node.js 24 and Chromium, including the added shared-UI semantics test. ESLint (zero warnings), TypeScript, both production builds and the connected bundle origin check also passed. This is a local regression result; no additional cloud executions were needed.

## Reproduce the checks

Install dependencies and Chromium once:

```sh
npm ci
npx playwright install chromium
npm run lint
npm run check
npm run build
npm run build:connected
```

The connected production artifact also has a read-only smoke using controlled HTTP fixtures, plus a fixture-only legacy staging harness compatibility check. After building connected dist, serve it in a separate terminal:

```sh
npm run preview -- --port 4173 --strictPort
```

Then run:

```sh
VCP_CONNECTED_DIST_ORIGIN=http://127.0.0.1:4173 node --test --test-concurrency=1 tests/build/*.test.mjs
```

The smoke rejects unexpected external requests and real mutations. CI runs both checks and a separate pinned Gitleaks scan of Git history. Production demo tests remain on the separate demo branch.

Start the legacy development mock for the historical component/browser regression in a separate terminal:

```sh
npm run dev:mock:legacy -- --port 5174 --strictPort
```

Then run the isolated components and a browser workflow:

```sh
VCP_TEST_URL=http://127.0.0.1:5174 node --test tests/components.test.mjs
VCP_TEST_URL=http://127.0.0.1:5174 node --test --test-name-pattern='a four-block graph saves and reopens' tests/workflows.test.mjs
```

For the full regression, also start the [local HTTP environment](LOCAL-STACK.md) on port 5173:

```sh
VCP_TEST_URL=http://127.0.0.1:5174 VCP_HTTP_TEST_URL=http://127.0.0.1:5173 node --test --test-concurrency=1 tests/*.test.mjs tests/contracts/*.test.mjs
```

An installed Chromium-compatible browser can be selected with `VCP_CHROMIUM_EXECUTABLE`.

## Verification boundaries

Live research detail and native JSON/HTTP execution remain dependent on separate service contracts. Workflow history is implemented against its published owner-scoped API and requires the advertised history capability; archived Duplicate is supported by the workflow management contract. The FE2 v2 capability-gated management, cancellation and email authentication implementation is tracked in [FE2 v2 acceptance](FE2-V2-ACCEPTANCE.md). Connected self-registration was historically verified on 26 December under the previous contract; the new email requirement changes its acceptance path. See [AWS staging integration](STAGING.md). The later connected NFR03, B2 and SSE recovery results are documented in [BE-09 acceptance](BE09-ACCEPTANCE.md); ordinary SSE receipt alone is not a timing benchmark. The demonstration provides explicitly simulated examples where appropriate. Native browser zoom, a comprehensive accessibility audit, physical device testing and other browser engines remain outside the established results. The [public Interactive Demo](https://visual-cloud-frontend.netlify.app/) passed a hosted Chromium smoke on 23 December 2026 using simulated service responses; it is not a live API frontend. The [main frontend CI](https://github.com/mark-romanov-stud/visual-cloud-frontend/actions/runs/51314796122) and [demo CI](https://github.com/mark-romanov-stud/visual-cloud-frontend/actions/runs/51314802006) passed on the published revisions. The real API browser acceptance recorded on 25 December is documented in [AWS staging integration](STAGING.md).
