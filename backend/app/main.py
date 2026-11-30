import asyncio
import hmac
import json
from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi import WebSocket, WebSocketDisconnect
from sqlalchemy import inspect, select, text
from sqlalchemy.orm import Session

from .config import settings
from .database import Base, SessionLocal, engine, get_db
from .inference import calculate_grain_moisture, lifespan_model, model_info, predict_lifespan
from .models import Device, Telemetry, utc_now
from .schemas import ActuatorUpdate, DeviceOut, TelemetryIn, TelemetryOut

Base.metadata.create_all(bind=engine)
with engine.begin() as connection:
    migrations = {
        "devices": {
            "fan_manual": "BOOLEAN NOT NULL DEFAULT FALSE",
            "relative_humidity_pct": "FLOAT",
            "grain_temperature_c": "FLOAT",
            "moisture_estimate_out_of_range": "BOOLEAN NOT NULL DEFAULT FALSE",
            "risk_tier": "INTEGER NOT NULL DEFAULT -1",
            "safety_override": "BOOLEAN NOT NULL DEFAULT FALSE",
            "inference_mode": "VARCHAR(24) NOT NULL DEFAULT 'formula_fallback'",
        },
        "telemetry": {
            "relative_humidity_pct": "FLOAT",
            "grain_temperature_c": "FLOAT",
            "moisture_estimate_out_of_range": "BOOLEAN NOT NULL DEFAULT FALSE",
            "risk_tier": "INTEGER NOT NULL DEFAULT -1",
            "safety_override": "BOOLEAN NOT NULL DEFAULT FALSE",
            "inference_mode": "VARCHAR(24) NOT NULL DEFAULT 'formula_fallback'",
        },
    }
    for table_name, columns_to_add in migrations.items():
        existing_columns = {
            column["name"] for column in inspect(connection).get_columns(table_name)
        }
        for column_name, sql_type in columns_to_add.items():
            if column_name not in existing_columns:
                connection.execute(text(
                    f"ALTER TABLE {table_name} ADD COLUMN {column_name} {sql_type}"
                ))
@asynccontextmanager
async def lifespan(app: FastAPI):
    await asyncio.to_thread(lifespan_model.load, settings.model_path)
    yield


