# Frontend architecture

This repository runs independently in deterministic mock mode. Mock scenarios are synthetic and stored in repository-local fixtures. BE-11 observed aggregates are a separately labeled static export. Live HTTP mode is optional and requires separately configured sibling services; credentials must never be placed in `VITE_*` settings.

## User flow and boundaries

```mermaid
flowchart TD
  Browser[Browser] --> Main[src/main.tsx: session, routes, navigation]
  Main --> API[src/api.ts: origin selection, fetch, errors]
  API --> Contracts[src/contracts: public wire types]
  Main --> Workflows[workflows: list, graph editor, saved versions]
  Workflows --> WorkflowAPI[src/workflows/api.ts]
  Main --> Launch[launch: CSV upload, preflight, forecast, submit]
  Launch --> LaunchAPI[src/launch/api.ts]
  Main --> Runs[runs: snapshot, SSE, details, artifacts]
  Runs --> RunBoundary[src/api.ts and src/contracts/runs.ts]
  Main -. mock/dev only .-> History[history]
  Main -. mock/dev only .-> Research[research]
  Main --> Registration[registration: mock layout only]
  WorkflowAPI --> API
  LaunchAPI --> API
  RunBoundary --> API
  API --> Mock[Local Vite mock and fixtures]
  API --> HTTP[Optional public service origins]
```

`main.tsx` owns session lifecycle, guarded navigation, and the application shell. Feature modules own screen state and call their API boundary. `src/contracts/` defines public wire types. Runtime decoders stay at feature boundaries, with separate UI models where names or semantics differ. Mock-only proposal types are separate from confirmed HTTP contracts. History, Research, and Registration load only in development mock mode.

The saved workflow path goes from the list to an exact workflow version, then through CSV selection, preflight, forecast, submission, snapshot and SSE updates, node details, and download for that run. Workflow and version IDs differ. Research shows synthetic examples and a separate static BE-11 export of observed CSV aggregates with modeled tariffs. IMAGE and BE-13 are deferred.

## UI stack

- React 19 provides the component and state model; Vite 8 serves development and builds the browser bundle.
- MUI provides form and interaction primitives; project CSS defines visual styling and responsive treatment.
- React Flow (`@xyflow/react`) renders and edits workflow graphs, including node and edge interactions.

These describe the current implementation and its library rationale, not requirements for backend services.

## Evidence and limits

See [acceptance evidence](ACCEPTANCE.md), [mock verification instructions](../README.md). The [design package](DESIGN.md) includes the local tablet generator and previews. Audit coverage is limited to tested viewport, keyboard and flow checks.
