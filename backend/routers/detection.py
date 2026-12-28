"""Detection v1 API: image, video, frame, live WebSocket, OpenCV camera, and sessions history."""

from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import List, Optional

import cv2
import numpy as np
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import asc, desc
from sqlalchemy.orm import Session

from backend.core.config import settings
from backend.core.deps import (
    authenticate_websocket,
    client_ip,
    get_current_user,
    is_admin_user,
    require_permissions,
)
from backend.core.rate_limit import rate_limiter
from backend.core.security import (
    safe_resolve_within,
    sanitize_filename,
    sha256_file,
    validate_image_signature,
    validate_video_signature,
)
from backend.db.base import SessionLocal, get_db
from backend.db.models import (
    DetectedObject,
    DetectionResult,
    DetectionSession,
    UploadedFile,
    User,
    new_id,
    utcnow,
)
from backend.detector import (
    camera_manager,
    draw_nexus_annotations,
    encode_image_base64,
    engine,
)
from backend.services.audit import log_audit
from backend.services.monitoring import metrics
from backend.services.video_worker import VideoWorker

logger = logging.getLogger("nexus.detection_v1")

router = APIRouter(prefix="/api/v1", tags=["Detection"])
video_worker = VideoWorker(engine)


class CameraStartPayload(BaseModel):
    source: str = Field(default="webcam", pattern="^(webcam|rtsp)$")
    cam_index: int = Field(default=0, ge=0, le=10)
    rtsp_url: Optional[str] = None
    confidence: float = Field(default=0.25, ge=0.05, le=0.99)
    iou: float = Field(default=0.45, ge=0.1, le=0.95)
    imgsz: int = Field(default=640, ge=160, le=1280)
    allowed_classes: Optional[List[str]] = None
    frame_width: int = Field(default=640, ge=320, le=1920)
    frame_height: int = Field(default=480, ge=240, le=1080)


class CameraConfigPayload(BaseModel):
    confidence: Optional[float] = Field(default=None, ge=0.05, le=0.99)
    iou: Optional[float] = Field(default=None, ge=0.1, le=0.95)
    imgsz: Optional[int] = Field(default=None, ge=160, le=1280)
    allowed_classes: Optional[List[str]] = None


def _parse_classes(raw: Optional[str]) -> List[str]:
    if not raw:
        return []
    raw = raw.strip()
    if not raw or raw.lower() == "all":
        return []
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return [str(x).strip() for x in parsed if str(x).strip() and str(x).strip().lower() != "all"]
    except json.JSONDecodeError:
        pass
    return [x.strip() for x in raw.split(",") if x.strip() and x.strip().lower() != "all"]


def _decode_image(data: bytes) -> np.ndarray:
    arr = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="Invalid or corrupted image content.")
    return img


def _serialize_session(s: DetectionSession, include_objects: bool = False) -> dict:
    payload = {
        "id": s.id,
        "user_id": s.user_id,
        "source_type": s.source_type,
        "status": s.status,
        "filename": s.filename,
        "model_name": s.model_name,
        "device": s.device,
        "width": s.width,
        "height": s.height,
        "confidence_threshold": s.confidence_threshold,
        "iou_threshold": s.iou_threshold,
        "allowed_classes": s.allowed_classes or [],
        "total_objects": s.total_objects,
        "object_counts": s.object_counts or {},
        "average_confidence": round(s.average_confidence, 4),
        "latency_ms": round(s.latency_ms, 2),
        "fps": round(s.fps, 2),
        "duration_seconds": round(s.duration_seconds, 2),
        "frames_processed": s.frames_processed,
        "has_image": bool(s.annotated_file_id),
        "has_original": bool(s.original_file_id),
        "error_message": s.error_message,
        "created_at": s.created_at.isoformat(),
    }
    if include_objects:
        payload["detections"] = [
            {
                "id": o.id,
                "class_id": o.class_id,
                "class_name": o.class_name,
                "confidence": round(o.confidence, 4),
                "color": o.color,
                "bbox": o.bbox,
                "frame_index": o.frame_index,
            }
            for o in s.objects
        ]
    return payload


# ============================================================
# Image Detection
# ============================================================

