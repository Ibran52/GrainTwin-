# GrainTwin backend integration

The Node/Express API is the only backend service. The backend calls Nixtla
TimeGPT directly over HTTP for optional forecasting; no Python service or
client-side provider credential is used. Node-side trend interpretation and
TimeGPT forecasts are experimental.

## Configuration and access model

- `VITE_API_BASE_URL`: API root including `/api/v1`.
- `VITE_SOCKET_URL`: Socket.IO origin, without `/socket.io`.
- Local development uses `127.0.0.1:5173`; include the exact frontend origin
  in backend `CORS_ORIGINS` (the backend defaults allow both localhost forms).
- No login, JWT, device token, or API authorization is used. All API routes,
  Socket.IO connections, and the ESP32 WebSocket are public. This is not safe
  for direct public-Internet deployment; use trusted network controls or a VPN.
- CORS and rate limits are not authentication and do not prevent non-browser
  clients from reaching the backend. Public actuator commands can operate
  connected hardware.
- Keep MongoDB and Nixtla credentials in the backend environment only, never
  in Vite variables.

## REST routes

Collection routes accept `page` and `limit` (maximum 100) and return
`{ items, pagination: { page, limit, total } }` unless otherwise noted.

| Route | Response |
|---|---|
| `GET /api/v1/health`, `GET /api/v1/health/ready` | Public liveness and readiness |
| `GET /api/v1/silos`, `POST /api/v1/silos`, `PATCH /api/v1/silos/:id`, `DELETE /api/v1/silos/:id` | Public silo management |
| `GET /api/v1/devices`, `POST /api/v1/devices`, `GET /api/v1/devices/:id`, `PATCH /api/v1/devices/:id`, `DELETE /api/v1/devices/:id` | Public device registry; no credential provisioning or rotation |
| `GET /api/v1/storage-cycles`, `POST /api/v1/storage-cycles`, `PATCH /api/v1/storage-cycles/:id`, `DELETE /api/v1/storage-cycles/:id` | Public cycle management; cycles with historical telemetry, alerts, analysis, or forecasts cannot be deleted |
| `GET /api/v1/grain-profiles` | Paginated |
| `POST /api/v1/grain-profiles`, `PATCH /api/v1/grain-profiles/:id`, `DELETE /api/v1/grain-profiles/:id` | Public grain-profile management; profiles assigned to any cycle cannot be deleted |
| `GET /api/v1/telemetry?siloId=&cycleId=&deviceId=&limit=` | Public; bounded latest records, maximum 500; cycle/silo associations checked |
| `GET /api/v1/alerts`, `GET /api/v1/alerts/:id`, `POST /api/v1/alerts/:id/acknowledge` | Public; acknowledgement emits `alert:updated` |
| `GET /api/v1/analytics/summary?siloId=&cycleId=&from=&to=` | Server-computed full-range metrics and risk counts |
| `GET /api/v1/reports?siloId=&cycleId=&from=&to=&page=&limit=` | Server-filtered report data and full-range summary; telemetry, alerts, and analyses are paginated |
| `GET /api/v1/secondary-analysis?cycleId=&limit=` | Public; cycle association checked; maximum 200 |
| `GET /api/v1/forecasts?cycleId=&limit=` | Persisted experimental TimeGPT forecasts and provider-enabled state |
| `GET /api/v1/forecasts/trends?cycleId=&metric=&limit=` | Measured observations and forecast records returned separately |
| `POST /api/v1/actuator-commands`, `GET /api/v1/actuator-commands/:commandId` | Public manual command and command status |

`AUTO` fan commands are deliberately rejected until required external climate
measurements and validated operating rules are available. The dashboard can
send manual fan, buzzer, and three-LED states from the Devices page. A command
is valid only for a connected assigned device and requires an ESP32
acknowledgement before its expiry. Separately, deterministic measured-data
risk automatically sends indicator-only commands: green/no buzzer for Safe,
yellow/no buzzer for Moderate or Insufficient Data, and red/buzzer for High or
Critical. These commands do not contain a fan state and cannot change the fan.
They are sent only when the requested indicator state changes (or a previous
command failed/expired). Manual indicator states remain until a subsequent risk
state change; experimental forecasts never trigger actuators.

## ESP32 public WebSocket contract

The dashboard must never connect to the device-ingestion gateway. The device
connects to
`wss://<backend-host>/ws/device?deviceId=<registered-device-id>`.
No authentication header, token, or handshake is used. The ID is public and
can be impersonated; this does not authenticate the physical ESP32. The gateway
accepts registered active devices assigned to a silo. Provision a device and
assign it to an active silo/cycle before sending telemetry.

### Telemetry message

Required fields and representative shape:

```json
{
  "type": "telemetry",
  "deviceId": "esp32-silo-01",
  "siloId": "64f000000000000000000001",
  "cycleId": "64f000000000000000000002",
  "messageId": "boot-7-seq-1042",
  "timestamp": "2026-01-15T12:30:00.000Z",
  "temperatureC": 24.7,
  "humidityPercent": 61.2,
  "probeTemperatureC": 24.1,
  "mq135Raw": 1320,
  "mq7Raw": 845,
  "sensorStatus": { "sht41": "ok", "ds18b20": "ok" },
  "firmwareVersion": "1.0.0",
  "deviceStatus": "normal",
  "fanState": "off",
  "fanMode": "manual",
  "leds": { "green": true, "yellow": false, "red": false },
  "buzzerState": false,
  "externalTemperatureC": 22.8,
  "externalHumidityPercent": 53.0
}
```

