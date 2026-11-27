# GrainTwin Node backend

The backend is a Node.js/TypeScript Express service using MongoDB/Mongoose,
Socket.IO, and a WebSocket gateway for ESP32 telemetry. It does not provide
application, user, or device authentication: REST endpoints, Socket.IO
connections, and device WebSockets are public. This is an intentional
development/research configuration, not safe for direct public-Internet
deployment. Place it behind a private network, VPN, or trusted network access
control before connecting real actuators or sensitive silo data.

TimeGPT forecasting calls the Nixtla HTTP API directly from Node; there is no
Python service. Forecasting is disabled unless `NIXTLA_API_KEY` is configured
in the backend environment. The key must never be placed in frontend variables.

## Local setup

Requirements: Node.js 22+, MongoDB (local or Atlas), and npm.

1. Copy `.env.example` to `.env` and set `MONGODB_URI`. Set `NIXTLA_API_KEY`
   only when using TimeGPT.
2. Install and start:

   ```powershell
   npm ci
   npm run dev
   ```

3. Use `GET /api/v1/health` for liveness and
   `GET /api/v1/health/ready` for MongoDB readiness.

To populate the dashboard with 12 clearly labeled demo silos and their related
profiles, devices, active cycles, recent telemetry, and open alerts, run
`npm run seed:demo` from `backend/`. This command writes to the MongoDB database
configured for the backend; it does not run automatically. Re-running it
refreshes the demo telemetry and alerts without deleting unrelated records.

The checked-in frontend defaults use
`VITE_API_BASE_URL=http://127.0.0.1:3000/api/v1` and
`VITE_SOCKET_URL=http://127.0.0.1:3000`. The backend development CORS defaults
allow both `http://localhost:5173` and `http://127.0.0.1:5173`. The dashboard
does not connect to `/ws/device`.

## Public endpoints and transport

- REST: all routes under `/api/v1` are unauthenticated; request schemas,
  database association checks, rate limits, and CORS still apply.
- ESP32: `ws://<host>/ws/device?deviceId=<registered-device-id>` locally, or
  `wss://...` behind TLS. No token or authentication handshake is used. Only
  active devices assigned to a silo are accepted, but a device ID is not a
  secret and does not prove device identity.
- Socket.IO: connections are unauthenticated. `room:join` validates silo and
  cycle existence and association, but room identifiers are not access
  controls.
- Actuator commands are publicly callable. `AUTO` is disabled; manual commands
  require a connected device, expire, and require device acknowledgement.
  Deterministic measured-data risk automatically commands the LEDs and buzzer
  for connected devices; the fan remains manual. Manual indicator changes stay
  in place until the risk category changes. Keep the service on a trusted
  network and use hardware-safe defaults.

The frontend never connects to the ESP32 gateway. See
[the integration contract](../Frontend/API_INTEGRATION_MAPPING.md) and
[OpenAPI document](./docs/openapi.yaml) for schemas and event details.

## Forecasting

- Forecasts are scheduled after telemetry persistence and never block the
  telemetry acknowledgement.
- Input is aggregated to consecutive hourly means. The default minimum is 24
  hours of continuous observations; gaps or short history return an explicit
  `insufficient_history` status without synthetic data filling.
- Temperature and humidity are forecast separately through Nixtla's documented
  `POST /v2/forecast` contract. Forecasts are persisted and available through
  `GET /api/v1/forecasts?cycleId=&limit=` and
  `GET /api/v1/forecasts/trends?cycleId=&metric=&limit=`.
- Forecast threshold comparisons are experimental and separate from
  deterministic, measured-data operational alerts. They do not detect
  mycotoxins or confirm grain safety. Raw MQ readings remain ADC counts, not
  calibrated gas concentrations.
- Reference: [Nixtla TimeGPT API schema](https://github.com/Nixtla/nixtla/blob/main/timegpt-docs/openapi.json)
  and [TimeGPT quickstart](https://nixtla.io/docs/forecasting/timegpt_quickstart).

## Production and deployment notes

- Do not expose this unauthenticated service directly to the Internet. Enforce
  network-level access controls, especially for actuator routes and `/ws/device`.
- For Render, set `NODE_ENV=production`, `MONGODB_URI`, exact `CORS_ORIGINS`,
  actuator timeout values, and optional Nixtla settings in the service's secret
  environment. Use `npm ci`, `npm run build`, then `npm start`.
- Use MongoDB Atlas with TLS, least-privilege database credentials, restricted
  network access, and tested backup/restore procedures. Never put Atlas or
  Nixtla credentials in frontend variables.
- Serve behind HTTPS/WSS and configure the proxy to preserve WebSocket
  upgrades. HTTPS encrypts traffic but does not add authentication.
- Mongoose declares unique and query indexes. Verify indexes before sending
  production telemetry; do not use `syncIndexes()` as an unreviewed migration.
- `GET /api/v1/health` is liveness; `/api/v1/health/ready` returns 503 when
  MongoDB is unavailable. Configure actuator TTL and acknowledgement timeout
  conservatively.

## Commands

```powershell
npm run typecheck
npm test
npm run build
```
