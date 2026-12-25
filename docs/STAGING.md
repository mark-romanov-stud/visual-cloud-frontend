# AWS staging integration

The HTTP application can run locally against the HTTPS staging API. The browser sends all four API service families through a single same-origin Vite proxy. The static Interactive Demo and the local HTTP mock remain independent; this mode does not silently fall back to simulated responses.

## Start the frontend

Use Node.js 24 and run in the frontend root:

```sh
npm ci
npm run dev:staging
```

Open exactly `http://127.0.0.1:5173`. The fixed port is intentional. Stop an existing frontend dev server on this port before starting staging. The proxy uses `https://staging.synfold.net` as the upstream, preserves HTTPS certificate validation and rejects unexpected Host/Origin headers. It forces relative API URLs, regardless of local Vite service-origin variables. No local backend or Docker services are needed.

```sh
curl -i http://127.0.0.1:5173/api/v1/auth/session
```

Without a session, expect HTTP 401. API requests observed in browser developer tools should use `http://127.0.0.1:5173/api/v1/...`.

## Real CSV browser acceptance

Obtain the two authorized staging test accounts from the backend owner. The opt-in test expects a JSON file with an `accounts` array containing owner first and viewer second, each with `email` and `password`. Store the file outside the repository; never use Vite env variables for secrets. Do not commit credentials, cookies, authenticated network traces or staging user data.

With the staging server running, execute:

```sh
npx playwright install chromium
VCP_SMOKE_ACCOUNTS_FILE=/absolute/private/test-accounts.json npm run test:staging
```

If needed, set `VCP_CHROMIUM_EXECUTABLE` to an installed Chromium executable and `VCP_STAGING_WORKFLOW` to the exact seeded CSV workflow name (default: `Local smoke CSV`). The test uses two independent browser contexts, signs in, verifies session persistence, runs the same saved version on the two bundled CSV fixtures, observes actual SSE snapshots, compares downloaded bytes with expected fixtures, checks HTTP 404 for both foreign run and download links, and confirms logout. It creates two actual staging runs; do not enable it in the general CI suite or repeat it unnecessarily.

The backend owner reported passing the same Chromium flow on frontend revision `0d2a365`, backend `b136091`, executors `c5c4739` on 25 December 2026. A local proxy/login-page smoke check on this branch returned HTTP 401 and rejected an unexpected Origin with HTTP 403.

For debugging only, `VCP_STAGING_EXISTING_RUN_A=<run-id>` reuses an already completed A run instead of spending resources starting it again. The test verifies its saved version and downloaded bytes but does **not** retest its live SSE stream. Leave the variable unset for a fresh end-to-end test of both files.

### Verified on 25 December 2026

| Check | Result |
| --- | --- |
| Sign-in and reload | Passed with two distinct authorized test contexts |
| CSV A | Fresh launch reached Succeeded with SSE; a separate resumed check downloaded the 22-byte `output.csv` and matched the reference exactly |
| CSV B | Fresh launch on the same saved version reached Succeeded; eight `run_snapshot` events; 22-byte `output.csv` matched the reference exactly |
| Owner isolation | Both foreign run URLs and both output downloads returned HTTP 404 |
| Logout | HTTP 401 on the next session check |
| Browser test | 1/1 passed in resumed-A mode; no new run A was submitted in this last invocation |

SHA-256 of downloaded results: A `3eda158206cd0cf9d253a2bcc3d6f1bcdf884b1dd5df93f0bde100f05b68c37d`; B `959a834ed139a3b2ebef886ea0c589ef397d7de282b787ad4277a32b35b1a7d3`. The real API supplies `output.csv`; tests use the server-provided filename instead of assuming the mock's `result.csv`.

The current staging API is scheduled to stop on 1 January 2027 at 11:27 UTC according to the handoff. This is a dev proxy, not a production hosting solution. To prepare the connected application for a single public HTTPS origin, run `npm run build:connected`. It emits `dist/` with relative `/api/v1` URLs (no local service ports or staging hostname embedded in the API URL configuration). Serve that build and the API under the same HTTPS origin with the backend owner; preserve cookies and unbuffered SSE, route API paths before SPA fallback, and confirm the deployment origin matches the backend's `APP_ORIGIN` configuration. Keep the public backend-free demo on its existing branch. The connected build is verified locally; no public connected frontend deployment is claimed.
