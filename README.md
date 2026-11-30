# GrainTwin

GrainTwin is an ESP32-S3 grain storage monitor with a FastAPI service, a
PostgreSQL telemetry store, a replaceable inference module, and a React +
TypeScript dashboard.

## Architecture in this starter

```mermaid
flowchart LR
  S[ESP32-S3 sensors] -->|HTTP telemetry POST| API[FastAPI]
  API --> FE[Temperature + moisture inputs]
  FE --> M[Huber Gradient Boosting model or formula fallback]
  M --> T[Remaining lifespan in days]
  T --> R[Risk tiers<br/>critical / moderate / low]
  R -->|Actuator command JSON| S
  API --> DB[(PostgreSQL telemetry + device state)]
  DB --> Q[Dashboard API]
  Q --> UI[React + TypeScript dashboard]
  UI -->|Manual actuator overrides| API
  NB[ml/Graintwin.ipynb] -. training source .-> M
```

The ESP32 reads SHT41 relative humidity, DS18B20 temperature, and raw MQ-135
and MQ-7 ADC values every ten seconds. FastAPI loads the saved Huber model at
startup when available, builds its seven expected features, stores each sample,
and returns predicted remaining lifespan plus actuator states in the same HTTP response.
The firmware applies those states to the fan relay, light relay, indicators,
and buzzer. The fan can be switched manually at any time when there is no
active alert. Critical fallback risk or moisture above the configured 14%
threshold forces the fan on; the user's manual fan preference resumes after
the alert clears. Other actuators retain the dashboard's automatic/manual mode.

## Model pipeline

At FastAPI startup, `LifespanModel` loads
`backend/models/graintwin_lifespan_model.joblib` once using joblib. Set
`MODEL_PATH` to use a `.pkl` or another artifact path. The loader checks that
the artifact is a Huber `GradientBoostingRegressor` with the expected seven
features in order. Missing files, incompatible packages, or a blocked native
DLL are logged and leave the API running with the deterministic formula
fallback. `GET /api/v1/model` reports the selected mode and any load error.
The model was serialized with scikit-learn 1.6.1; that version is pinned in
`backend/requirements.txt`, along with pandas for inference. Use Python 3.11 or
3.12 for the local Windows environment and install those requirements in a
clean venv.

On Windows systems where Application Control blocks SQLAlchemy's compiled
extension, install its pure-Python build before the backend requirements:

```powershell
$env:DISABLE_SQLALCHEMY_CEXT = "1"
python -m pip install --force-reinstall --no-cache-dir --no-binary=SQLAlchemy "SQLAlchemy>=2.0,<3.0"
Remove-Item Env:DISABLE_SQLALCHEMY_CEXT
python -m pip install -r backend/requirements.txt
```

For normal readings the feature order is `Temperature_C`,
`Grain_Moisture_Pct`, `Zone_Code`, `Trap_Code`, `Severity_Weight`,
`Hygrothermal_Index`, `Excess_Moisture`. The standalone
`POST /api/v1/inference` endpoint uses the same EMC and feature pipeline as
telemetry ingestion, and returns lifespan, score, risk tier, and inference mode.
The formula fallback is `temp_stress = max(0, temp_c - 10) * 5.5`,
`moisture_stress = max(0, moisture_pct - 10) * 35`, with a 300-day baseline.

Before ML inference, a hard safety rule checks the greater of SHT41 air and
DS18B20 grain temperature. EMC above the configured 14% threshold or either
temperature above 30°C forces Critical tier 2, marks `safety_override`, and
turns the fan on without calling the model. The supplied artifact is Tuned
Huber Gradient Boosting, not XGBoost.

SHT41 air temperature and RH are sent as separate telemetry fields. FastAPI
estimates hard-wheat EMC with the Modified Henderson coefficients, converts
the equation's dry-basis result to percent wet basis, and stores the original
RH plus the estimate. Estimates below 8% or above 25% (or invalid sensor input)
are flagged and replaced with an 11% safe default before the lifespan fallback
runs. EMC is an equilibrium estimate: transient air RH may not match the grain
until the air and grain have approached equilibrium. The coefficients assume
hard wheat; other grain types need their own coefficients.

