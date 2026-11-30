from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class TelemetryIn(BaseModel):
    device_id: str = Field(min_length=1, max_length=80)
    # temperature_c is the SHT41 air temperature used for EMC calculation.
    temperature_c: float | None = None
    relative_humidity_pct: float | None = Field(default=None, ge=0, le=100)
    grain_temperature_c: float | None = None
    # Optional directly measured/calibrated grain moisture; RH-derived EMC is preferred when RH is sent.
    grain_moisture_pct: float | None = Field(default=None, ge=0, le=100)
    zone_code: int = Field(default=2, ge=0, le=2)
    trap_code: int = Field(default=1, ge=0, le=1)
    severity_weight: float = Field(default=2.0, ge=1.0, le=2.0)
    mq135_raw: int = Field(ge=0)
    mq7_raw: int = Field(ge=0)


class ActuatorState(BaseModel):
    fan: bool
    light: bool
    green_led: bool
    yellow_led: bool
    red_led: bool
    buzzer: bool


class TelemetryOut(BaseModel):
    id: int
    device_id: str
    recorded_at: datetime
    temperature_c: float | None
    relative_humidity_pct: float | None
    grain_temperature_c: float | None
    grain_moisture_pct: float | None
    moisture_estimate_out_of_range: bool
    mq135_raw: int | None
    mq7_raw: int | None
    risk_score: float
    risk_level: str
    risk_tier: int
    safety_override: bool
    inference_mode: str
    remaining_lifespan_days: float | None
    model_input_in_range: bool
    model_config = ConfigDict(from_attributes=True)


class DeviceOut(BaseModel):
    device_id: str
    last_seen: datetime
    control_mode: str
    temperature_c: float | None
    relative_humidity_pct: float | None
    grain_temperature_c: float | None
    grain_moisture_pct: float | None
    moisture_estimate_out_of_range: bool
    remaining_lifespan_days: float | None
    risk_level: str
    risk_tier: int
    safety_override: bool
    inference_mode: str
    model_input_in_range: bool
    fan_auto_override: bool
    mq135_raw: int | None
    mq7_raw: int | None
    actuators: ActuatorState


class ActuatorUpdate(ActuatorState):
    control_mode: str = Field(default="manual", pattern="^(auto|manual)$")
