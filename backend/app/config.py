from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "sqlite:///./graintwin.db"
    cors_origins: str = "http://localhost:5173,http://192.168.2.203:5173"
    device_token: str = ""
    fan_moisture_threshold_pct: float = 14.0
    model_path: Path = Path(__file__).resolve().parents[1] / "models" / "graintwin_lifespan_model.joblib"
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
