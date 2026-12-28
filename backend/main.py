"""NEXUS VISION AI v3.0 — Enterprise FastAPI Application Entrypoint."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.core.config import settings
from backend.db.base import SessionLocal, create_all_tables
from backend.db.seed import seed_database
from backend.detector import camera_manager, engine
from backend.routers import admin, analytics, auth, detection, jobs, reports
from backend.services.monitoring import metrics

logging.basicConfig(
    level=logging.DEBUG if settings.DEBUG else logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("nexus.api")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.ensure_dirs()
    create_all_tables()
    with SessionLocal() as db:
        seed_database(db)

    loop = asyncio.get_running_loop()

    def _preload():
        try:
            engine.load()
        except Exception as exc:
            logger.error("Model preload failed: %s", exc)

    loop.run_in_executor(None, _preload)
    yield
    if camera_manager.active:
        camera_manager.stop()
    logger.info("NEXUS VISION AI v%s shutdown complete.", settings.APP_VERSION)


app = FastAPI(
    title=f"{settings.APP_NAME} API",
    version=settings.APP_VERSION,
    description=(
        "Enterprise AI Object Detection & Computer Vision Platform powered by "
        "YOLOv8n, OpenCV, FastAPI, SQLAlchemy, and Argon2id RBAC security."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
)


@app.middleware("http")
async def security_and_metrics_middleware(request: Request, call_next):
    try:
        response = await call_next(request)
    except Exception:
        metrics.record_request(500)
        logger.exception("Unhandled server exception on %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content={"detail": "Internal server error."})
    metrics.record_request(response.status_code)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(self), microphone=()"
    return response


@app.exception_handler(Exception)
async def safe_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled exception on %s: %s", request.url.path, exc)
    return JSONResponse(status_code=500, content={"detail": "An unexpected internal error occurred."})


# Mount versioned v1 routers
app.include_router(auth.router)
app.include_router(analytics.router)
app.include_router(detection.router)
app.include_router(jobs.router)
app.include_router(reports.router)
app.include_router(admin.router)


@app.get("/api/health", tags=["Health"])
def legacy_health():
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "model_loaded": engine.is_loaded,
        "device": engine.device,
    }


# Serve production built React frontend
if settings.FRONTEND_DIST_DIR.exists():
    assets_dir = settings.FRONTEND_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path.startswith("api/") or full_path.startswith("ws/"):
            return JSONResponse(status_code=404, content={"detail": "Not found"})
        candidate = (settings.FRONTEND_DIST_DIR / full_path).resolve()
        if (
            full_path
            and settings.FRONTEND_DIST_DIR.resolve() in candidate.parents
            and candidate.exists()
            and candidate.is_file()
        ):
            return FileResponse(candidate)
        return FileResponse(settings.FRONTEND_DIST_DIR / "index.html")