`deviceId`, Mongo ObjectId `siloId` and `cycleId`, unique-per-device
`messageId`, offset-aware ISO timestamp, SHT41 readings, both raw MQ ADC
readings, and `sensorStatus` are required. Optional fields are
`probeTemperatureC` (number or null), `firmwareVersion`, `deviceStatus`,
`fanState` (`on`/`off`), `fanMode` (`auto`/`manual`), `leds` (all three
booleans), `buzzerState`, and external temperature/humidity (number or null).
Unknown fields are rejected. Raw MQ values are not interpreted as ppm or gas
concentration. Timestamp must not be over five minutes in the future or older
than 30 days.

Successful persistence acknowledgement:

```json
{
  "type": "telemetry:ack",
  "messageId": "boot-7-seq-1042",
  "accepted": true,
  "telemetryId": "64f000000000000000000003",
  "receivedAt": "2026-01-15T12:30:01.000Z"
}
```

Rejected messages receive `type: "telemetry:rejected"`, `accepted: false`,
and a stable `code` where applicable (for example
`DUPLICATE_TELEMETRY`, `DEVICE_MISMATCH`, `SILO_MISMATCH`, or `INVALID_CYCLE`).
Do not retry a rejected duplicate using the same message ID. The backend
acknowledges only after successful telemetry persistence.

### Actuator command and acknowledgement

Manual command response and device WebSocket frame use this shape:

```json
{
  "type": "actuator:command",
  "commandId": "1de4f8e6-97dc-4a80-9ef7-801cd47f7289",
  "mode": "manual",
  "actuators": {
    "fan": "on",
    "buzzer": false,
    "leds": { "green": true, "yellow": false, "red": false }
  },
  "expiresAt": "2026-01-15T12:30:11.000Z"
}
```

Send the following frame after applying (or rejecting) the requested state:

```json
{
  "type": "actuator:acknowledgement",
  "commandId": "1de4f8e6-97dc-4a80-9ef7-801cd47f7289",
  "accepted": true,
  "appliedAt": "2026-01-15T12:30:03.000Z",
  "state": {
    "fan": "on",
    "buzzer": false,
    "leds": { "green": true, "yellow": false, "red": false }
  }
}
```

`state` and `appliedAt` are optional; `error` may be included (maximum 300
characters) when `accepted` is false. The backend replies with
`actuator:acknowledgement:received` after recording the acknowledgement.
Commands expire if no acknowledgement arrives in time. Firmware must ignore
expired/unknown command IDs and apply hardware-safe outputs on disconnect or
reset.

Risk-generated indicator commands use the same event and acknowledgement
lifecycle, but have `mode: "risk"`, a `riskCategory`, and only `buzzer` and
`leds` under `actuators`. Firmware must leave the fan unchanged when the fan
field is absent. The risk mapping is deterministic and based on configured
measured temperature/humidity thresholds; it is not TimeGPT/AI output.

```json
{
  "type": "actuator:command",
  "commandId": "1de4f8e6-97dc-4a80-9ef7-801cd47f7289",
  "mode": "risk",
  "riskCategory": "High",
  "actuators": {
    "buzzer": true,
    "leds": { "green": false, "yellow": false, "red": true }
  },
  "expiresAt": "2026-01-15T12:30:11.000Z"
}
```

## Nixtla forecasts

The backend sends hourly `series` data to Nixtla's `POST /v2/forecast` endpoint
using backend-only `NIXTLA_API_KEY`, `freq: "H"`, the configured model and
horizon, plus `series.sizes`, `series.start_datetime`, and `series.y`. A
forecast is created only after the configured minimum number of consecutive
hourly observations. Gaps are not synthetically filled. Forecast generation
runs asynchronously after telemetry persistence and does not delay telemetry
acknowledgements.

`GET /api/v1/forecasts?cycleId=&limit=` returns stored forecasts and whether a
provider key is configured. Each record identifies its metric, model, input
timestamp, status, forecast values, and an explicitly experimental threshold
comparison. `GET /api/v1/forecasts/trends?cycleId=&metric=&limit=` returns
measured telemetry and forecast records in separate arrays. Forecast
comparisons never replace deterministic measured-data operational alerts and
do not establish grain safety or contamination.

## Socket.IO dashboard events

- Connect with `io(url)`; no application token is used.
- Join with `room:join` and `{ siloId }` or `{ cycleId }`. The server checks
  that IDs exist and that the cycle belongs to the supplied silo. These checks
  prevent invalid room joins, not unauthorized access: the service is public.
- Events: `sensor:update`, `storage:risk`, `secondary-analysis:updated`,
  `device:status`, `actuator:command`, `actuator:acknowledgement`,
  `alert:updated`, and `forecast:updated`.
- The frontend listens for scoped updates and invalidates matching REST query
  caches. It never opens a raw ESP32 WebSocket.

## Analytics and report generation

The backend computes analytics summaries across the complete requested time
range; it does not calculate averages from the browser's limited telemetry
page. `GET /api/v1/reports` applies silo/cycle/date filters on the server and
returns summary totals plus separately paginated telemetry, alerts, and risk
analyses. CSV/PDF file formatting remains in the browser and exports the
currently loaded page; use report pagination to retrieve subsequent pages.

## Analysis limitations

Operational risk categories come from configured deterministic thresholds.
Node-side trend projections and outlier flags are experimental descriptive
statistics, not a trained/validated AI model. They do not detect mycotoxins or
confirm grain safety. Raw gas sensor values remain uncalibrated ADC readings.
