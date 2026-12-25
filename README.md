# Visual Cloud Platform

Visual Cloud Platform is a browser-based workspace for creating and running reusable file-processing workflows. Instead of writing a separate script for every input, users assemble a graph of operations, save a version of that graph, select a file and an execution priority, and monitor the resulting run.

This repository contains the React frontend, a development mock, API contracts and automated tests. The connected application supports sequential CSV workflows; the demonstration also illustrates workflow management, registration, history and research views.

## Features

| Area | Capability |
| --- | --- |
| Workspace | Create, edit, save and reopen versioned workflows. |
| Workflow editor | Compose operations (validation, filtering, transformation, export) and configure their parameters. |
| Execution | Select a file, check input compatibility, compare forecast priorities and start a run. |
| Monitoring | Track run and block status, inspect metrics and errors, and download available results. |
| Reuse | Process another input through the same saved workflow version. |
| Research | Review the published CSV experiment aggregates; illustrative individual runs are labeled as synthetic. |

Desktop and tablet support workflow authoring. The phone layout focuses on opening and executing saved workflows, monitoring results and navigation. See the [usage guide](docs/USAGE.md) and [design documentation](docs/DESIGN.md).

## Quick start

Requirements: Node.js 24+ and npm.

For a connected environment, copy the example environment file and configure the public API origins according to [local API setup](docs/LOCAL-STACK.md):

```sh
npm ci
cp .env.example .env.local
npm run dev -- --port 5173 --strictPort
```

For frontend development independently of backend services, start the local HTTP mock:

```sh
npm run dev:mock -- --port 5174 --strictPort
```

Open the URL printed by Vite. The local mock accepts the synthetic test account described in [local API setup](docs/LOCAL-STACK.md); no actual credentials or cloud services are required.

The separately published **demo** branch provides the self-contained Interactive Demo, including the static browser sandbox and Netlify deployment configuration. It builds on the same frontend and contracts.

## AWS staging

For the connected HTTPS test environment, run `npm run dev:staging` and follow the [staging integration and browser acceptance guide](docs/STAGING.md).

## Development and API integration

| Command | Purpose |
| --- | --- |
| `npm run dev:mock -- --port 5174 --strictPort` | Development server with local HTTP mock |
| `npm run dev -- --port 5173 --strictPort` | Frontend connected to the HTTP API |
| `npm run check` | TypeScript verification |
| `npm run build` | Production HTTP application |

For a connected environment, copy [`.env.example`](.env.example) to `.env.local` and follow the [local API setup](docs/LOCAL-STACK.md). Never store credentials in Vite environment variables; client-side variables are embedded in the bundle.

## Tests

```sh
npm run check
npm run build
npx playwright install chromium
```

For component and full frontend regression commands, see [testing and acceptance](docs/ACCEPTANCE.md). The repository includes isolated component tests, domain and contract checks, and browser workflows. Production demo smoke tests are available on the separate demo branch.

## Documentation

- [Usage and user journeys](docs/USAGE.md)
- [Architecture and technology choices](docs/ARCHITECTURE.md)
- [API integration and data contracts](docs/API.md)
- [Design system and adaptive layouts](docs/DESIGN.md)
- [Testing and acceptance criteria](docs/ACCEPTANCE.md)
- [Local API environment](docs/LOCAL-STACK.md)
- [Test data and research provenance](fixtures/README.md)

The [acceptance specification](docs/ACCEPTANCE.md#requirements-traceability) maps frontend and adaptive UI requirements to implementation and verification evidence.
