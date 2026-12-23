# Frontend architecture

The frontend is a single-page application with feature-owned UI modules, a shared transport interface and validated data contracts. The same views run against the real HTTP API or a self-contained demonstration without duplicating application screens.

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
  API --> C[Public contracts and runtime decoders]
  API --> T[Transport interface]
  T --> HTTP[HTTP, XHR, SSE]
  T --> Local[Browser demo transport]
  HTTP --> Service[Backend gateway / services]
  HTTP --> Mock[Local HTTP or Node demo]
  Mock --> Engine[Portable mock engine]
  Local --> Engine
  Local --> DB[IndexedDB browser storage]
```

## Source structure

| Module | Responsibility |
| --- | --- |
| `src/main.tsx` | Session lifecycle, navigation, guarded routes and application shell. |
| `src/workflows/` | Workflow list, graph editing, validation, version selection and workflow API. |
| `src/launch/` | Input selection and validation, forecast, execution intent. |
| `src/runs/` | Snapshot reconciliation, live status, metrics, details and artifacts. |
| `src/history/`, `src/research/`, `src/registration/` | History, comparisons and registration views; capability-gated where service support is absent. |
| `src/api.ts`, `src/api/` | API facade, response decoding, errors and transport contracts. |
| `src/contracts/` | Public wire types; proposed demo extensions remain separate. |
| `src/demo/`, `mock/`, `demo/` | Browser transport, portable mock engine, optional same-origin Node demo. |
| `tests/` | Isolated component, domain, contract and browser regression tests. |

## State and data boundaries

Workflow IDs, version IDs and run IDs are distinct. A saved version is immutable; each run references a version and an input. Transient editor state remains separate from the persisted graph so save conflicts do not silently overwrite a draft. Server payloads are decoded before entering the view model; nullable metrics are not converted into zero.

Save, upload and launch use request keys to recover ambiguous responses before submitting duplicate requests. Run status is reconciled from snapshots and an event stream. Authentication errors invalidate the session centrally, while individual screens handle field, operation and transport errors with appropriate loading and recovery states.

The normal HTTP transport communicates with public service routes. In static demo mode, the API facade instead delegates to a browser adapter backed by the portable mock engine and disposable IndexedDB state. The adapter is selected at build time; a failed network request never silently switches the connected application into mock mode. The Node demo uses the same engine behind a local HTTP and SSE interface. See [API boundaries](API.md) and [demo deployment](DEMO.md).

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
