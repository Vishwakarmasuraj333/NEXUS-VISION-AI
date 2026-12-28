"""Background processing jobs API (/api/v1/jobs)."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from backend.core.deps import is_admin_user, require_permissions
from backend.db.base import get_db
from backend.db.models import ProcessingJob, User
from backend.routers.detection import video_worker

router = APIRouter(prefix="/api/v1/jobs", tags=["Jobs"])


def _serialize_job(j: ProcessingJob) -> dict:
    return {
        "job_id": j.id,
        "user_id": j.user_id,
        "session_id": j.session_id,
        "job_type": j.job_type,
        "filename": j.filename,
        "status": j.status,
        "progress": round(j.progress, 1),
        "total_frames": j.total_frames,
        "processed_frames": j.processed_frames,
        "frame_skip": j.frame_skip,
        "fps": round(j.fps, 2),
        "processing_fps": round(j.processing_fps, 2),
        "duration_seconds": round(j.duration_seconds, 2),
        "eta_seconds": round(j.eta_seconds, 1) if j.eta_seconds is not None else None,
        "width": j.width,
        "height": j.height,
        "confidence_threshold": j.confidence_threshold,
        "iou_threshold": j.iou_threshold,
        "allowed_classes": j.allowed_classes or [],
        "total_detections": j.total_detections,
        "unique_classes": j.unique_classes,
        "peak_objects_per_frame": j.peak_objects_per_frame,
        "average_confidence": round(j.average_confidence, 4),
        "average_latency_ms": round(j.average_latency_ms, 2),
        "object_counts": j.object_counts or {},
        "timeline_sample": j.timeline_sample or [],
        "encoder": j.encoder,
        "has_output": bool(j.output_path and Path(j.output_path).exists()),
        "has_original": bool(j.original_path and Path(j.original_path).exists()),
        "error": j.error_message,
        "created_at": j.created_at.isoformat(),
        "completed_at": j.completed_at.isoformat() if j.completed_at else None,
    }


@router.get("")
def list_jobs(
    limit: int = Query(30, ge=1, le=100),
    user: User = Depends(require_permissions("detection:read")),
    db: Session = Depends(get_db),
):
    q = db.query(ProcessingJob)
    if not is_admin_user(user):
        q = q.filter(ProcessingJob.user_id == user.id)
    rows = q.order_by(ProcessingJob.created_at.desc()).limit(limit).all()
    return {"items": [_serialize_job(r) for r in rows]}


@router.get("/{job_id}")
def get_job(
    job_id: str,
    user: User = Depends(require_permissions("detection:read")),
    db: Session = Depends(get_db),
):
    job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Processing job not found.")
    if not is_admin_user(user) and job.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied.")
    return _serialize_job(job)


@router.post("/{job_id}/cancel")
def cancel_job(
    job_id: str,
    user: User = Depends(require_permissions("detection:run")),
    db: Session = Depends(get_db),
):
    job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Processing job not found.")
    if not is_admin_user(user) and job.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied.")
    ok = video_worker.cancel(job_id)
    if not ok:
        raise HTTPException(status_code=400, detail="Job is not currently running.")
    return {"cancelled": True, "job_id": job_id}


@router.get("/{job_id}/output")
def download_job_output(
    job_id: str,
    download: bool = Query(False),
    user: User = Depends(require_permissions("detection:read")),
    db: Session = Depends(get_db),
):
    job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
    if not job or not job.output_path:
        raise HTTPException(status_code=404, detail="Processed video not found.")
    if not is_admin_user(user) and job.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied.")
    path = Path(job.output_path)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Processed video file missing on disk.")
    headers = {}
    if download:
        headers["Content-Disposition"] = f'attachment; filename="nexus_{job.filename}.mp4"'
    return FileResponse(path, media_type="video/mp4", headers=headers)


@router.delete("/{job_id}")
def delete_job(
    job_id: str,
    user: User = Depends(require_permissions("detection:delete")),
    db: Session = Depends(get_db),
):
    job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Processing job not found.")
    if not is_admin_user(user) and job.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied.")
    video_worker.cancel(job_id)
    for p in (job.original_path, job.output_path):
        if p:
            try:
                Path(p).unlink(missing_ok=True)
            except OSError:
                pass
    db.delete(job)
    db.commit()
    return {"deleted": True, "job_id": job_id}
