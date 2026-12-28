# Frontend architecture

The frontend is a single-page application with feature-owned UI modules, a shared transport interface and validated data contracts. The same views use the real HTTP API or a local development mock without duplicating application screens. The separate demo branch extends the transport boundary for browser-only hosting.

## Architecture overview

```mermaid
flowchart TD
  Browser[Browser] --> Shell[Application shell and session]
  Shell --> Auth[Authentication]
  Shell --> W[Workspace and graph editor]
  Shell --> L[Input, forecast and launch]
  Shell --> R[Run status and results]
  Shell --> H[History and research]
  Auth --> API[API facade]
  W --> API
  L --> API
  R --> API
  H --> API
  H --> Observed[Published research aggregate exports]
  API --> C[Public contracts and runtime decoders]
  API --> T[Transport interface]
  T --> HTTP[HTTP, XHR, SSE]
  HTTP --> Service[Backend gateway / services]
  HTTP --> Mock[Local development mock]
```

## Source structure

| Module | Responsibility |
| --- | --- |
| `src/main.tsx` | SPA entry point and application bootstrap. |
| `src/app/` | Route composition, navigation, application shell and theme. |
| `src/auth/` | Session lifecycle, authentication and sign-in form. |
| `src/shared/ui/` | Reusable semantic layout, labeled input, feedback and diagnostic UI. |
| `src/shared/recovery/` | Owner- and resource-scoped durable mutation receipts; serialized claims and retirement across browser tabs. |
| `src/workflows/` | Workflow list, graph editing, validation, version selection and workflow API. Editor presentation components and state/save/navigation hooks live in `editor/`. |
| `src/launch/` | Composes launch panels; feature hooks own saved workflow, uploads, forecast, recovery and execution intent. |
| `src/runs/` | Snapshot reconciliation, live status, graph, activity, render measurement, details and artifacts. |
| `src/history/`, `src/research/`, `src/registration/` | Workflow-scoped History preview with a separate typed draft HTTP boundary (see [history integration gate](WORKFLOW-HISTORY.md)), and registration demo views; connected registration is in `src/auth/` with guest route composition in `src/app/GuestAuth.tsx`; observed Research uses published aggregate exports. |
| `src/api.ts`, `src/api/` | API facade, response decoding, errors and transport contracts. |
| `src/contracts/` | Public wire types; proposed demo extensions remain separate. |
| `mock/` | Development-only HTTP middleware and deterministic test fixtures. |
| `tests/` | Isolated component, domain, contract and browser regression tests. |

## Component and dependency conventions

- Route components compose feature-level views; colocate state and side effects in named hooks when they span several visual regions. Keep API calls and public DTO validation outside presentational components where practical.
- Keep shared UI small and domain-independent. `PageHeader`, `Panel`, `Feedback`, `LabelledInput` and `Diagnostic` preserve native semantics, existing CSS and accessible labels. Use semantic native elements for specific content and Material UI controls for complex interactions; a `div` is appropriate for layout without an intrinsic semantic role.
- Feature-specific UI and hooks belong to their feature. Shared UI must not import feature, app, transport or contract modules. Contract and transport modules do not import view layers. ESLint enforces these boundaries and hook dependency correctness.
- Extract by responsibility and reuse, not arbitrary line counts. New abstractions need a coherent contract; avoid wrapping every HTML element. A change to a presentational component must not alter network behavior or test selectors unintentionally.
- CI requires zero lint warnings, successful TypeScript/build checks (including the connected bundle) and the component, contract and browser regression suite using local fixture servers. AWS staging tests remain opt-in.

## State and data boundaries

Workflow IDs, version IDs and run IDs are distinct. A saved version is immutable; each run references a version and an input. Transient editor state remains separate from the persisted graph so save conflicts do not silently overwrite a draft. Server payloads are decoded before entering the view model; nullable metrics are not converted into zero. Negotiated input capabilities determine compatible CSV/IMAGE operations, file types and limits. Results retain the server-validated dimensions where available.

Save, upload and launch use request keys to recover ambiguous responses before submitting duplicate requests. Run status is reconciled from snapshots and an event stream. Authentication errors invalidate the session centrally, while individual screens handle field, operation and transport errors with appropriate loading and recovery states.

The HTTP transport communicates with public service routes. In development mock mode, the same contracts are served by local middleware. Mode selection happens at startup; a failed network request never silently switches the connected application into mock mode. The separate demo branch adds a portable browser adapter. See [API boundaries](API.md).

