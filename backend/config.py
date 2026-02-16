import os
from pathlib import Path
from pydantic_settings import BaseSettings

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    google_client_id: str = ""
    google_client_secret: str = ""
    secret_key: str = "dev-secret-change-me"
    database_url: str = f"sqlite+aiosqlite:///{BASE_DIR}/data/myocr.db"
    upload_dir: str = str(BASE_DIR / "data" / "uploads")
    model_dir: str = str(BASE_DIR / "data" / "models")
    export_dir: str = str(BASE_DIR / "data" / "exports")
    # Confidence threshold below which we ask for user correction
    confidence_threshold: float = 0.7
    # EasyOCR languages
    ocr_languages: list[str] = ["en"]

    class Config:
        env_file = str(BASE_DIR / ".env")


settings = Settings()

# Ensure data dirs exist
for d in [settings.upload_dir, settings.model_dir, settings.export_dir]:
    os.makedirs(d, exist_ok=True)
