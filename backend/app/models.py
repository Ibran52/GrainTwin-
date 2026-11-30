from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Device(Base):
    __tablename__ = "devices"

    device_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    control_mode: Mapped[str] = mapped_column(String(12), default="auto")
    temperature_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    relative_humidity_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    grain_temperature_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    grain_moisture_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    moisture_estimate_out_of_range: Mapped[bool] = mapped_column(Boolean, default=False)
    zone_code: Mapped[int] = mapped_column(Integer, default=2)
    trap_code: Mapped[int] = mapped_column(Integer, default=1)
    severity_weight: Mapped[float] = mapped_column(Float, default=2.0)
    mq135_raw: Mapped[int | None] = mapped_column(Integer, nullable=True)
    mq7_raw: Mapped[int | None] = mapped_column(Integer, nullable=True)
    remaining_lifespan_days: Mapped[float | None] = mapped_column(Float, nullable=True)
    risk_level: Mapped[str] = mapped_column(String(16), default="unavailable")
    risk_tier: Mapped[int] = mapped_column(Integer, default=-1)
    safety_override: Mapped[bool] = mapped_column(Boolean, default=False)
    inference_mode: Mapped[str] = mapped_column(String(24), default="formula_fallback")
    model_input_in_range: Mapped[bool] = mapped_column(Boolean, default=False)
    fan_manual: Mapped[bool] = mapped_column(Boolean, default=False)
    fan: Mapped[bool] = mapped_column(Boolean, default=False)
    light: Mapped[bool] = mapped_column(Boolean, default=False)
    green_led: Mapped[bool] = mapped_column(Boolean, default=True)
    yellow_led: Mapped[bool] = mapped_column(Boolean, default=False)
    red_led: Mapped[bool] = mapped_column(Boolean, default=False)
    buzzer: Mapped[bool] = mapped_column(Boolean, default=False)


class Telemetry(Base):
    __tablename__ = "telemetry"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[str] = mapped_column(String(80), index=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, index=True)
    temperature_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    relative_humidity_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    grain_temperature_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    grain_moisture_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    moisture_estimate_out_of_range: Mapped[bool] = mapped_column(Boolean, default=False)
    zone_code: Mapped[int] = mapped_column(Integer, default=2)
    trap_code: Mapped[int] = mapped_column(Integer, default=1)
    severity_weight: Mapped[float] = mapped_column(Float, default=2.0)
    mq135_raw: Mapped[int | None] = mapped_column(Integer, nullable=True)
    mq7_raw: Mapped[int | None] = mapped_column(Integer, nullable=True)
    risk_score: Mapped[float] = mapped_column(Float, default=0)
    risk_level: Mapped[str] = mapped_column(String(16), default="normal")
    risk_tier: Mapped[int] = mapped_column(Integer, default=-1)
    safety_override: Mapped[bool] = mapped_column(Boolean, default=False)
    inference_mode: Mapped[str] = mapped_column(String(24), default="formula_fallback")
    remaining_lifespan_days: Mapped[float | None] = mapped_column(Float, nullable=True)
    model_input_in_range: Mapped[bool] = mapped_column(Boolean, default=False)
