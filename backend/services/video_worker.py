"""SQLAlchemy-backed background video processing worker with H.264 MP4 output."""

from __future__ import annotations

import logging
import shutil
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import cv2

from backend.core.config import settings
from backend.db.base import SessionLocal
from backend.db.models import (
    DetectedObject,
    DetectionResult,
    DetectionSession,
    ProcessingJob,
    new_id,
    utcnow,
)
from backend.detector import VisionEngine, draw_nexus_annotations

logger = logging.getLogger("nexus.video_v3")


def get_ffmpeg_exe() -> Optional[str]:
    try:
        import imageio_ffmpeg
        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and Path(exe).exists():
            return exe
    except Exception:
        pass
    return shutil.which("ffmpeg")


class VideoWorker:
    """Thread-safe async YOLOv8 video processor writing status to SQLAlchemy ProcessingJob."""

    def __init__(self, vision_engine: VisionEngine) -> None:
        self.engine = vision_engine
        self._lock = threading.Lock()
        self._cancel_events: Dict[str, threading.Event] = {}
        self._threads: Dict[str, threading.Thread] = {}

    @property
    def active_job_count(self) -> int:
        with self._lock:
            return sum(1 for t in self._threads.values() if t.is_alive())

    def submit(
        self,
        *,
        user_id: Optional[str],
        filename: str,
        input_path: Path,
        confidence: float = 0.25,
        iou: float = 0.45,
        imgsz: int = 640,
        frame_skip: int = 2,
        allowed_classes: Optional[List[str]] = None,
    ) -> str:
        cap = cv2.VideoCapture(str(input_path))
        if not cap.isOpened():
            input_path.unlink(missing_ok=True)
            raise ValueError("Unable to open video file. Please upload a valid MP4, MOV, AVI, MKV, or WEBM video.")

        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 24.0)
        if fps <= 0 or fps > 240:
            fps = 24.0
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        duration = (total_frames / fps) if (total_frames > 0 and fps > 0) else 0.0
        cap.release()

        if duration > settings.MAX_VIDEO_DURATION_SECONDS:
            input_path.unlink(missing_ok=True)
            raise ValueError(
                f"Video duration ({duration:.0f}s) exceeds maximum allowed ({settings.MAX_VIDEO_DURATION_SECONDS}s)."
            )

        job_id = new_id("job")
        output_path = settings.OUTPUT_DIR / f"{job_id}_out.mp4"
        frame_skip = max(1, min(10, int(frame_skip)))

        with SessionLocal() as db:
            job = ProcessingJob(
                id=job_id,
                user_id=user_id,
                job_type="video_detection",
                filename=filename,
                status="queued",
                progress=0.0,
                total_frames=total_frames,
                processed_frames=0,
                frame_skip=frame_skip,
                fps=round(fps, 2),
                duration_seconds=round(duration, 2),
                width=width,
                height=height,
                confidence_threshold=confidence,
                iou_threshold=iou,
                allowed_classes=allowed_classes or [],
                original_path=str(input_path),
                output_path=str(output_path),
                encoder="pending",
            )
            db.add(job)
            db.commit()

        evt = threading.Event()
        thread = threading.Thread(
            target=self._run,
            args=(job_id, user_id, filename, input_path, output_path, imgsz, evt),
            daemon=True,
            name=f"nexus-vid-{job_id}",
        )
        with self._lock:
            self._cancel_events[job_id] = evt
            self._threads[job_id] = thread
        thread.start()
        return job_id

    def cancel(self, job_id: str) -> bool:
        with self._lock:
            evt = self._cancel_events.get(job_id)
            if evt:
                evt.set()
                return True
        return False

    def _transcode_h264(self, raw_mp4: Path, final_mp4: Path) -> bool:
        ffmpeg = get_ffmpeg_exe()
        if not ffmpeg:
            return False
        cmd = [
            ffmpeg, "-y", "-i", str(raw_mp4),
            "-c:v", "libx264", "-preset", "fast", "-crf", "23",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an",
            str(final_mp4),
        ]
        try:
            proc = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=300, check=False)
            return proc.returncode == 0 and final_mp4.exists() and final_mp4.stat().st_size > 0
        except Exception as exc:
            logger.warning("FFmpeg transcode failed: %s", exc)
            return False

    def _run(
        self,
        job_id: str,
        user_id: Optional[str],
        filename: str,
        input_path: Path,
        output_path: Path,
        imgsz: int,
        cancel_event: threading.Event,
    ) -> None:
        raw_out = settings.OUTPUT_DIR / f"{job_id}_raw.mp4"
        cap: Optional[cv2.VideoCapture] = None
        writer: Optional[cv2.VideoWriter] = None

        try:
            with SessionLocal() as db:
                job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
                if not job:
                    return
                job.status = "processing"
                frame_skip = job.frame_skip
                conf = job.confidence_threshold
                iou = job.iou_threshold
                allowed_classes = job.allowed_classes or None
                fps = job.fps or 24.0
                total_frames = job.total_frames
                width = job.width
                height = job.height
                db.commit()

            self.engine.ensure_loaded()

            cap = cv2.VideoCapture(str(input_path))
            if not cap.isOpened():
                raise RuntimeError("Failed to open video file for processing.")

            out_w = width if width % 2 == 0 else max(2, width - 1)
            out_h = height if height % 2 == 0 else max(2, height - 1)
            if out_w > 1280:
                scale = 1280.0 / out_w
                out_w = 1280
                out_h = int(round(out_h * scale))
                if out_h % 2 != 0:
                    out_h -= 1

            writer = cv2.VideoWriter(str(raw_out), cv2.VideoWriter_fourcc(*"mp4v"), fps, (out_w, out_h))
            if not writer.isOpened():
                raise RuntimeError("Failed to initialize output video encoder.")

            frame_idx = 0
            inferred_frames = 0
            total_detections = 0
            peak_objects = 0
            conf_sum = 0.0
            latency_sum = 0.0
            object_counts: Dict[str, int] = {}
            last_detections: List[Dict[str, Any]] = []
            sampled_events: List[Dict[str, Any]] = []
            timeline_sample: List[Dict[str, Any]] = []
            sample_interval = max(1, (total_frames // 40) if total_frames > 0 else 15)

            t_start = time.time()
            last_db = t_start

            while True:
                if cancel_event.is_set():
                    with SessionLocal() as db:
                        job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
                        if job:
                            job.status = "cancelled"
                            job.completed_at = utcnow()
                            db.commit()
                    raw_out.unlink(missing_ok=True)
                    output_path.unlink(missing_ok=True)
                    return

                ret, frame = cap.read()
                if not ret or frame is None:
                    break

                if frame.shape[1] != out_w or frame.shape[0] != out_h:
                    frame = cv2.resize(frame, (out_w, out_h))

                if frame_idx % frame_skip == 0:
                    result = self.engine.detect_array(
                        frame, conf=conf, iou=iou, imgsz=imgsz, allowed_classes=allowed_classes
                    )
                    last_detections = result["detections"]
                    inferred_frames += 1
                    latency_sum += result["latency_ms"]
                    count_now = result["total_objects"]
                    total_detections += count_now
                    peak_objects = max(peak_objects, count_now)
                    if count_now > 0:
                        conf_sum += result["average_confidence"] * count_now
                    for cname, cval in result["object_counts"].items():
                        object_counts[cname] = object_counts.get(cname, 0) + cval
                    if len(sampled_events) < 200 and result["detections"]:
                        for d in result["detections"][:5]:
                            sampled_events.append({**d, "frame_index": frame_idx})

                annotated = draw_nexus_annotations(frame, last_detections)
                writer.write(annotated)
                frame_idx += 1

                if frame_idx % sample_interval == 0 or frame_idx == 1:
                    timeline_sample.append({
                        "frame": frame_idx,
                        "time_sec": round(frame_idx / fps, 1),
                        "objects": len(last_detections),
                    })

                now = time.time()
                if now - last_db >= 0.4:
                    elapsed = max(0.001, now - t_start)
                    proc_fps = frame_idx / elapsed
                    prog = min(95.0, (frame_idx / total_frames) * 95.0) if total_frames > 0 else min(90.0, frame_idx * 0.5)
                    eta = ((total_frames - frame_idx) / proc_fps) if (total_frames > 0 and proc_fps > 0) else None
                    with SessionLocal() as db:
                        job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
                        if job:
                            job.processed_frames = frame_idx
                            job.progress = round(prog, 1)
                            job.processing_fps = round(proc_fps, 2)
                            job.eta_seconds = round(eta, 1) if eta is not None else None
                            job.width = out_w
                            job.height = out_h
                            job.total_detections = total_detections
                            job.unique_classes = len(object_counts)
                            job.peak_objects_per_frame = peak_objects
                            job.average_confidence = round((conf_sum / total_detections) if total_detections else 0.0, 4)
                            job.average_latency_ms = round((latency_sum / inferred_frames) if inferred_frames else 0.0, 2)
                            job.object_counts = object_counts
                            job.timeline_sample = timeline_sample[-50:]
                            db.commit()
                    last_db = now

            cap.release()
            cap = None
            writer.release()
            writer = None

            if not raw_out.exists():
                raise RuntimeError("Annotated video file was not created.")

            with SessionLocal() as db:
                job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
                if job:
                    job.progress = 96.0
                    db.commit()

            if self._transcode_h264(raw_out, output_path):
                encoder = "h264"
                raw_out.unlink(missing_ok=True)
            else:
                shutil.move(str(raw_out), str(output_path))
                encoder = "mp4v"

            elapsed = max(0.001, time.time() - t_start)
            avg_conf = (conf_sum / total_detections) if total_detections else 0.0
            avg_lat = (latency_sum / inferred_frames) if inferred_frames else 0.0

            with SessionLocal() as db:
                det_sess = DetectionSession(
                    id=new_id("det"),
                    user_id=user_id,
                    source_type="video",
                    status="completed",
                    filename=filename,
                    model_name=self.engine.model_name,
                    device=self.engine.device,
                    width=out_w,
                    height=out_h,
                    confidence_threshold=conf,
                    iou_threshold=iou,
                    allowed_classes=allowed_classes or [],
                    total_objects=total_detections,
                    object_counts=object_counts,
                    average_confidence=round(avg_conf, 4),
                    latency_ms=round(avg_lat, 2),
                    fps=round(frame_idx / elapsed, 2),
                    duration_seconds=round(frame_idx / fps, 2),
                    frames_processed=frame_idx,
                )
                db.add(det_sess)
                db.flush()
                db.add(DetectionResult(
                    session_id=det_sess.id,
                    frame_index=frame_idx,
                    total_objects=total_detections,
                    object_counts=object_counts,
                    average_confidence=round(avg_conf, 4),
                    inference_ms=round(avg_lat, 2),
                    total_latency_ms=round(avg_lat, 2),
                ))
                for ev in sampled_events[:150]:
                    db.add(DetectedObject(
                        session_id=det_sess.id,
                        class_id=int(ev.get("class_id", 0)),
                        class_name=str(ev.get("class_name", "unknown")),
                        confidence=float(ev.get("confidence", 0.0)),
                        color=str(ev.get("color", "#00D9FF")),
                        bbox=ev.get("bbox", {}),
                        frame_index=int(ev.get("frame_index", 0)),
                    ))

                job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
                if job:
                    job.session_id = det_sess.id
                    job.status = "completed"
                    job.progress = 100.0
                    job.total_frames = max(total_frames, frame_idx)
                    job.processed_frames = frame_idx
                    job.duration_seconds = round(frame_idx / fps, 2)
                    job.processing_fps = round(frame_idx / elapsed, 2)
                    job.eta_seconds = 0.0
                    job.width = out_w
                    job.height = out_h
                    job.total_detections = total_detections
                    job.unique_classes = len(object_counts)
                    job.peak_objects_per_frame = peak_objects
                    job.average_confidence = round(avg_conf, 4)
                    job.average_latency_ms = round(avg_lat, 2)
                    job.object_counts = object_counts
                    job.timeline_sample = timeline_sample[-50:]
                    job.encoder = encoder
                    job.completed_at = utcnow()
                db.commit()
            logger.info("Video job %s completed (%d frames, %d detections, %s)", job_id, frame_idx, total_detections, encoder)
        except Exception as exc:
            logger.exception("Video job %s failed: %s", job_id, exc)
            with SessionLocal() as db:
                job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
                if job:
                    job.status = "failed"
                    job.error_message = str(exc)[:500]
                    job.completed_at = utcnow()
                    db.commit()
            raw_out.unlink(missing_ok=True)
            output_path.unlink(missing_ok=True)
        finally:
            if cap is not None:
                cap.release()
            if writer is not None:
                writer.release()
            with self._lock:
                self._cancel_events.pop(job_id, None)
                self._threads.pop(job_id, None)
