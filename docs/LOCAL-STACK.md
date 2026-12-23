# Optional local HTTP stack

The development mock is independent of these services. The separately published demo branch provides an interactive review environment. For real local CSV, use the versioned [backend Quick Start](https://github.com/andreikanavalausdc/visual-cloud-backend/tree/46a6bd5) and [executor repository](https://github.com/andreikanavalausdc/visual-cloud-executors/tree/5d9165a). Clone the sibling projects only if authorized to access them. Follow their own env examples and provisioning instructions, never commit env or private credentials.

The development mock supports the synthetic account `demo@example.test` / `demo-password` (local only; neither value is a real account credential).

Run backend from its checkout with `npm ci` and `npm run serve:all` after the documented local env and database setup; run executor per repo instructions (`npm ci`, `npm run build`, `npm run start:local`). The CSV local stack previously used Postgres 5434; Auth 3000, Users 3001 (internal), Workflows 3002, Uploads 3003, Runs 3004, executor 3005 (internal). Keep all on 127.0.0.1. Create a test account through authorized backend provisioning, or obtain it from the owner. Its credentials are not part of this repository.

Copy frontend .env.example to .env.local, set APP_ORIGIN on the backend to the exact frontend origin (http://127.0.0.1:5173 by default), then run the frontend in HTTP mode. The unauthed session GET should return 401 AUTH_REQUIRED. See [public API](API.md) and [README](../README.md).

Public deployment is separate. A shared HTTPS origin for SPA and /api/v1 is preferred for cookie/SSE behavior; proxy must not buffer SSE. A public endpoint must be provided by the backend deployment. No AWS credentials or cloud infrastructure are needed for the development mock.
