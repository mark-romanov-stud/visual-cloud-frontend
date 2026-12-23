# Interactive demonstration deployment

## What the demo provides

There are two separate demo builds of the frontend: the recommended static browser sandbox and a same-origin Node.js mock API fallback. It does not depend on the backend, executor services, PostgreSQL, AWS or a real authentication provider. It performs CSV processing locally, saves workflows and versions, streams run transitions via a browser event stream (static demo) or SSE (Node demo), and returns generated CSV downloads. Research uses the labeled static BE-11 aggregate export and synthetic example details. Registration is a form demonstration, not real account creation. Other advanced inputs are local previews; no actual cloud execution or billing occurs.

Use **Enter demo** to create a disposable visitor workspace. The initial workflow is a four-block CSV example. Open it, select sample A, run, download the result, select **New run**, and use sample B. The two downloads have different content produced by the same version. The history screen includes runs from the current visitor and labeled synthetic examples. You can also create, edit, save, rename and archive workflows. Do not upload personal or confidential data.

## Static demo (recommended)

The static mode uses the shared portable mock engine through a separate browser transport. The normal UI and response DTOs are reused. The browser simulates API responses and run events, executes the CSV operations, and stores the sandbox in IndexedDB. No API process, service worker, Netlify Function, database, or external credentials are required. Browser storage is disposable and is not an authorization boundary. A tab's workspace is keyed by its session identifier and kept in IndexedDB across page reloads. Independent browser contexts have independent workspaces. The one-hour mock session expires; signing out clears its data. Storage may be unavailable in private or restricted browser environments, in which case the demo works in memory and reload persistence is not guaranteed. The static demo does not execute in the background when the page is closed or reloaded mid-run: an interrupted run is restored with a clear failed status and can be started again. Multi-tab concurrent editing is not a supported persistence model for the static sandbox.

Node.js 24+ and npm:

```sh
npm ci
npm run build:static-demo
npm run preview:static-demo
```

For local iteration, use `npm run dev:static-demo`. The built artifacts are in `dist-static-demo/`; it contains the SPA, sample CSV files and a generated `_redirects` rule for history routing.

### Netlify via Git

1. Publish this branch as `demo` in the frontend repository.
2. In Netlify, create a project from Git and select that repository and the `demo` production branch.
3. The included [netlify.toml](../netlify.toml) sets the build command `npm run build:static-demo`, publish directory `dist-static-demo` and Node.js 24. No API environment variables, Functions or secrets are needed.
4. Deploy and open the HTTPS URL. Run the acceptance scenario below.

For manual deployment, build locally and upload the **contents of the dist-static-demo directory** (including `_redirects`). There is no long-running server to sleep or restart. Hosting quotas still apply. The actual hosted URL has not yet been verified.

### Environment modes

| Mode | Entry | Behavior |
| --- | --- | --- |
| HTTP | `npm run build` | Actual API transport; configure public service origins via `VITE_*`. |
| Development mock | `npm run dev:mock` | Same-origin Vite mock middleware for development/tests. |
| Node demo | `npm run build:demo` then `npm run start:demo` | HTTP and real SSE from the same-origin mock Node process. |
| Static demo | `npm run build:static-demo` | Browser-only transport and demo state; no backend runtime. |

The deployment mode is selected at build time, not by an implicit fallback if the real API fails. Switch to the normal HTTP build and configure the public API origin(s) when the backend is ready; previously unavailable features still follow their own API contracts and capability gates. No page or component should require mock-specific networking logic.

### Static acceptance

```sh
npx playwright install chromium
npm run build:static-demo
npm run test:static-demo
```

The test uses a strict static-only host with no API endpoints. It covers the seeded CSV workflow, visible run transitions, exact downloads for two inputs on one version, reload persistence, history, Research, UI-created workflows and rename persistence, cancel example, interrupted-run recovery, visitor isolation and the registration preview. It also checks that no API or external HTTP requests leave the browser. To check a deployed static demo, set `VCP_STATIC_DEMO_URL` to its HTTPS origin and run the same command.

## Optional Node production demo

Node.js 24+ and npm:

```sh
npm ci
npm run build:demo
npm run start:demo
```

Open [http://127.0.0.1:8080](http://127.0.0.1:8080). The server uses `dist-demo/` (not Vite dev middleware). The HTTP build and dev mock still have separate commands.

Optional local config: copy [`.env.demo.example`](../.env.demo.example) to `.env.demo.local` and adjust:

| Setting | Default | Description |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Use `0.0.0.0` on a hosted container. |
| `PORT` | `8080` | Hosted providers supply their own runtime port. |
| `DEMO_PUBLIC_ORIGIN` | `http://127.0.0.1:8080` | Exact public origin, no path. Set to the deployed HTTPS origin on other hosts. Render supplies `RENDER_EXTERNAL_URL` automatically. |

No real API URLs, credentials or cloud keys are required. The demo build always uses relative `/api/v1` routes.

## Optional Node web service (Render)

Connect the frontend repository to Render and select **Web Service**, Docker runtime and the demo branch. The included [Dockerfile](../Dockerfile) builds the demo and serves the production bundle. Alternatively use [the Blueprint](../render.yaml), which defines one free web service with the health check `/healthz`.

Manual Node runtime settings, if preferred:

- Build: `npm ci --include=dev && npm run build:demo`
- Start: `npm run start:demo`
- Node: 24 or later
- `HOST=0.0.0.0`; use the provider's `PORT` and exact HTTPS public origin.
- Health check: `/healthz`

Use a single running instance; the mock database is intentionally in memory. Free-tier services may sleep and restart, destroying the sandbox; open the link shortly before the demonstration and start a fresh workspace if needed. Other long-running Node/Docker hosts can run the same package. The Node build specifically requires a persistent Node process. Use the separate static build above for plain Netlify hosting.

## Node demo safeguards and scope

Each login creates a separate visitor workspace, including a seeded workflow. The session expires after one hour; signing out or restarting the process discards it. Uploads are limited to 256 KiB and each visitor has bounded workflow, run and file resources. These limits are intentional for public synthetic data; they are not the real API's capacity. The server validates the configured same origin for mutations, uses secure cookies over HTTPS, and serves the SPA and mock API under one origin. This is a review/demo environment, not a production-grade authorization or storage system.

## Verification

[GitHub Actions demo verification](../.github/workflows/demo.yml) installs locked dependencies, builds all three production modes, installs Chromium and tests the demo on pushes and pull requests to the `demo` branch, or manual dispatch. It does not need a real backend or secrets. Hosted CI has not yet run.

```sh
npx playwright install chromium
npm run build:demo
npm run test:demo
```

The test starts an isolated built demo server and checks one-click login, sample A and B on one immutable workflow version, distinct run/input IDs, SSE, exact download bytes, History, Research, registration route, session isolation and rejection of an unrelated origin. To run against an authorized deployed demo, set `VCP_DEMO_URL=https://your-demo-host` and execute `npm run test:demo`. Use only the bundled synthetic data. See [verification and acceptance](ACCEPTANCE.md) for recorded test results, including the distinction between local HTTP execution and the demonstration.

References: [Netlify build configuration](https://docs.netlify.com/build/configure-builds/overview/), [Netlify SPA hosting](https://docs.netlify.com/build/configure-builds/javascript-spas/), [Render web services](https://render.com/docs/web-services), [free instance limitations](https://render.com/docs/free), [Netlify server limits](https://docs.netlify.com/build/server/limits/).
