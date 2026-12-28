"""Centralized environment-based configuration for NEXUS VISION AI v3.0."""

from __future__ import annotations

import os
from pathlib import Path
from typing import List

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

ROOT_DIR = Path(__file__).resolve().parent.parent.parent


def _resolve_path(value: str) -> Path:
    p = Path(value)
    return p if p.is_absolute() else (ROOT_DIR / p).resolve()


def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _parse_list(value: str | None, default: List[str]) -> List[str]:
    if not value:
        return default
    items = [item.strip() for item in value.split(",") if item.strip()]
    return items if items else default


def _normalize_db_url(raw: str) -> str:
    if raw.startswith("sqlite:///") and not raw.startswith("sqlite:////"):
        rel = raw[len("sqlite:///"):]
        if rel != ":memory:" and not Path(rel).is_absolute():
            abs_path = (ROOT_DIR / rel).resolve()
            abs_path.parent.mkdir(parents=True, exist_ok=True)
            return f"sqlite:///{abs_path.as_posix()}"
    return raw


class Settings:
    """Enterprise runtime configuration loaded strictly from environment variables."""

    APP_NAME: str = "NEXUS VISION AI"
    APP_VERSION: str = "3.0.0"
    APP_ENV: str = os.getenv("APP_ENV", "development").lower()
    HOST: str = os.getenv("HOST", "127.0.0.1")
    PORT: int = int(os.getenv("PORT", "8000"))
    DEBUG: bool = _parse_bool(os.getenv("DEBUG"), False)

    ALLOWED_ORIGINS: List[str] = _parse_list(
        os.getenv("ALLOWED_ORIGINS"),
        [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8000",
            "http://127.0.0.1:8000",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
        ],
    )

    DATABASE_URL: str = _normalize_db_url(
        os.getenv("DATABASE_URL", "sqlite:///backend/data/nexus_vision.db")
    )
    REDIS_URL: str = os.getenv("REDIS_URL", "").strip()

    # Auth & Cookie settings
    COOKIE_SECURE: bool = _parse_bool(os.getenv("COOKIE_SECURE"), False)
    COOKIE_SAMESITE: str = os.getenv("COOKIE_SAMESITE", "lax").lower()
    ACCESS_COOKIE_NAME: str = "nexus_access"
    REFRESH_COOKIE_NAME: str = "nexus_refresh"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))
    REFRESH_TOKEN_EXPIRE_DAYS: int = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "7"))
    PASSWORD_RESET_EXPIRE_MINUTES: int = int(os.getenv("PASSWORD_RESET_EXPIRE_MINUTES", "30"))
    DEV_EXPOSE_RESET_TOKEN: bool = _parse_bool(os.getenv("DEV_EXPOSE_RESET_TOKEN"), False)

    # Optional initial SUPER_ADMIN bootstrap (no hardcoded credentials!)
    BOOTSTRAP_ADMIN_EMAIL: str = os.getenv("BOOTSTRAP_ADMIN_EMAIL", "").strip().lower()
    BOOTSTRAP_ADMIN_PASSWORD: str = os.getenv("BOOTSTRAP_ADMIN_PASSWORD", "")
    BOOTSTRAP_ADMIN_NAME: str = os.getenv("BOOTSTRAP_ADMIN_NAME", "Platform Administrator").strip()

    # Rate limits
    RATE_LIMIT_AUTH_PER_MIN: int = int(os.getenv("RATE_LIMIT_AUTH_PER_MIN", "15"))
    RATE_LIMIT_UPLOAD_PER_MIN: int = int(os.getenv("RATE_LIMIT_UPLOAD_PER_MIN", "30"))

    # AI Engine
    MODEL_PATH: Path = _resolve_path(os.getenv("MODEL_PATH", "yolov8n.pt"))
    MODEL_AUTO_DOWNLOAD: bool = _parse_bool(os.getenv("MODEL_AUTO_DOWNLOAD"), True)
    USE_OPENVINO: bool = _parse_bool(os.getenv("USE_OPENVINO"), False)
    OPENVINO_MODEL_PATH: Path = _resolve_path(
        os.getenv("OPENVINO_MODEL_PATH", "yolov8n_openvino_model/")
    )
    DEFAULT_CONFIDENCE: float = min(max(float(os.getenv("DEFAULT_CONFIDENCE", "0.25")), 0.05), 0.99)
    DEFAULT_IOU: float = min(max(float(os.getenv("DEFAULT_IOU", "0.45")), 0.1), 0.95)
    DEFAULT_IMGSZ: int = int(os.getenv("DEFAULT_IMGSZ", "640"))
    ORIGINAL_FOUR_CLASSES: List[str] = ["person", "dog", "cat", "car"]
    DEFAULT_ALLOWED_CLASSES: str = os.getenv("DEFAULT_ALLOWED_CLASSES", "all")

    # Camera / RTSP
    CAM_INDEX: int = int(os.getenv("CAM_INDEX", "0"))
    USE_RTSP: bool = _parse_bool(os.getenv("USE_RTSP"), False)
    RTSP_URL: str = os.getenv("RTSP_URL", "").strip()
    FRAME_WIDTH: int = int(os.getenv("FRAME_WIDTH", "640"))
    FRAME_HEIGHT: int = int(os.getenv("FRAME_HEIGHT", "480"))
    MAX_QUEUE_SIZE: int = max(1, int(os.getenv("MAX_QUEUE_SIZE", "2")))

    # Storage & Limits
    MAX_IMAGE_SIZE_BYTES: int = int(float(os.getenv("MAX_IMAGE_SIZE_MB", "20")) * 1024 * 1024)
    MAX_VIDEO_SIZE_BYTES: int = int(float(os.getenv("MAX_VIDEO_SIZE_MB", "150")) * 1024 * 1024)
    MAX_VIDEO_DURATION_SECONDS: int = int(os.getenv("MAX_VIDEO_DURATION_SECONDS", "600"))

    DATA_DIR: Path = _resolve_path(os.getenv("DATA_DIR", "backend/data"))
    UPLOAD_DIR: Path = _resolve_path(os.getenv("UPLOAD_DIR", "backend/uploads"))
    OUTPUT_DIR: Path = _resolve_path(os.getenv("OUTPUT_DIR", "backend/outputs"))
    REPORTS_DIR: Path = _resolve_path(os.getenv("REPORTS_DIR", "backend/reports"))
    FRONTEND_DIST_DIR: Path = ROOT_DIR / "frontend" / "dist"

    MAX_HISTORY_RECORDS: int = int(os.getenv("MAX_HISTORY_RECORDS", "1000"))
    TEMP_FILE_TTL_HOURS: int = int(os.getenv("TEMP_FILE_TTL_HOURS", "24"))

    ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
    ALLOWED_VIDEO_EXTENSIONS = {".mp4", ".mov", ".avi", ".mkv", ".webm"}

    def ensure_dirs(self) -> None:
        self.DATA_DIR.mkdir(parents=True, exist_ok=True)
        self.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
        self.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        self.REPORTS_DIR.mkdir(parents=True, exist_ok=True)


settings = Settings()
settings.ensure_dirs()
