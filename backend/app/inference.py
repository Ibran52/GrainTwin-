"""Dependency-free deterministic fallback for the GrainTwin risk pipeline."""

import math
import logging
from collections.abc import Callable, Mapping
from pathlib import Path

from .config import settings

TRAINING_RANGES = {
    "temperature_c": (6.84, 40.15),
    "grain_moisture_pct": (9.08, 13.10),
}
SAFE_MOISTURE_DEFAULT_PCT = 11.0
MIN_PHYSICAL_MOISTURE_PCT = 8.0
MAX_PHYSICAL_MOISTURE_PCT = 25.0
SAFETY_TEMPERATURE_C = 30.0
FEATURE_COLUMNS = (
    "Temperature_C",
    "Grain_Moisture_Pct",
    "Zone_Code",
    "Trap_Code",
    "Severity_Weight",
    "Hygrothermal_Index",
    "Excess_Moisture",
)
logger = logging.getLogger(__name__)

# Modified Henderson coefficients for hard wheat (ASAE D245.6 adapted table).
_HENDERSON_K = 2.3007e-5
_HENDERSON_N = 2.2857
_HENDERSON_C = 55.815


class LifespanModel:
    """Loads a trusted sklearn GradientBoostingRegressor once at app startup.

    joblib/pickle artifacts can execute code while loading. Only load a model
    file produced and controlled by this project.
    """

    def __init__(self) -> None:
        self.model = None
        self.path: Path | None = None
        self.load_error: str | None = None

    @property
    def loaded(self) -> bool:
        return self.model is not None

    def load(self, path: Path) -> bool:
        self.path = path
        self.model = None
        self.load_error = None
        if not path.is_file():
            self.load_error = f"Model artifact not found: {path}"
            logger.warning("%s; using deterministic fallback", self.load_error)
            return False

        try:
            import joblib
            from sklearn.ensemble import GradientBoostingRegressor

            candidate = joblib.load(path)
            if not isinstance(candidate, GradientBoostingRegressor):
                raise TypeError(
                    "Expected sklearn GradientBoostingRegressor; "
                    f"got {type(candidate).__module__}.{type(candidate).__name__}"
                )
            if getattr(candidate, "loss", None) != "huber":
                raise ValueError("Expected a Huber-loss GradientBoostingRegressor")
            if getattr(candidate, "n_features_in_", None) != len(FEATURE_COLUMNS):
                raise ValueError("Model feature count does not match the seven GrainTwin features")
            saved_columns = getattr(candidate, "feature_names_in_", None)
            if saved_columns is not None and tuple(saved_columns) != FEATURE_COLUMNS:
                raise ValueError(
                    f"Model feature order mismatch: {tuple(saved_columns)!r}"
                )
            self.model = candidate
            logger.info("Loaded GrainTwin model %s from %s", type(candidate).__name__, path)
            return True
        except Exception as exc:
            # Keep the API available when Windows policy blocks a native DLL or
            # when the artifact/dependencies are unavailable.
            self.load_error = f"{type(exc).__name__}: {exc}"
            logger.exception("Could not load GrainTwin model; using deterministic fallback")
            return False

    def predict(self, features: Mapping[str, float]) -> float:
        if self.model is None:
            raise RuntimeError("GrainTwin ML model is not loaded")
        import pandas as pd

        row = pd.DataFrame(
            [[float(features[name]) for name in FEATURE_COLUMNS]],
            columns=FEATURE_COLUMNS,
        )
        value = float(self.model.predict(row)[0])
        if not math.isfinite(value):
            raise ValueError("GrainTwin model returned a non-finite prediction")
        return value


lifespan_model = LifespanModel()


def calculate_grain_moisture(
    temp_c: float | None,
    rh_pct: float | None,
) -> tuple[float, bool]:
    """Estimate hard-wheat EMC (% wet basis) from air temperature and RH.

    Returns ``(emc_percent, out_of_range)``. Invalid inputs or estimates outside
    8–25% wet basis return the safe 11% default and set ``out_of_range=True``.
    """
    if temp_c is None or rh_pct is None or not math.isfinite(temp_c) or not math.isfinite(rh_pct):
        return SAFE_MOISTURE_DEFAULT_PCT, True
    if rh_pct <= 0.0 or rh_pct >= 100.0 or temp_c + _HENDERSON_C <= 0.0:
        return SAFE_MOISTURE_DEFAULT_PCT, True

    rh_fraction = rh_pct / 100.0
    # Modified Henderson returns moisture on a dry-basis decimal scale.
    inner = math.log1p(-rh_fraction) / (-_HENDERSON_K * (temp_c + _HENDERSON_C))
    if not math.isfinite(inner) or inner <= 0.0:
        return SAFE_MOISTURE_DEFAULT_PCT, True

    moisture_db_fraction = (inner ** (1.0 / _HENDERSON_N)) / 100.0
    moisture_wb_pct = 100.0 * moisture_db_fraction / (1.0 + moisture_db_fraction)
    if not math.isfinite(moisture_wb_pct) or not (
        MIN_PHYSICAL_MOISTURE_PCT <= moisture_wb_pct <= MAX_PHYSICAL_MOISTURE_PCT
    ):
        return SAFE_MOISTURE_DEFAULT_PCT, True
    return round(moisture_wb_pct, 2), False


