"""Real-time system health monitoring (CPU, RAM, disk, DB, Redis, model, WebSockets)."""

from __future__ import annotations

import platform
import threading
import time
from typing import Any, Dict, Optional

import cv2
import numpy as np
import psutil

from backend.core.config import settings
from backend.db.base import check_db_connectivity

try:
    import torch
except ImportError:
    torch = None

try:
    import ultralytics
    ULTRALYTICS_VERSION = getattr(ultralytics, "__version__", "unknown")
except ImportError:
    ULTRALYTICS_VERSION = "not installed"


class RuntimeMetrics:
    """Tracks live API requests, errors, and active WebSocket connections."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.started_at = time.time()
        self.active_websockets = 0
        self.total_requests = 0
        self.api_errors = 0

    def ws_connected(self) -> None:
        with self._lock:
            self.active_websockets += 1

    def ws_disconnected(self) -> None:
        with self._lock:
            self.active_websockets = max(0, self.active_websockets - 1)

    def record_request(self, status_code: int) -> None:
        with self._lock:
            self.total_requests += 1
            if status_code >= 500:
                self.api_errors += 1

    def snapshot(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "uptime_seconds": round(time.time() - self.started_at, 1),
                "active_websockets": self.active_websockets,
                "total_requests": self.total_requests,
                "api_errors": self.api_errors,
            }


metrics = RuntimeMetrics()


def check_redis_connectivity() -> Optional[bool]:
    if not settings.REDIS_URL:
        return None
    try:
        import socket
        from urllib.parse import urlparse

        parsed = urlparse(settings.REDIS_URL)
        host = parsed.hostname or "localhost"
        port = parsed.port or 6379
        with socket.create_connection((host, port), timeout=1.0):
            return True
    except Exception:
        return False


def get_system_health(
    *,
    model_loaded: bool,
    model_loading: bool,
    model_error: Optional[str],
    model_name: str,
    device: str,
    active_jobs: int,
    camera_active: bool,
    ffmpeg_available: bool,
) -> Dict[str, Any]:
    db_ok = check_db_connectivity()
    redis_ok = check_redis_connectivity()
    vm = psutil.virtual_memory()
    disk = psutil.disk_usage(str(settings.ROOT_DIR if hasattr(settings, "ROOT_DIR") else settings.DATA_DIR))
    cpu_pct = psutil.cpu_percent(interval=None)
    rt = metrics.snapshot()

    overall = "healthy"
    if not db_ok or (not model_loaded and not model_loading):
        overall = "degraded"
    elif model_loading:
        overall = "initializing"

    return {
        "status": overall,
        "app_name": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "environment": settings.APP_ENV,
        "database": {
            "connected": db_ok,
            "dialect": "postgresql" if settings.DATABASE_URL.startswith("postgres") else "sqlite",
        },
        "redis": {
            "configured": bool(settings.REDIS_URL),
            "connected": redis_ok,
        },
        "model": {
            "loaded": model_loaded,
            "loading": model_loading,
            "error": model_error,
            "name": model_name,
            "device": device,
            "cuda_available": bool(torch and torch.cuda.is_available()),
        },
        "compute": {
            "cpu_percent": round(float(cpu_pct), 1),
            "cpu_cores": psutil.cpu_count(logical=True) or 1,
            "memory_percent": round(float(vm.percent), 1),
            "memory_used_gb": round(vm.used / (1024**3), 2),
            "memory_total_gb": round(vm.total / (1024**3), 2),
            "disk_percent": round(float(disk.percent), 1),
            "disk_free_gb": round(disk.free / (1024**3), 2),
        },
        "runtime": {
            **rt,
            "active_jobs": active_jobs,
            "camera_active": camera_active,
            "ffmpeg_available": ffmpeg_available,
            "python_version": platform.python_version(),
            "opencv_version": cv2.__version__,
            "numpy_version": np.__version__,
            "torch_version": getattr(torch, "__version__", None) if torch else None,
            "ultralytics_version": ULTRALYTICS_VERSION,
        },
    }