The source notebook is `ml/Graintwin.ipynb`. It reports held-out R² 0.648, MAE
41.24 days, risk-tier accuracy 67.9%, and unseen-silo R² -0.158. Its trained
moisture values were 9.08–13.10%, while the SHT41 measures relative humidity,
not direct grain moisture. Inputs outside the notebook's observed temperature
or moisture ranges are flagged. Out-of-range readings inhibit automatic LED
and buzzer alerts, while the fan's separate critical-risk/moisture override
remains active. Calibrate or replace the moisture input before relying on
automatic control.

The ESP32 still sends zone/trap/severity metadata for a future trained-model
pipeline. These values are not used by the fallback and are not measured by the
listed sensors. `FAN_MOISTURE_THRESHOLD_PCT` configures the automatic fan
threshold (default `14.0`). The SHT41 reading is relative humidity; calibrate it
to grain moisture or adjust the threshold to match the actual input before
connecting the automatic fan control.

## Start the backend and database

Install Docker Compose, then from the repository root:

```sh
docker compose up --build
```

The API listens on all interfaces at port 8000. On this PC, open
`http://192.168.2.203:8000` or `http://192.168.2.203:8000/docs`; local-only
access through `http://localhost:8000` also works. PostgreSQL runs on port
5432. The compose credentials and `change-me-before-deploying` device token
are development defaults. Change them before deployment. The backend can also
run directly with Python using `backend/requirements.txt`; without
`DATABASE_URL`, it uses a local SQLite database. Set `DEVICE_TOKEN` in `.env`;
device-authenticated routes fail closed when it is missing.

From the repository root in PowerShell, start the backend with:

```powershell
.\.venv311\Scripts\Activate.ps1
python -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000
```

For a host-run backend using PostgreSQL, the app uses the pure-Python `pg8000`
driver for `postgresql://` URLs. For Supabase, use the connection details from
its dashboard and add `?sslmode=require`; URL-encode special characters in the
username or password.

## Start the dashboard

```sh
cd frontend
npm ci
npm run dev
```

The checked-in `frontend/.env.example` documents the LAN API and WebSocket
URLs; `frontend/.env.local` supplies them for this workstation. The current
WebSocket route is `/api/v1/ws` (not `/ws`). Open `http://192.168.2.203:5173`
from another device on the same Wi-Fi, or `http://localhost:5173` on this PC.
Vite must be restarted after editing its environment file.

## Configure and flash the ESP32-S3

Wi-Fi credentials are provisioned on the device and stored in ESP32 NVS;
firmware does not contain a home Wi-Fi password or backend device token. On
first boot, connect to the WPA2-protected `GrainTwin_Setup` access point, open
`http://192.168.4.1`, scan/select a 2.4 GHz network, then enter its password,
backend telemetry URL `http://192.168.2.203:8000/api/v1/telemetry`, and the
same device token configured as backend `DEVICE_TOKEN`. `192.168.4.1` is only
the ESP32 setup AP address; it is not the backend address. If the captive page
does not open automatically, browse to that address manually. The token is
stored in NVS and is not printed or displayed back by the portal.

The setup AP password and optional HTTPS CA belong in the ignored local file
`include/graintwin_secrets.h`; start from
`include/graintwin_secrets.example.h` if that local file is missing, then set a
unique AP password of at least 8 characters. Do not commit the secrets file.
On a fresh checkout, copy the example with
`Copy-Item .\include\graintwin_secrets.example.h .\include\graintwin_secrets.h`
before building. The captive portal stays available until Wi-Fi setup succeeds
or the user resets the configuration; each connection attempt times out after
the configured 30 seconds.
On the ESP32-S3 DevKitC-1, hold BOOT (GPIO0) for 5 seconds while the firmware
is running to clear Wi-Fi credentials and reopen the portal. This preserves
the backend URL/token and all sensor configuration. Provisioning retries the
saved network with bounded exponential backoff and opens the recovery portal
after repeated failures.

The sensor loop and local fan safety override continue while Wi-Fi is down or
the portal is active. HTTP telemetry runs in a separate FreeRTOS task, uses a
3-second request/connect timeout, and retries with backoff. The local fan
override follows the backend's 30 °C and 14% moisture safety thresholds. The
firmware sends only fields accepted by `TelemetryIn`; it does not invent
timestamp, battery, or connection fields.