@router.post("/detection/image")
async def detect_image(
    request: Request,
    file: UploadFile = File(...),
    confidence: float = Form(0.25),
    iou: float = Form(0.45),
    imgsz: int = Form(640),
    allowed_classes: Optional[str] = Form(None),
    save_history: bool = Form(True),
    user: User = Depends(require_permissions("detection:run")),
    db: Session = Depends(get_db),
):
    ok, retry = rate_limiter.check(f"upload:{user.id}", settings.RATE_LIMIT_UPLOAD_PER_MIN, 60)
    if not ok:
        raise HTTPException(status_code=429, detail=f"Rate limit exceeded. Retry in {retry}s.")

    safe_name = sanitize_filename(file.filename or "image.jpg")
    ext = Path(safe_name).suffix.lower()
    if ext not in settings.ALLOWED_IMAGE_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Unsupported image format. Allowed: JPG, JPEG, PNG, WEBP.")

    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
    if len(raw) > settings.MAX_IMAGE_SIZE_BYTES:
        mb = int(settings.MAX_IMAGE_SIZE_BYTES / (1024 * 1024))
        raise HTTPException(status_code=413, detail=f"Image exceeds max upload size ({mb} MB).")

    valid_sig, detected_mime = validate_image_signature(raw)
    if not valid_sig:
        raise HTTPException(status_code=400, detail="Invalid image file signature. Upload rejected for security.")

    img_bgr = _decode_image(raw)
    classes_list = _parse_classes(allowed_classes)

    try:
        result = engine.detect_array(img_bgr, conf=confidence, iou=iou, imgsz=imgsz, allowed_classes=classes_list)
    except Exception as exc:
        logger.exception("Image detection failed: %s", exc)
        raise HTTPException(status_code=500, detail="AI inference engine encountered an error.") from exc

    annotated = draw_nexus_annotations(img_bgr, result["detections"])
    sess_id = new_id("det")

    orig_file_id: Optional[str] = None
    ann_file_id: Optional[str] = None

    if save_history:
        orig_name = f"{sess_id}_orig{ext}"
        ann_name = f"{sess_id}_ann.jpg"
        orig_path = safe_resolve_within(settings.UPLOAD_DIR, settings.UPLOAD_DIR / orig_name)
        ann_path = safe_resolve_within(settings.OUTPUT_DIR, settings.OUTPUT_DIR / ann_name)
        orig_path.write_bytes(raw)
        cv2.imwrite(str(ann_path), annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 92])

        orig_rec = UploadedFile(
            user_id=user.id,
            original_filename=safe_name,
            stored_filename=orig_name,
            storage_path=str(orig_path),
            mime_type=detected_mime or "image/jpeg",
            file_kind="image",
            size_bytes=len(raw),
            sha256=sha256_file(orig_path),
        )
        ann_rec = UploadedFile(
            user_id=user.id,
            original_filename=f"annotated_{safe_name}",
            stored_filename=ann_name,
            storage_path=str(ann_path),
            mime_type="image/jpeg",
            file_kind="output",
            size_bytes=ann_path.stat().st_size,
            sha256=sha256_file(ann_path),
        )
        db.add_all([orig_rec, ann_rec])
        db.flush()
        orig_file_id = orig_rec.id
        ann_file_id = ann_rec.id

        det_sess = DetectionSession(
            id=sess_id,
            user_id=user.id,
            source_type="image",
            status="completed",
            filename=safe_name,
            model_name=result["model_name"],
            device=result["device"],
            width=result["width"],
            height=result["height"],
            confidence_threshold=confidence,
            iou_threshold=iou,
            allowed_classes=result["allowed_classes"],
            total_objects=result["total_objects"],
            object_counts=result["object_counts"],
            average_confidence=result["average_confidence"],
            latency_ms=result["latency_ms"],
            fps=round(1000.0 / result["latency_ms"], 2) if result["latency_ms"] > 0 else 0.0,
            frames_processed=1,
            original_file_id=orig_file_id,
            annotated_file_id=ann_file_id,
        )
        db.add(det_sess)
        db.flush()
        db.add(DetectionResult(
            session_id=sess_id,
            frame_index=0,
            total_objects=result["total_objects"],
            object_counts=result["object_counts"],
            average_confidence=result["average_confidence"],
            preprocess_ms=result["preprocess_ms"],
            inference_ms=result["inference_ms"],
            postprocess_ms=result["postprocess_ms"],
            total_latency_ms=result["latency_ms"],
        ))
        for d in result["detections"]:
            db.add(DetectedObject(
                session_id=sess_id,
                class_id=d["class_id"],
                class_name=d["class_name"],
                confidence=d["confidence"],
                color=d["color"],
                bbox=d["bbox"],
                frame_index=0,
            ))
        db.commit()
        log_audit(
            db,
            action="detection.image",
            user_id=user.id,
            actor_email=user.email,
            resource_type="detection_session",
            resource_id=sess_id,
            ip_address=client_ip(request),
            details={"filename": safe_name, "objects": result["total_objects"]},
        )

    return {
        "session_id": sess_id,
        "filename": safe_name,
        "source_type": "image",
        "width": result["width"],
        "height": result["height"],
        "total_objects": result["total_objects"],
        "object_counts": result["object_counts"],
        "average_confidence": result["average_confidence"],
        "latency_ms": result["latency_ms"],
        "preprocess_ms": result["preprocess_ms"],
        "inference_ms": result["inference_ms"],
        "postprocess_ms": result["postprocess_ms"],
        "confidence_threshold": confidence,
        "iou_threshold": iou,
        "allowed_classes": result["allowed_classes"],
        "device": result["device"],
        "model_name": result["model_name"],
        "detections": result["detections"],
        "original_image": encode_image_base64(img_bgr, ".jpg", 88),
        "annotated_image": encode_image_base64(annotated, ".jpg", 90),
        "created_at": utcnow().isoformat(),
    }