app = FastAPI(title="GrainTwin API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class DashboardConnectionManager:
    """Tracks dashboard sockets and broadcasts JSON events to this API worker."""

    def __init__(self) -> None:
        self.connections: set[WebSocket] = set()
        self.broadcast_lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.connections.add(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        self.connections.discard(websocket)

    async def broadcast(self, event: dict) -> None:
        async with self.broadcast_lock:
            stale: list[WebSocket] = []
            for websocket in tuple(self.connections):
                try:
                    await websocket.send_json(event)
                except (OSError, RuntimeError, WebSocketDisconnect):
                    stale.append(websocket)
            for websocket in stale:
                self.disconnect(websocket)


dashboard_connections = DashboardConnectionManager()
_dashboard_event_loop: asyncio.AbstractEventLoop | None = None


def publish_from_worker(event: dict) -> None:
    """Schedule a broadcast from a synchronous worker on this API process loop."""
    if _dashboard_event_loop and _dashboard_event_loop.is_running():
        asyncio.run_coroutine_threadsafe(dashboard_connections.broadcast(event), _dashboard_event_loop)


def verify_device_token(authorization: str | None) -> None:
    if not settings.device_token:
        raise HTTPException(status_code=503, detail="Device authentication is not configured")
    expected = f"Bearer {settings.device_token}"
    if authorization is None or not hmac.compare_digest(authorization, expected):
        raise HTTPException(status_code=401, detail="Invalid device token")


def fan_auto_override(device: Device) -> bool:
    moisture_triggered = (
        device.grain_moisture_pct is not None
        and device.grain_moisture_pct > settings.fan_moisture_threshold_pct
    )
    temperatures = [value for value in (device.temperature_c, device.grain_temperature_c)
                    if value is not None]
    temperature_triggered = max(temperatures, default=float("-inf")) > 30.0
    return device.safety_override or device.risk_level == "critical" or moisture_triggered or temperature_triggered


def device_output(device: Device) -> DeviceOut:
    return DeviceOut(
        device_id=device.device_id,
        last_seen=device.last_seen,
        control_mode=device.control_mode,
        temperature_c=device.temperature_c,
        relative_humidity_pct=device.relative_humidity_pct,
        grain_temperature_c=device.grain_temperature_c,
        grain_moisture_pct=device.grain_moisture_pct,
        moisture_estimate_out_of_range=device.moisture_estimate_out_of_range,
        remaining_lifespan_days=device.remaining_lifespan_days,
        risk_level=device.risk_level,
        risk_tier=device.risk_tier,
        safety_override=device.safety_override,
        inference_mode=device.inference_mode,
        model_input_in_range=device.model_input_in_range,
        fan_auto_override=fan_auto_override(device),
        mq135_raw=device.mq135_raw,
        mq7_raw=device.mq7_raw,
        actuators={key: getattr(device, key) for key in
                   ("fan", "light", "green_led", "yellow_led", "red_led", "buzzer")},
    )


def telemetry_event(device: Device, sample: Telemetry) -> dict:
    sample_data = TelemetryOut.model_validate(sample).model_dump(mode="json")
    return {
        "type": "telemetry",
        "device": device_output(device).model_dump(mode="json"),
        "sample": sample_data,
        "live": {
            "temperature_c": sample.temperature_c,
            "humidity_pct": sample.relative_humidity_pct,
            "grain_moisture_pct": sample.grain_moisture_pct,
            "mq135_raw": sample.mq135_raw,
            "mq7_raw": sample.mq7_raw,
            "hygrothermal_index": (
                sample.temperature_c * sample.grain_moisture_pct
                if sample.temperature_c is not None and sample.grain_moisture_pct is not None
                else None
            ),
        },
    }


def apply_actuator_update(db: Session, device_id: str, update: ActuatorUpdate) -> DeviceOut:
    device = db.get(Device, device_id)
    if device is None:
        raise HTTPException(status_code=404, detail="Device has not reported telemetry yet")
    values = update.model_dump(exclude={"control_mode", "fan"})
    for key, value in values.items():
        setattr(device, key, value)
    device.fan_manual = update.fan if update.control_mode == "manual" else False
    device.fan = fan_auto_override(device) or device.fan_manual
    device.control_mode = update.control_mode
    db.commit()
    db.refresh(device)
    return device_output(device)


def infer_telemetry(payload: TelemetryIn) -> tuple[float, bool, dict]:
    """Convert sensor fields to EMC and run safety/model/fallback inference."""
    if payload.relative_humidity_pct is not None:
        moisture_pct, out_of_range = calculate_grain_moisture(
            payload.temperature_c, payload.relative_humidity_pct
        )
    elif payload.grain_moisture_pct is not None:
        moisture_pct = payload.grain_moisture_pct
        out_of_range = not 8.0 <= moisture_pct <= 25.0
        if out_of_range:
            moisture_pct = 11.0
    else:
        moisture_pct, out_of_range = calculate_grain_moisture(None, None)

    prediction = predict_lifespan(
        payload.temperature_c,
        moisture_pct,
        payload.zone_code,
        payload.trap_code,
        payload.severity_weight,
        payload.grain_temperature_c,
    )
    return moisture_pct, out_of_range, prediction


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/api/v1/model")
def get_model_info():
    return model_info()


@app.post("/api/v1/inference")
def infer_sensor_data(
    payload: TelemetryIn,
    authorization: str | None = Header(default=None),
):
    """Return spoilage estimate for a sensor sample without storing telemetry."""
    verify_device_token(authorization)
    moisture_pct, out_of_range, prediction = infer_telemetry(payload)
    return {
        **prediction,
        "grain_moisture_pct": moisture_pct,
        "moisture_estimate_out_of_range": out_of_range,
        "hygrothermal_index": (
            payload.temperature_c * moisture_pct
            if payload.temperature_c is not None else None
        ),
        "inference_mode": prediction["inference_mode"],
    }


@app.websocket("/api/v1/ws")
async def dashboard_websocket(websocket: WebSocket):
    global _dashboard_event_loop
    _dashboard_event_loop = asyncio.get_running_loop()
    await dashboard_connections.connect(websocket)
    try:
        with SessionLocal() as db:
            devices = [
                device_output(row).model_dump(mode="json")
                for row in db.scalars(select(Device).order_by(Device.device_id))
            ]
            recent_samples = list(db.scalars(
                select(Telemetry).order_by(Telemetry.recorded_at.desc()).limit(60)
            ))
        samples = [
            TelemetryOut.model_validate(row).model_dump(mode="json")
            for row in reversed(recent_samples)
        ]
        await websocket.send_json({
            "type": "snapshot",
            "devices": devices,
            "samples": samples,
            "model_info": model_info(),
        })

        while True:
            try:
                message = await websocket.receive_json()
            except json.JSONDecodeError:
                await websocket.send_json({"type": "error", "detail": "Message must be valid JSON"})
                continue
            if not isinstance(message, dict):
                await websocket.send_json({"type": "error", "detail": "Message must be a JSON object"})
                continue
            if message.get("type") == "set_actuators":
                try:
                    update = ActuatorUpdate.model_validate(message.get("actuators", {}))
                    with SessionLocal() as db:
                        device = apply_actuator_update(db, message["device_id"], update)
                    event = {"type": "device_update", "device": device.model_dump(mode="json")}
                    await dashboard_connections.broadcast(event)
                    await websocket.send_json({"type": "command_ack", "device_id": device.device_id})
                except (KeyError, ValueError, HTTPException) as error:
                    await websocket.send_json({"type": "error", "detail": str(error)})
            else:
                await websocket.send_json({"type": "error", "detail": "Unsupported message type"})
    except WebSocketDisconnect:
        pass
    finally:
        dashboard_connections.disconnect(websocket)


@app.post("/api/v1/telemetry")
def ingest_telemetry(payload: TelemetryIn, db: Session = Depends(get_db),
                     authorization: str | None = Header(default=None)):
    verify_device_token(authorization)
    device = db.get(Device, payload.device_id)
    if device is None:
        device = Device(device_id=payload.device_id)
        db.add(device)

    grain_moisture_pct, moisture_out_of_range, prediction = infer_telemetry(payload)
    for field in ("temperature_c", "relative_humidity_pct", "grain_temperature_c",
                  "zone_code", "trap_code",
                  "severity_weight", "mq135_raw", "mq7_raw"):
        setattr(device, field, getattr(payload, field))
    device.grain_moisture_pct = grain_moisture_pct
    device.moisture_estimate_out_of_range = moisture_out_of_range
    device.last_seen = utc_now()
    device.remaining_lifespan_days = prediction["remaining_lifespan_days"]
    device.risk_level = prediction["risk_level"]
    device.risk_tier = prediction["risk_tier"]
    device.safety_override = prediction["safety_override"]
    device.inference_mode = prediction["inference_mode"]
    device.model_input_in_range = prediction["model_input_in_range"]
    device.fan = fan_auto_override(device) or device.fan_manual
    if device.control_mode == "auto":
        trustworthy = prediction["model_input_in_range"]
        device.green_led = not trustworthy or prediction["risk_level"] == "low"
        device.yellow_led = trustworthy and prediction["risk_level"] == "moderate"
        device.red_led = trustworthy and prediction["risk_level"] == "critical"
        device.buzzer = trustworthy and prediction["risk_level"] == "critical"

    sample = Telemetry(
        **payload.model_dump(exclude={"grain_moisture_pct"}),
        grain_moisture_pct=grain_moisture_pct,
        moisture_estimate_out_of_range=moisture_out_of_range,
        **prediction,
    )
    db.add(sample)
    db.commit()
    db.refresh(device)
    db.refresh(sample)
    publish_from_worker(telemetry_event(device, sample))
    return {**prediction,
            "actuators": device_output(device).actuators.model_dump()}


@app.get("/api/v1/devices", response_model=list[DeviceOut])
def list_devices(db: Session = Depends(get_db)):
    return [device_output(row) for row in db.scalars(select(Device).order_by(Device.device_id))]


@app.get("/api/v1/telemetry", response_model=list[TelemetryOut])
def list_telemetry(device_id: str | None = None, limit: int = 100,
                   db: Session = Depends(get_db)):
    limit = min(max(limit, 1), 1000)
    query = select(Telemetry).order_by(Telemetry.recorded_at.desc()).limit(limit)
    if device_id:
        query = query.where(Telemetry.device_id == device_id)
    return list(db.scalars(query))


@app.put("/api/v1/devices/{device_id}/actuators", response_model=DeviceOut)
def set_actuators(device_id: str, update: ActuatorUpdate, db: Session = Depends(get_db)):
    device = apply_actuator_update(db, device_id, update)
    publish_from_worker({
        "type": "device_update",
        "device": device.model_dump(mode="json"),
    })
    return device
