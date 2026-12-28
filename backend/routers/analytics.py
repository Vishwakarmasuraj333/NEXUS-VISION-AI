"""Dashboard summary, real-time health, and SQLAlchemy analytics aggregations."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from backend.core.config import settings
from backend.core.deps import get_current_user, is_admin_user, require_permissions
from backend.db.base import get_db
from backend.db.models import (
    DetectedObject,
    DetectionSession,
    GeneratedReport,
    ProcessingJob,
    SystemSetting,
    User,
)
from backend.detector import camera_manager, engine
from backend.routers.detection import video_worker
from backend.services.monitoring import get_system_health
from backend.services.video_worker import get_ffmpeg_exe

router = APIRouter(prefix="/api/v1", tags=["Dashboard & Analytics"])


def _parse_iso(val: Optional[str]) -> Optional[datetime]:
    if not val:
        return None
    try:
        dt = datetime.fromisoformat(val.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid ISO date: {val}")


@router.get("/dashboard/health")
def public_health():
    """Lightweight health endpoint (no sensitive internals exposed)."""
    return {
        "status": "healthy" if engine.is_loaded else ("initializing" if engine.model_loading else "degraded"),
        "app_name": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "model_loaded": engine.is_loaded,
        "model_name": engine.model_name,
        "device": engine.device,
    }


@router.get("/dashboard/classes")
def model_classes():
    return {
        "model_name": engine.model_name,
        "device": engine.device,
        "classes": engine.classes,
        "original_four_classes": settings.ORIGINAL_FOUR_CLASSES,
        "upload_limits": {
            "image_mb": int(settings.MAX_IMAGE_SIZE_BYTES / (1024 * 1024)),
            "video_mb": int(settings.MAX_VIDEO_SIZE_BYTES / (1024 * 1024)),
            "video_duration_seconds": settings.MAX_VIDEO_DURATION_SECONDS,
        },
    }


@router.get("/dashboard/summary")
def dashboard_summary(
    user: User = Depends(require_permissions("analytics:read")),
    db: Session = Depends(get_db),
):
    admin = is_admin_user(user)
    sq = db.query(DetectionSession)
    jq = db.query(ProcessingJob)
    rq = db.query(GeneratedReport)
    if not admin:
        sq = sq.filter(DetectionSession.user_id == user.id)
        jq = jq.filter(ProcessingJob.user_id == user.id)
        rq = rq.filter(GeneratedReport.user_id == user.id)

    total_sessions = sq.count()
    total_objects = sq.with_entities(func.coalesce(func.sum(DetectionSession.total_objects), 0)).scalar() or 0
    avg_conf = (
        sq.filter(DetectionSession.average_confidence > 0)
        .with_entities(func.coalesce(func.avg(DetectionSession.average_confidence), 0.0))
        .scalar()
        or 0.0
    )
    avg_lat = (
        sq.filter(DetectionSession.latency_ms > 0)
        .with_entities(func.coalesce(func.avg(DetectionSession.latency_ms), 0.0))
        .scalar()
        or 0.0
    )
    active_jobs = jq.filter(ProcessingJob.status.in_(["queued", "processing"])).count()
    current_fps = camera_manager.output_fps if camera_manager.active else 0.0

    recent_reports = rq.order_by(GeneratedReport.created_at.desc()).limit(5).all()
    recent_sessions = sq.order_by(DetectionSession.created_at.desc()).limit(6).all()

    return {
        "total_sessions": int(total_sessions),
        "total_objects_detected": int(total_objects),
        "active_jobs": int(active_jobs) + (1 if camera_manager.active else 0),
        "current_fps": round(float(current_fps), 1),
        "average_confidence": round(float(avg_conf) * 100.0, 1),
        "average_latency_ms": round(float(avg_lat), 1),
        "system_health": get_system_health(
            model_loaded=engine.is_loaded,
            model_loading=engine.model_loading,
            model_error=engine.model_error,
            model_name=engine.model_name,
            device=engine.device,
            active_jobs=video_worker.active_job_count,
            camera_active=camera_manager.active,
            ffmpeg_available=get_ffmpeg_exe() is not None,
        )["status"],
        "recent_reports": [
            {
                "id": r.id,
                "title": r.title,
                "report_type": r.report_type,
                "format": r.format,
                "status": r.status,
                "record_count": r.record_count,
                "created_at": r.created_at.isoformat(),
            }
            for r in recent_reports
        ],
        "recent_sessions": [
            {
                "id": s.id,
                "source_type": s.source_type,
                "filename": s.filename,
                "total_objects": s.total_objects,
                "average_confidence": round(s.average_confidence, 4),
                "latency_ms": round(s.latency_ms, 2),
                "status": s.status,
                "created_at": s.created_at.isoformat(),
            }
            for s in recent_sessions
        ],
    }


@router.get("/dashboard/activity")
def dashboard_activity(
    user: User = Depends(require_permissions("analytics:read")),
    db: Session = Depends(get_db),
):
    admin = is_admin_user(user)
    q = db.query(DetectionSession)
    if not admin:
        q = q.filter(DetectionSession.user_id == user.id)
    rows = q.order_by(DetectionSession.created_at.desc()).limit(20).all()
    return {
        "items": [
            {
                "id": r.id,
                "label": r.created_at.strftime("%H:%M:%S"),
                "date": r.created_at.strftime("%Y-%m-%d"),
                "source_type": r.source_type,
                "objects": r.total_objects,
                "confidence": round(r.average_confidence * 100.0, 1),
                "latency_ms": round(r.latency_ms, 1),
                "fps": round(r.fps, 1),
            }
            for r in reversed(rows)
        ]
    }


@router.get("/analytics")
def analytics(
    granularity: str = Query("daily", pattern="^(daily|weekly|monthly|custom)$"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    user: User = Depends(require_permissions("analytics:read")),
    db: Session = Depends(get_db),
):
    admin = is_admin_user(user)
    now = datetime.now(timezone.utc)
    d_from = _parse_iso(date_from)
    d_to = _parse_iso(date_to) or now

    if granularity == "daily" and not d_from:
        d_from = now - timedelta(days=1)
    elif granularity == "weekly" and not d_from:
        d_from = now - timedelta(days=7)
    elif granularity == "monthly" and not d_from:
        d_from = now - timedelta(days=30)

    sq = db.query(DetectionSession)
    oq = db.query(DetectedObject).join(DetectionSession, DetectedObject.session_id == DetectionSession.id)
    jq = db.query(ProcessingJob)

    if not admin:
        sq = sq.filter(DetectionSession.user_id == user.id)
        oq = oq.filter(DetectionSession.user_id == user.id)
        jq = jq.filter(ProcessingJob.user_id == user.id)

    if d_from:
        sq = sq.filter(DetectionSession.created_at >= d_from)
        oq = oq.filter(DetectedObject.created_at >= d_from)
        jq = jq.filter(ProcessingJob.created_at >= d_from)
    if d_to:
        sq = sq.filter(DetectionSession.created_at <= d_to)
        oq = oq.filter(DetectedObject.created_at <= d_to)
        jq = jq.filter(ProcessingJob.created_at <= d_to)

    sessions = sq.order_by(DetectionSession.created_at.asc()).all()
    objects = oq.all()
    jobs = jq.all()

    total_sessions = len(sessions)
    total_objects = sum(s.total_objects for s in sessions)
    confs = [s.average_confidence for s in sessions if s.average_confidence > 0]
    lats = [s.latency_ms for s in sessions if s.latency_ms > 0]
    fps_vals = [s.fps for s in sessions if s.fps > 0]

    # Activity over time bucketed by hour (daily) or day (weekly/monthly/custom)
    buckets: Dict[str, Dict[str, float]] = {}
    for s in sessions:
        key = s.created_at.strftime("%H:00") if granularity == "daily" else s.created_at.strftime("%Y-%m-%d")
        b = buckets.setdefault(key, {"sessions": 0, "objects": 0, "latency_sum": 0.0, "fps_sum": 0.0})
        b["sessions"] += 1
        b["objects"] += s.total_objects
        b["latency_sum"] += s.latency_ms
        b["fps_sum"] += s.fps
    activity_series = [
        {
            "period": k,
            "sessions": int(v["sessions"]),
            "objects": int(v["objects"]),
            "avg_latency_ms": round(v["latency_sum"] / v["sessions"], 1) if v["sessions"] else 0.0,
            "avg_fps": round(v["fps_sum"] / v["sessions"], 1) if v["sessions"] else 0.0,
        }
        for k, v in sorted(buckets.items())
    ]

    # Object class distribution
    cls_map: Dict[str, Dict[str, float]] = {}
    conf_hist = {"0-20%": 0, "20-40%": 0, "40-60%": 0, "60-80%": 0, "80-100%": 0}
    for o in objects:
        c = cls_map.setdefault(o.class_name, {"count": 0, "conf_sum": 0.0})
        c["count"] += 1
        c["conf_sum"] += o.confidence
        pct = o.confidence * 100.0
        if pct < 20:
            conf_hist["0-20%"] += 1
        elif pct < 40:
            conf_hist["20-40%"] += 1
        elif pct < 60:
            conf_hist["40-60%"] += 1
        elif pct < 80:
            conf_hist["60-80%"] += 1
        else:
            conf_hist["80-100%"] += 1

    class_distribution = [
        {
            "class_name": k,
            "count": int(v["count"]),
            "mean_confidence": round((v["conf_sum"] / v["count"]) * 100.0, 1),
        }
        for k, v in sorted(cls_map.items(), key=lambda x: x[1]["count"], reverse=True)[:15]
    ]

    # Source breakdown
    src_map: Dict[str, Dict[str, int]] = {}
    for s in sessions:
        sb = src_map.setdefault(s.source_type, {"sessions": 0, "objects": 0})
        sb["sessions"] += 1
        sb["objects"] += s.total_objects
    source_breakdown = [{"source_type": k, **v} for k, v in src_map.items()]

    # Job outcomes
    job_status_map: Dict[str, int] = {}
    for j in jobs:
        job_status_map[j.status] = job_status_map.get(j.status, 0) + 1
    job_outcomes = [{"status": k, "count": v} for k, v in job_status_map.items()]

    # User activity (admin sees all, others see self)
    user_activity: List[Dict[str, object]] = []
    user_sessions_map: Dict[str, Dict[str, int]] = {}
    for s in sessions:
        uid = s.user_id or "system"
        ub = user_sessions_map.setdefault(uid, {"sessions": 0, "objects": 0})
        ub["sessions"] += 1
        ub["objects"] += s.total_objects
    if user_sessions_map:
        users = {u.id: u.full_name for u in db.query(User).filter(User.id.in_(list(user_sessions_map.keys()))).all()}
        user_activity = [
            {"user": users.get(uid, uid), **vals}
            for uid, vals in sorted(user_sessions_map.items(), key=lambda x: x[1]["sessions"], reverse=True)
        ]

    return {
        "granularity": granularity,
        "date_from": d_from.isoformat() if d_from else None,
        "date_to": d_to.isoformat() if d_to else None,
        "summary": {
            "total_sessions": total_sessions,
            "total_objects_detected": total_objects,
            "total_events": len(objects),
            "unique_classes": len(class_distribution),
            "mean_confidence_pct": round((sum(confs) / len(confs)) * 100.0, 1) if confs else 0.0,
            "avg_latency_ms": round(sum(lats) / len(lats), 1) if lats else 0.0,
            "min_latency_ms": round(min(lats), 1) if lats else 0.0,
            "max_latency_ms": round(max(lats), 1) if lats else 0.0,
            "avg_fps": round(sum(fps_vals) / len(fps_vals), 1) if fps_vals else 0.0,
            "successful_jobs": job_status_map.get("completed", 0),
            "failed_jobs": job_status_map.get("failed", 0),
        },
        "activity_series": activity_series,
        "class_distribution": class_distribution,
        "confidence_distribution": [{"range": k, "count": v} for k, v in conf_hist.items()],
        "source_breakdown": source_breakdown,
        "job_outcomes": job_outcomes,
        "user_activity": user_activity,
    }


@router.get("/settings/preferences")
def get_preferences(_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.query(SystemSetting).filter(SystemSetting.key == "app_settings").first()
    if row and row.value_json:
        return row.value_json
    return {
        "default_confidence": settings.DEFAULT_CONFIDENCE,
        "default_iou": settings.DEFAULT_IOU,
        "default_imgsz": settings.DEFAULT_IMGSZ,
        "default_allowed_classes": [],
        "frame_width": settings.FRAME_WIDTH,
        "frame_height": settings.FRAME_HEIGHT,
        "cam_index": settings.CAM_INDEX,
        "max_history_records": settings.MAX_HISTORY_RECORDS,
        "theme": "dark",
    }