@router.post("/detection/frame/snapshot")
async def save_snapshot(
    request: Request,
    file: UploadFile = File(...),
    confidence: float = Form(0.25),
    iou: float = Form(0.45),
    imgsz: int = Form(640),
    allowed_classes: Optional[str] = Form(None),
    user: User = Depends(require_permissions("detection:run")),
    db: Session = Depends(get_db),
):
    raw = await file.read()
    if not raw or len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Invalid snapshot payload.")
    ok_sig, _ = validate_image_signature(raw)
    if not ok_sig:
        raise HTTPException(status_code=400, detail="Invalid snapshot image format.")

    img_bgr = _decode_image(raw)
    classes_list = _parse_classes(allowed_classes)
    result = engine.detect_array(img_bgr, conf=confidence, iou=iou, imgsz=imgsz, allowed_classes=classes_list)
    annotated = draw_nexus_annotations(img_bgr, result["detections"])
    sess_id = new_id("snp")
    ann_name = f"{sess_id}.jpg"
    ann_path = safe_resolve_within(settings.OUTPUT_DIR, settings.OUTPUT_DIR / ann_name)
    cv2.imwrite(str(ann_path), annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 92])

    ann_rec = UploadedFile(
        user_id=user.id,
        original_filename=f"snapshot_{sess_id[-6:]}.jpg",
        stored_filename=ann_name,
        storage_path=str(ann_path),
        mime_type="image/jpeg",
        file_kind="output",
        size_bytes=ann_path.stat().st_size,
        sha256=sha256_file(ann_path),
    )
    db.add(ann_rec)
    db.flush()

    det_sess = DetectionSession(
        id=sess_id,
        user_id=user.id,
        source_type="snapshot",
        status="completed",
        filename=f"live-snapshot-{sess_id[-6:]}.jpg",
        model_name=result["model_name"],
        device=result["device"],
        width=result["width"],
        height=result["height"],
        confidence_threshold=confidence,
        iou_threshold=iou,
        allowed_classes=result["allowed_classes"],
        total_objects=result["total_objects"],
        object_counts=result["object_counts"],
        average_confidence=result["average_confidence"],
        latency_ms=result["latency_ms"],
        fps=round(1000.0 / result["latency_ms"], 2) if result["latency_ms"] > 0 else 0.0,
        annotated_file_id=ann_rec.id,
    )
    db.add(det_sess)
    db.flush()
    for d in result["detections"]:
        db.add(DetectedObject(
            session_id=sess_id,
            class_id=d["class_id"],
            class_name=d["class_name"],
            confidence=d["confidence"],
            color=d["color"],
            bbox=d["bbox"],
        ))
    db.commit()
    log_audit(
        db,
        action="detection.snapshot",
        user_id=user.id,
        actor_email=user.email,
        resource_type="detection_session",
        resource_id=sess_id,
        ip_address=client_ip(request),
    )
    return {
        "session_id": sess_id,
        "filename": det_sess.filename,
        "width": result["width"],
        "height": result["height"],
        "total_objects": result["total_objects"],
        "object_counts": result["object_counts"],
        "average_confidence": result["average_confidence"],
        "latency_ms": result["latency_ms"],
        "detections": result["detections"],
        "annotated_image": encode_image_base64(annotated, ".jpg", 90),
        "created_at": utcnow().isoformat(),
    }