def calculate_fallback_lifespan(
    temp_c: float,
    moisture_pct: float,
    critical_moisture_pct: float = 14.0,
) -> tuple[float, int]:
    """Return estimated days and tier (0=low, 1=moderate, 2=critical).

    This is a transparent heuristic, not the saved trained model. The explicit
    moisture >14% critical threshold is retained from the supplied fallback.
    """
    temp_stress = max(0.0, temp_c - 10.0) * 5.5
    moist_stress = max(0.0, moisture_pct - 10.0) * 35.0
    days_left = max(1.0, 300.0 - temp_stress - moist_stress)

    if days_left <= 30.0 or moisture_pct > critical_moisture_pct:
        risk_tier = 2
    elif days_left <= 135.0:
        risk_tier = 1
    else:
        risk_tier = 0
    return round(days_left, 1), risk_tier


def predict_lifespan(
    temperature_c: float | None,
    moisture_pct: float | None,
    zone_code: int = 2,
    trap_code: int = 1,
    severity_weight: float = 2.0,
    grain_temperature_c: float | None = None,
    model_predictor: Callable[[Mapping[str, float]], float] | None = None,
) -> dict:
    if temperature_c is None or moisture_pct is None:
        return {
            "remaining_lifespan_days": None,
            "risk_score": 0.0,
            "risk_level": "unavailable",
            "risk_tier": -1,
            "safety_override": False,
            "model_input_in_range": False,
            "inference_mode": "unavailable",
        }

    safety_temperature = max(
        temperature_c,
        grain_temperature_c if grain_temperature_c is not None else temperature_c,
    )
    safety_override = (
        moisture_pct > settings.fan_moisture_threshold_pct
        or safety_temperature > SAFETY_TEMPERATURE_C
    )

    if safety_override:
        days_left = None
        tier = 2
        inference_mode = "safety_override"
    else:
        features = {
            "Temperature_C": temperature_c,
            "Grain_Moisture_Pct": moisture_pct,
            "Zone_Code": float(zone_code),
            "Trap_Code": float(trap_code),
            "Severity_Weight": severity_weight,
            "Hygrothermal_Index": temperature_c * moisture_pct,
            "Excess_Moisture": max(0.0, moisture_pct - 11.0),
        }
        predictor = model_predictor or (lifespan_model.predict if lifespan_model.loaded else None)
        try:
            if predictor is None:
                raise RuntimeError("ML predictor unavailable")
            days_left = min(max(float(predictor(features)), 1.0), 300.0)
            tier = 2 if days_left <= 30.0 else 1 if days_left <= 135.0 else 0
            inference_mode = "custom_model" if model_predictor is not None else "sklearn_model"
        except Exception as exc:
            if predictor is not None:
                lifespan_model.load_error = f"Inference {type(exc).__name__}: {exc}"
                logger.exception("GrainTwin ML inference failed; using deterministic fallback")
                if model_predictor is None:
                    lifespan_model.model = None
            days_left, tier = calculate_fallback_lifespan(
                temperature_c, moisture_pct, settings.fan_moisture_threshold_pct
            )
            inference_mode = "formula_fallback"
    temp_min, temp_max = TRAINING_RANGES["temperature_c"]
    moisture_min, moisture_max = TRAINING_RANGES["grain_moisture_pct"]
    in_range = (temp_min <= temperature_c <= temp_max and
                moisture_min <= moisture_pct <= moisture_max)
    risk_level = "critical" if tier == 2 else ("low", "moderate")[tier]
    return {
        "remaining_lifespan_days": days_left,
        "risk_score": 1.0 if safety_override else round(1.0 - days_left / 300.0, 3),
        "risk_level": risk_level,
        "risk_tier": tier,
        "safety_override": safety_override,
        "inference_mode": inference_mode,
        "model_input_in_range": in_range,
    }


def model_info() -> dict:
    model_loaded = lifespan_model.loaded
    return {
        "model": "sklearn GradientBoostingRegressor" if model_loaded else "Deterministic formula fallback",
        "mode": "sklearn_model" if model_loaded else "fallback_no_ml_model",
        "model_path": str(lifespan_model.path or settings.model_path),
        "model_load_error": lifespan_model.load_error,
        "feature_columns": list(FEATURE_COLUMNS),
        "target": "estimated_remaining_lifespan_days",
        "decision_engine": "hard safety override, then sklearn model when loaded or formula fallback",
        "hard_rules": {
            "critical_if": f"grain EMC > {settings.fan_moisture_threshold_pct:g}% or air/grain temperature > {SAFETY_TEMPERATURE_C:g} C",
            "risk_tier": 2,
            "fan": "forced on",
        },
        "emc_method": "Modified Henderson, hard wheat coefficients",
        "emc_output": "percent wet basis",
        "emc_bounds_pct": [MIN_PHYSICAL_MOISTURE_PCT, MAX_PHYSICAL_MOISTURE_PCT],
        "emc_safe_default_pct": SAFE_MOISTURE_DEFAULT_PCT,
        "risk_tiers": {"critical": f"days <= 30 or moisture > {settings.fan_moisture_threshold_pct:g}%",
                        "moderate": "days <= 135", "low": "days > 135"},
        "training_observation_ranges": TRAINING_RANGES,
        "evaluation": None,
    }