For a publicly hosted HTTPS backend, add its trusted root CA PEM as
`GRAINTWIN_BACKEND_ROOT_CA` in `include/graintwin_secrets.h`. HTTPS is rejected
until a CA is configured and system time has synchronized; certificate
verification is never disabled. A local development backend must use the PC's
LAN IP and HTTP, not `localhost`.

The default PlatformIO environment is `esp32-s3-devkitc-1` with Arduino. GPIO
assignments for sensors, relay, buzzer, and LEDs are unchanged; GPIO0 is the
existing BOOT button used for Wi-Fi reset. Check electrical compatibility
before wiring. Relay boards may be active-low, in which case invert the relay
output logic in `src/main.cpp`.

See [HARDWARE.md](HARDWARE.md) for the full pin table, voltage divider, pull-up,
relay, and buzzer driver wiring notes.

```sh
pio run
pio run --target upload
pio device monitor
```

On Windows, run these from the repository root after installing the PlatformIO
CLI (`pio`) or using the PlatformIO terminal in VS Code. `pio run` builds;
`pio run --target upload` flashes the connected board.

At 115200 baud, expected Serial Monitor output is similar to:

```text
GrainTwin firmware starting.
Provisioning portal active: SSID GrainTwin_Setup, IP 192.168.4.1
Wi-Fi connected; IP: 192.168.x.x
Telemetry accepted (HTTP 200).
```

Wi-Fi passwords and backend tokens are never printed.

### Hardware acceptance checklist

- On a fresh device, verify `GrainTwin_Setup` appears and is protected by the
  password configured in `include/graintwin_config.h`.
- Join the AP from a phone, open `http://192.168.4.1`, scan/select a 2.4 GHz
  network, enter Wi-Fi credentials, backend URL, and backend device token.
- Verify connection status and backend HTTP success, then reboot and confirm
  automatic Wi-Fi reconnection without reopening the portal.
- Submit an incorrect Wi-Fi password and confirm the portal stays available
  and previously saved credentials are not overwritten.
- Turn off/restart the router and backend separately; verify retries recover
  without stopping sensor sampling. Confirm the local fan safety override with
  a safe sensor test; do not heat or wet stored grain to force a threshold.
- Hold BOOT/GPIO0 for 5 seconds while running; verify Wi-Fi credentials clear,
  the portal opens, and backend URL/token remain configured.

The firmware was compiled for ESP32-S3 DevKitC-1, but no physical board,
router, sensor, relay, or captive-portal client was available for hardware
acceptance testing.

The dashboard opens `ws://192.168.2.203:8000/api/v1/ws` (or `wss://` under
HTTPS). The server sends an initial device/telemetry snapshot, then broadcasts
each saved ESP32 reading and actuator state immediately. Dashboard actuator
controls use the existing HTTP `PUT /api/v1/devices/{device_id}/actuators`
endpoint; the backend broadcasts the resulting state over the WebSocket.
WebSocket reconnects use exponential backoff with jitter.

The HTTP API includes `GET /health`, `GET /api/v1/model`,
`GET /api/v1/devices`, `GET /api/v1/telemetry`, and authenticated
`POST /api/v1/telemetry`, and
`PUT /api/v1/devices/{device_id}/actuators`. ESP32 telemetry POST responses
carry current actuator states, which firmware applies locally; dashboard
commands are persisted by the backend and included in subsequent telemetry
responses. The dashboard uses HTTP for actuator commands and the WebSocket for
live data and backend state broadcasts.

If Windows Firewall blocks access from the phone or ESP32, allow inbound TCP
port 8000 on the Private network profile in an elevated PowerShell window:

```powershell
New-NetFirewallRule -DisplayName "GrainTwin FastAPI (Private)" -Direction Inbound -Protocol TCP -LocalPort 8000 -Action Allow -Profile Private
```

An async worker in this API process can call
`await dashboard_connections.broadcast(event)`. A synchronous worker can call
`publish_from_worker(event)` after it commits the record. The connection manager
is process-local; if the API runs with multiple worker processes or replicas,
add Redis Pub/Sub (or another shared event bus) so each worker can reach clients
connected to the other processes.