## Loading strategy

The graph editor and run monitoring views load on demand, so the shared graph-rendering code does not need to be loaded when signing in or opening the workflow list. Route-level loading states keep navigation available while these modules load.

## Technology choices

| Technology | Rationale |
| --- | --- |
| React | Reusable declarative components for workflow screens, state transitions and conditional views. |
| TypeScript | Typed parameters, graph data and public service contracts; static verification before builds. |
| Vite | Fast development startup and reproducible SPA bundles with separate build modes. |
| Material UI | Accessible interaction and form primitives, with a consistent project-specific theme. |
| React Flow | Graph rendering, node/edge interaction and viewport controls without implementing a graph canvas from scratch. |
| Playwright | Browser-level verification of interactions, route transitions, file downloads, responsive layouts and demo behavior. |
| Node test runner | Lightweight domain, contract and orchestration assertions. |

The primary user journeys and failure branches are documented in [Usage](USAGE.md). The [verification specification](ACCEPTANCE.md) connects these boundaries to testable behavior.

## Mutation integrity and recovery

Create/version-save, workflow-copy and run-start operations record their immutable original request and idempotency key before sending a POST. The journal is partitioned by authenticated owner, operation and resource; browser storage contains the original mutation intent, not credentials or file bytes. A per-slot Web Lock serializes durable receipt claims and retirement across tabs on the same origin. The lock covers only storage changes, never the network request. A new request cannot replace an unresolved receipt.

An unconfirmed mutation is reconciled through the existing request-key lookup. A retry sends the original intent and key, not a new operation. A failed retry is not necessarily proof that an earlier request failed. The UI distinguishes definitive rejection, accepted/reconciled results and unresolved outcomes; it blocks a fresh mutation until a safe resolution. Unsaved editor changes are separately maintained in an owner-scoped in-memory draft across re-authentication; a different account must not inherit that draft.

Explicit login/logout notifies other same-origin tabs to abort stale requests and restore the authoritative session; the notification carries no identity or credentials. This mitigates ordinary account changes between open tabs, but does not make cookie rotation and an already in-flight server mutation atomic; a strict cross-session mutation guarantee requires a server-side expected-owner precondition.

Recovery requires a secure browser context (HTTPS or localhost) with usable local storage and Web Locks. Receipts survive navigation and reload within the same browser origin but do not synchronize across browsers/devices or survive deliberately cleared site data. Unavailable or unreadable storage fails closed for mutations rather than risking duplicate execution. Do not clear site data to bypass a pending operation. The backend remains the authority for request-key idempotency, authorization, saved versions and run state.

Ordinary API reads/auth requests use a bounded response deadline, including body consumption. Explicit cancellation and session invalidation abort in-flight work. Transport timeouts do not establish mutation failure and must not trigger automatic new-key retries. Registration and logout require their documented HTTP 204 response; JSON requests reject malformed successful bodies. Route import/render failures display a reload fallback. SSE transport connectivity and snapshot freshness are separate states; invalid frames use bounded authoritative snapshot reconciliation rather than an infinite same-cursor reconnect.


## FE2 v2 feature boundaries

Session capability decoding explicitly distinguishes absent/false fields from advertised true flags. Workflow list, pinned sidebar and archive queries use their own cursors, while owner-keyed provider state coordinates optimistic pin mutations and invalidation. The selected workflow version, original copy name and immutable request key are journaled before copying. The profile form holds a local partial draft; an authoritative response replaces the whole session and an ambiguous write is reconciled before resubmission.

The public verification/reset entry point extracts the fragment token before routing and keeps it in memory. Confirmations occur only after a deliberate user action; no token or password is persisted or placed in analytics. Successful password reset revalidates the shared session without assuming another tab or account belongs to the reset account.

Forecast advice belongs to the validated input/version/expiry tuple; the user retains priority selection. Artifact previews use the existing protected download, bounded content and strict decoding, never HTML interpretation. Binary and object-URL resources are released on cancellation, close, expiry, and route/session change.

The cancellation controller separates an acknowledgement from a terminal run result. The revised snapshot arbiter admits HTTP replies and SSE revisions monotonically, and reconciles ambiguous responses via authoritative GET. Completed intermediate files are retained for confirmed cancellation; they are not fabricated from a client-side state.
