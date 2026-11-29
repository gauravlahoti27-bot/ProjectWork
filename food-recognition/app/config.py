"""Application settings, read from environment variables or a local .env file."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env", env_file_encoding="utf-8", extra="ignore"
    )

    app_name: str = "Smart Food Analyzer"
    environment: str = "development"  # "development" or "production"
    log_level: str = "INFO"
    host: str = "127.0.0.1"
    port: int = 8000

    # Paths (defaults live inside the project folder)
    database_url: str = ""  # empty -> SQLite file at data/smart_food.db
    nutrition_csv: Path = BASE_DIR / "data" / "nutrition.csv"
    upload_dir: Path = BASE_DIR / "uploads"

    # Uploads
    max_upload_mb: float = 8.0
    max_image_pixels: int = 40_000_000  # decompression-bomb guard
    stored_image_max_side: int = 1024

    # AI model
    clip_model_name: str = "ViT-B-32"
    clip_pretrained: str = "openai"
    device: str = "auto"  # "auto" (CUDA when available, else CPU), "cpu" or "cuda"
    low_confidence_threshold: float = 0.45  # below this the UI asks the user to confirm
    preload_model: bool = True  # load the model at startup (recommended)

    # The bundled CSV is interpreted as values per this many grams (see README).
    nutrition_basis_g: float = 100.0
    min_serving_g: float = 5.0
    max_serving_g: float = 2000.0

    # Security
    cors_origins: str = ""  # comma-separated; empty = same-origin only (no CORS headers)
    basic_auth_user: str = ""  # set BOTH to require HTTP Basic auth on the whole app
    basic_auth_password: str = ""

    @property
    def resolved_database_url(self) -> str:
        if self.database_url:
            return self.database_url
        return "sqlite:///" + (BASE_DIR / "data" / "smart_food.db").as_posix()

    @property
    def max_upload_bytes(self) -> int:
        return int(self.max_upload_mb * 1024 * 1024)

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip() and o.strip() != "*"]

    @property
    def is_production(self) -> bool:
        return self.environment.lower() == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