# ============================================================
# Video Detection Submission
# ============================================================

@router.post("/detection/video", status_code=202)
async def detect_video(
    request: Request,
    file: UploadFile = File(...),
    confidence: float = Form(0.25),
    iou: float = Form(0.45),
    imgsz: int = Form(640),
    frame_skip: int = Form(2),
    allowed_classes: Optional[str] = Form(None),
    user: User = Depends(require_permissions("detection:run")),
    db: Session = Depends(get_db),
):
    ok, retry = rate_limiter.check(f"upload:{user.id}", settings.RATE_LIMIT_UPLOAD_PER_MIN, 60)
    if not ok:
        raise HTTPException(status_code=429, detail=f"Rate limit exceeded. Retry in {retry}s.")

    safe_name = sanitize_filename(file.filename or "video.mp4")
    ext = Path(safe_name).suffix.lower()
    if ext not in settings.ALLOWED_VIDEO_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Unsupported video format. Allowed: MP4, MOV, AVI, MKV, WEBM.")

    stored = f"vid_{uuid.uuid4().hex[:12]}{ext}"
    upload_path = safe_resolve_within(settings.UPLOAD_DIR, settings.UPLOAD_DIR / stored)

    written = 0
    first_chunk = b""
    try:
        with upload_path.open("wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                if not first_chunk:
                    first_chunk = chunk[:32]
                    if not validate_video_signature(first_chunk):
                        out.close()
                        upload_path.unlink(missing_ok=True)
                        raise HTTPException(status_code=400, detail="Invalid video file container signature.")
                written += len(chunk)
                if written > settings.MAX_VIDEO_SIZE_BYTES:
                    out.close()
                    upload_path.unlink(missing_ok=True)
                    mb = int(settings.MAX_VIDEO_SIZE_BYTES / (1024 * 1024))
                    raise HTTPException(status_code=413, detail=f"Video exceeds max upload size ({mb} MB).")
                out.write(chunk)
    except HTTPException:
        raise
    except Exception as exc:
        upload_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail="Failed to store uploaded video.") from exc

    if written == 0:
        upload_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Uploaded video file is empty.")

    try:
        job_id = video_worker.submit(
            user_id=user.id,
            filename=safe_name,
            input_path=upload_path,
            confidence=confidence,
            iou=iou,
            imgsz=imgsz,
            frame_skip=frame_skip,
            allowed_classes=_parse_classes(allowed_classes),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    log_audit(
        db,
        action="detection.video_queued",
        user_id=user.id,
        actor_email=user.email,
        resource_type="processing_job",
        resource_id=job_id,
        ip_address=client_ip(request),
        details={"filename": safe_name, "size_bytes": written},
    )
    return {"job_id": job_id, "status": "queued", "filename": safe_name}


# ============================================================
# Detection Sessions History (Search, Filter, Pagination, Sort)
# ============================================================

@router.get("/detection/sessions")
def list_sessions(
    search: Optional[str] = Query(None),
    source_type: Optional[str] = Query(None),
    object_class: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    min_confidence: Optional[float] = Query(None, ge=0.0, le=1.0),
    max_confidence: Optional[float] = Query(None, ge=0.0, le=1.0),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    user_id_filter: Optional[str] = Query(None, alias="user_id"),
    sort_by: str = Query("created_at", pattern="^(created_at|total_objects|average_confidence|latency_ms)$"),
    sort_dir: str = Query("desc", pattern="^(asc|desc)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    user: User = Depends(require_permissions("detection:read")),
    db: Session = Depends(get_db),
):
    q = db.query(DetectionSession)
    admin = is_admin_user(user)
    if not admin:
        q = q.filter(DetectionSession.user_id == user.id)
    elif user_id_filter:
        q = q.filter(DetectionSession.user_id == user_id_filter)

    if source_type and source_type != "all":
        q = q.filter(DetectionSession.source_type == source_type)
    if status_filter and status_filter != "all":
        q = q.filter(DetectionSession.status == status_filter)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter(DetectionSession.filename.ilike(like))
    if object_class:
        sub = db.query(DetectedObject.session_id).filter(DetectedObject.class_name.ilike(f"%{object_class.strip()}%"))
        q = q.filter(DetectionSession.id.in_(sub))
    if min_confidence is not None:
        q = q.filter(DetectionSession.average_confidence >= min_confidence)
    if max_confidence is not None:
        q = q.filter(DetectionSession.average_confidence <= max_confidence)
    if date_from:
        try:
            q = q.filter(DetectionSession.created_at >= datetime.fromisoformat(date_from.replace("Z", "+00:00")))
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid date_from ISO format.")
    if date_to:
        try:
            q = q.filter(DetectionSession.created_at <= datetime.fromisoformat(date_to.replace("Z", "+00:00")))
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid date_to ISO format.")

    total = q.count()
    col = getattr(DetectionSession, sort_by)
    order_fn = asc if sort_dir == "asc" else desc
    rows = q.order_by(order_fn(col)).offset((page - 1) * page_size).limit(page_size).all()

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, (total + page_size - 1) // page_size),
        "items": [_serialize_session(r, include_objects=False) for r in rows],
    }


@router.get("/detection/sessions/{session_id}")
def get_session(
    session_id: str,
    user: User = Depends(require_permissions("detection:read")),
    db: Session = Depends(get_db),
):
    sess = db.query(DetectionSession).filter(DetectionSession.id == session_id).first()
    if not sess:
        raise HTTPException(status_code=404, detail="Detection session not found.")
    if not is_admin_user(user) and sess.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied to another user's detection session.")
    return _serialize_session(sess, include_objects=True)


@router.get("/detection/sessions/{session_id}/image")
def get_session_image(
    session_id: str,
    variant: str = Query("annotated", pattern="^(annotated|original)$"),
    user: User = Depends(require_permissions("detection:read")),
    db: Session = Depends(get_db),
):
    sess = db.query(DetectionSession).filter(DetectionSession.id == session_id).first()
    if not sess:
        raise HTTPException(status_code=404, detail="Detection session not found.")
    if not is_admin_user(user) and sess.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied.")
    fid = sess.annotated_file_id if variant == "annotated" else sess.original_file_id
    if not fid:
        raise HTTPException(status_code=404, detail="Image not stored for this session.")
    frec = db.query(UploadedFile).filter(UploadedFile.id == fid).first()
    if not frec:
        raise HTTPException(status_code=404, detail="File metadata missing.")
    path = Path(frec.storage_path)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Image file missing on disk.")
    return FileResponse(path, media_type=frec.mime_type)


@router.delete("/detection/sessions/{session_id}")
def delete_session(
    session_id: str,
    request: Request,
    user: User = Depends(require_permissions("detection:delete")),
    db: Session = Depends(get_db),
):
    sess = db.query(DetectionSession).filter(DetectionSession.id == session_id).first()
    if not sess:
        raise HTTPException(status_code=404, detail="Detection session not found.")
    if not is_admin_user(user) and sess.user_id != user.id:
        raise HTTPException(status_code=403, detail="Cannot delete another user's session.")

    for fid in (sess.original_file_id, sess.annotated_file_id):
        if fid:
            frec = db.query(UploadedFile).filter(UploadedFile.id == fid).first()
            if frec:
                try:
                    Path(frec.storage_path).unlink(missing_ok=True)
                except OSError:
                    pass
                db.delete(frec)

    db.delete(sess)
    db.commit()
    log_audit(
        db,
        action="detection.session_deleted",
        user_id=user.id,
        actor_email=user.email,
        resource_type="detection_session",
        resource_id=session_id,
        ip_address=client_ip(request),
    )
    return {"deleted": True, "id": session_id}


@router.delete("/detection/sessions")
def clear_sessions(
    request: Request,
    user: User = Depends(require_permissions("detection:delete")),
    db: Session = Depends(get_db),
):
    """Safely delete all detection sessions owned by the current user (or all for ADMIN/SUPER_ADMIN)."""
    q = db.query(DetectionSession)
    if not is_admin_user(user):
        q = q.filter(DetectionSession.user_id == user.id)
    sessions = q.all()
    count = len(sessions)
    for sess in sessions:
        for fid in (sess.original_file_id, sess.annotated_file_id):
            if fid:
                frec = db.query(UploadedFile).filter(UploadedFile.id == fid).first()
                if frec:
                    try:
                        Path(frec.storage_path).unlink(missing_ok=True)
                    except OSError:
                        pass
                    db.delete(frec)
        db.delete(sess)
    db.commit()
    log_audit(
        db,
        action="detection.history_cleared",
        user_id=user.id,
        actor_email=user.email,
        resource_type="detection_session",
        ip_address=client_ip(request),
        details={"deleted_count": count},
    )
    return {"deleted_count": count}


# ============================================================
# Server-side OpenCV Camera (Protected)
# ============================================================

@router.post("/camera/start")
def camera_start(
    payload: CameraStartPayload,
    user: User = Depends(require_permissions("detection:run")),
):
    try:
        return camera_manager.start(
            source=payload.source,
            cam_index=payload.cam_index,
            rtsp_url=payload.rtsp_url,
            confidence=payload.confidence,
            iou=payload.iou,
            imgsz=payload.imgsz,
            allowed_classes=payload.allowed_classes,
            frame_width=payload.frame_width,
            frame_height=payload.frame_height,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/camera/stop")
def camera_stop(_user: User = Depends(require_permissions("detection:run"))):
    return camera_manager.stop()


@router.post("/camera/pause")
def camera_pause(_user: User = Depends(require_permissions("detection:run"))):
    return camera_manager.pause()


@router.post("/camera/resume")
def camera_resume(_user: User = Depends(require_permissions("detection:run"))):
    return camera_manager.resume()


@router.post("/camera/config")
def camera_config(
    payload: CameraConfigPayload,
    _user: User = Depends(require_permissions("detection:run")),
):
    return camera_manager.update_config(
        confidence=payload.confidence,
        iou=payload.iou,
        imgsz=payload.imgsz,
        allowed_classes=payload.allowed_classes,
    )


@router.get("/camera/status")
def camera_status(_user: User = Depends(get_current_user)):
    return camera_manager.get_status()


@router.get("/camera/stream")
def camera_stream(_user: User = Depends(require_permissions("detection:run"))):
    if not camera_manager.active:
        raise HTTPException(status_code=404, detail="Camera stream is not active.")
    return StreamingResponse(
        camera_manager.stream_mjpeg(),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


# ============================================================
# Authenticated Live WebSocket (/api/v1/ws/detection)
# ============================================================

@router.websocket("/ws/detection")
async def websocket_detection(ws: WebSocket):
    with SessionLocal() as db:
        user = authenticate_websocket(ws, db)
        if not user:
            await ws.close(code=4401, reason="Authentication required")
            return
        if "detection:run" not in set(user.permission_names()):
            await ws.close(code=4403, reason="Permission denied")
            return
        user_id = user.id

    await ws.accept()
    metrics.ws_connected()
    cfg = {
        "confidence": settings.DEFAULT_CONFIDENCE,
        "iou": settings.DEFAULT_IOU,
        "imgsz": 480,
        "allowed_classes": [],
    }
    sess_id = new_id("liv")
    created = False
    frames_count = 0
    total_objects = 0
    conf_sum = 0.0
    lat_sum = 0.0
    counts_agg: dict[str, int] = {}
    started_at = time.time()
    last_flush = started_at
    loop = asyncio.get_running_loop()

    try:
        while True:
            msg = await ws.receive()
            if msg.get("type") == "websocket.disconnect":
                break

            if msg.get("text"):
                try:
                    data = json.loads(msg["text"])
                    if data.get("type") == "config":
                        if "confidence" in data:
                            cfg["confidence"] = max(0.05, min(0.99, float(data["confidence"])))
                        if "iou" in data:
                            cfg["iou"] = max(0.1, min(0.95, float(data["iou"])))
                        if "imgsz" in data:
                            cfg["imgsz"] = max(160, min(960, int(data["imgsz"])))
                        if "allowed_classes" in data:
                            cfg["allowed_classes"] = data["allowed_classes"] or []
                        await ws.send_json({"type": "config_ack", "config": cfg})
                    elif data.get("type") == "ping":
                        await ws.send_json({"type": "pong", "ts": utcnow().isoformat()})
                except (ValueError, TypeError, json.JSONDecodeError):
                    await ws.send_json({"type": "error", "detail": "Invalid JSON message."})
                continue

            raw_bytes = msg.get("bytes")
            if not raw_bytes or len(raw_bytes) > 6 * 1024 * 1024:
                await ws.send_json({"type": "error", "detail": "Invalid frame size."})
                continue

            arr = np.frombuffer(raw_bytes, dtype=np.uint8)
            frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            if frame is None:
                await ws.send_json({"type": "error", "detail": "Corrupted frame."})
                continue

            result = await loop.run_in_executor(
                None,
                lambda f=frame, c=dict(cfg): engine.detect_array(
                    f, conf=c["confidence"], iou=c["iou"], imgsz=c["imgsz"], allowed_classes=c["allowed_classes"]
                ),
            )

            frames_count += 1
            total_objects += result["total_objects"]
            lat_sum += result["latency_ms"]
            if result["total_objects"] > 0:
                conf_sum += result["average_confidence"] * result["total_objects"]
            for k, v in result["object_counts"].items():
                counts_agg[k] = counts_agg.get(k, 0) + v

            now = time.time()
            if not created or (now - last_flush >= 5.0):
                last_flush = now
                elapsed = max(0.001, now - started_at)
                avg_c = (conf_sum / total_objects) if total_objects else 0.0
                avg_l = lat_sum / frames_count
                with SessionLocal() as db:
                    if not created:
                        db.add(DetectionSession(
                            id=sess_id,
                            user_id=user_id,
                            source_type="live",
                            status="completed",
                            filename="browser-webcam-stream",
                            model_name=result["model_name"],
                            device=result["device"],
                            width=result["width"],
                            height=result["height"],
                            confidence_threshold=cfg["confidence"],
                            iou_threshold=cfg["iou"],
                            allowed_classes=cfg["allowed_classes"],
                            total_objects=total_objects,
                            object_counts=counts_agg,
                            average_confidence=round(avg_c, 4),
                            latency_ms=round(avg_l, 2),
                            fps=round(frames_count / elapsed, 2),
                            duration_seconds=round(elapsed, 2),
                            frames_processed=frames_count,
                        ))
                        created = True
                    else:
                        s = db.query(DetectionSession).filter(DetectionSession.id == sess_id).first()
                        if s:
                            s.total_objects = total_objects
                            s.object_counts = counts_agg
                            s.average_confidence = round(avg_c, 4)
                            s.latency_ms = round(avg_l, 2)
                            s.fps = round(frames_count / elapsed, 2)
                            s.duration_seconds = round(elapsed, 2)
                            s.frames_processed = frames_count
                    for d in result["detections"][:10]:
                        db.add(DetectedObject(
                            session_id=sess_id,
                            class_id=d["class_id"],
                            class_name=d["class_name"],
                            confidence=d["confidence"],
                            color=d["color"],
                            bbox=d["bbox"],
                            frame_index=frames_count,
                        ))
                    db.commit()

            await ws.send_json({
                "type": "detections",
                "session_id": sess_id,
                "width": result["width"],
                "height": result["height"],
                "total_objects": result["total_objects"],
                "object_counts": result["object_counts"],
                "average_confidence": result["average_confidence"],
                "latency_ms": result["latency_ms"],
                "detections": result["detections"],
                "device": result["device"],
                "timestamp": utcnow().isoformat(),
            })
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.warning("WS /api/v1/ws/detection error: %s", exc)
    finally:
        metrics.ws_disconnected()
        if created and frames_count > 0:
            elapsed = max(0.001, time.time() - started_at)
            with SessionLocal() as db:
                s = db.query(DetectionSession).filter(DetectionSession.id == sess_id).first()
                if s:
                    s.total_objects = total_objects
                    s.object_counts = counts_agg
                    s.average_confidence = round((conf_sum / total_objects) if total_objects else 0.0, 4)
                    s.latency_ms = round(lat_sum / frames_count, 2)
                    s.fps = round(frames_count / elapsed, 2)
                    s.duration_seconds = round(elapsed, 2)
                    s.frames_processed = frames_count
                    db.commit()
