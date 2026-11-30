# GrainTwin Testing Report

Run date: 2026-11-26

The project is organized under the `GrainTwin` root with sibling `Frontend`
and `backend` directories. The backend is Node.js/TypeScript only; there is no
Python or separately deployed AI service.

## Verification results

| Area | Command | Result |
|---|---|---|
| Backend typecheck | `npm run typecheck` in `backend` | Passed |
| Backend integration tests | `npx vitest run --pool=forks --maxWorkers=1 --minWorkers=1` in `backend` | Passed: 9 tests covering configured CORS origins, frontend CRUD/read route contracts, server-side analytics/report filters and summaries, public device provisioning, Socket.IO room association checks, telemetry validation/persistence/duplicate rejection, manual actuator acknowledgements, deterministic-risk LED/buzzer commands that leave the fan untouched, and mocked forecast success, insufficient history, and provider errors |
| Backend production build | `npm run build` in `backend` | Passed |
| Frontend lint | `npm run lint` in `Frontend` | Passed with zero warnings |
| Frontend tests | `npm test` in `Frontend` | Passed: 15 tests across 4 files |
| Frontend production build | `npm run build` in `Frontend` | Passed; Vite reports a non-blocking chunk over its 500 kB advisory threshold |
| Frontend E2E | `npm run test:e2e` in `Frontend` | E2E TypeScript check passed; all 5 Playwright journeys were skipped because staging configuration and required test data were unavailable |

Backend integration tests use MongoDB Memory Server and a local WebSocket
server. Forecast provider calls were mocked. No production database, live
Nixtla request, Render service, or physical ESP32 was used.

## Not verified

- Production deployment, MongoDB Atlas connectivity, HTTPS/WSS configuration,
  and production secret provisioning.
- Hardware behavior and firmware interoperability on a physical ESP32.
- Playwright staging journeys requiring configured seeded silos, telemetry,
  alerts, and disposable CRUD fixtures.
- Live Nixtla forecasting, which requires a valid backend-only API key.

## Deployment

- Frontend: copy `Frontend/.env.example` to the frontend deployment environment,
  set `VITE_API_BASE_URL` to the deployed API base ending in `/api/v1` and
  `VITE_SOCKET_URL` to the Socket.IO origin. Run `npm ci` and `npm run build`
  in `Frontend`, then publish `Frontend/dist`.
- Backend: follow [`backend/README.md`](../backend/README.md) for environment
  variables, MongoDB Atlas, Render, health checks, HTTPS/WSS, and production
  startup. The backend currently has no application or device authentication;
  do not expose it directly to the public Internet.
