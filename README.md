# job-platform-web

React, TypeScript and Vite web client of the Vietnam Job Platform (product name Vialo).
It serves candidates, recruiters and admins, in Vietnamese, and calls every service through the API gateway.

## Run

Requires Node.js 20.19 or newer and a gateway on `http://localhost:5000` (start the stack from `job-platform-infra`).

```bash
npm ci
cp .env.example .env
npm run dev          # http://localhost:5173
```

Without a backend, set `VITE_ENABLE_MOCKS=true` to use local mock data.

## Test

```bash
npm run lint
npm run build
npx playwright install chromium   # once
npm run shots                     # browser specs against mock data
npm run e2e:no-mocks              # checks that no mock data shows when the API answers
```

## Configuration

Set these in `.env`; `.env.example` lists them all.

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_GATEWAY_URL` | `http://localhost:5000` | Target of the dev server proxy |
| `VITE_API_BASE_URL` | `/api` | API prefix, fixed at build time |
| `VITE_ENABLE_MOCKS` | `false` | Fall back to mock data on network errors and 5xx, never on 4xx |
| `VITE_ENABLE_NOTIFICATION_WS` | `false` | Realtime notifications over `/ws/notifications` |

`npm run sync:seed` refreshes the mock job data from a `job-platform-crawler` clone next to this one.

## More

- Full stack and deployment: [job-platform-infra](https://github.com/dut-pbl6-2026/job-platform-infra#readme)
- Specification: [job-platform-docs](https://github.com/dut-pbl6-2026/job-platform-docs)
- Conventions: `AGENTS.md`; product brief: `PRODUCT.md`
