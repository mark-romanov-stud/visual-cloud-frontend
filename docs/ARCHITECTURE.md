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
| `src/workflows/` | Workflow list, graph editing, validation, version selection and workflow API. Editor presentation components and state/save/navigation hooks live in `editor/`. |
| `src/launch/` | Composes launch panels; feature hooks own saved workflow, uploads, forecast, recovery and execution intent. |
| `src/runs/` | Snapshot reconciliation, live status, graph, activity, render measurement, details and artifacts. |
| `src/history/`, `src/research/`, `src/registration/` | History and registration demo views; connected registration is in `src/auth/` with guest route composition in `src/app/GuestAuth.tsx`; observed Research uses published aggregate exports. |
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
