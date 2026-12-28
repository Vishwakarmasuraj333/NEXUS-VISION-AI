"""Thread-safe YOLOv8 detection engine and multi-threaded OpenCV camera manager."""

from __future__ import annotations

import base64
import logging
import platform
import queue
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, Generator, List, Optional, Tuple

import cv2
import numpy as np

from backend.core.config import settings
from backend.db.base import SessionLocal
from backend.db.models import DetectedObject, DetectionSession, UploadedFile, new_id, utcnow
from backend.core.security import sha256_file

logger = logging.getLogger("nexus.detector")

try:
    import torch
except ImportError:
    torch = None

try:
    import ultralytics
    from ultralytics import YOLO
except ImportError:
    ultralytics = None
    YOLO = None

IS_MAC = platform.system() == "Darwin"

# NEXUS VISION AI brand palette (hex + BGR tuples for OpenCV)
NEXUS_PALETTE_HEX = [
    "#00D9FF",  # Primary cyan
    "#35E6A5",  # Success emerald
    "#287BFF",  # Electric blue
    "#806BFF",  # Violet
    "#FFBE55",  # Warning amber
    "#FF5D73",  # Error rose
    "#38BDF8",  # Sky
    "#A78BFA",  # Soft violet
]

# Signature colors for the Core 4 detection preset
PRIORITY_CLASS_COLORS: Dict[str, str] = {
    "person": "#00D9FF",
    "car": "#287BFF",
    "dog": "#35E6A5",
    "cat": "#806BFF",
}


def hex_to_bgr(hex_color: str) -> Tuple[int, int, int]:
    h = hex_color.lstrip("#")
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    return (b, g, r)


def get_class_color_hex(class_id: int, class_name: str = "") -> str:
    low = class_name.lower()
    if low in PRIORITY_CLASS_COLORS:
        return PRIORITY_CLASS_COLORS[low]
    return NEXUS_PALETTE_HEX[class_id % len(NEXUS_PALETTE_HEX)]


def draw_nexus_annotations(
    image_bgr: np.ndarray,
    detections: List[Dict[str, Any]],
    *,
    show_overlay_hud: bool = False,
    hud_lines: Optional[List[Tuple[str, str]]] = None,
) -> np.ndarray:
    """Render sleek NEXUS VISION AI bounding boxes with corner brackets and label pills."""
    canvas = image_bgr.copy()
    h, w = canvas.shape[:2]
    scale = max(0.45, min(1.1, min(w, h) / 720.0))
    thickness = max(2, int(round(scale * 2.6)))
    corner_len_base = max(10, int(round(scale * 24)))
    font = cv2.FONT_HERSHEY_SIMPLEX
    font_scale = max(0.42, scale * 0.56)
    font_thick = max(1, int(round(scale * 1.4)))

    overlay = canvas.copy()
    for det in detections:
        box = det["bbox"]
        x1 = max(0, min(w - 1, int(round(box["x1"]))))
        y1 = max(0, min(h - 1, int(round(box["y1"]))))
        x2 = max(0, min(w - 1, int(round(box["x2"]))))
        y2 = max(0, min(h - 1, int(round(box["y2"]))))
        if x2 <= x1 or y2 <= y1:
            continue
        color_bgr = hex_to_bgr(det["color"])
        # Subtle fill tint
        cv2.rectangle(overlay, (x1, y1), (x2, y2), color_bgr, -1)

    cv2.addWeighted(overlay, 0.08, canvas, 0.92, 0, canvas)

    for det in detections:
        box = det["bbox"]
        x1 = max(0, min(w - 1, int(round(box["x1"]))))
        y1 = max(0, min(h - 1, int(round(box["y1"]))))
        x2 = max(0, min(w - 1, int(round(box["x2"]))))
        y2 = max(0, min(h - 1, int(round(box["y2"]))))
        if x2 <= x1 or y2 <= y1:
            continue

        color_bgr = hex_to_bgr(det["color"])
        # Thin outer box
        cv2.rectangle(canvas, (x1, y1), (x2, y2), color_bgr, 1, cv2.LINE_AA)

        # Glowing corner brackets
        clen = min(corner_len_base, (x2 - x1) // 3, (y2 - y1) // 3)
        if clen >= 4:
            # Top-left
            cv2.line(canvas, (x1, y1), (x1 + clen, y1), color_bgr, thickness, cv2.LINE_AA)
            cv2.line(canvas, (x1, y1), (x1, y1 + clen), color_bgr, thickness, cv2.LINE_AA)
            # Top-right
            cv2.line(canvas, (x2, y1), (x2 - clen, y1), color_bgr, thickness, cv2.LINE_AA)
            cv2.line(canvas, (x2, y1), (x2, y1 + clen), color_bgr, thickness, cv2.LINE_AA)
            # Bottom-left
            cv2.line(canvas, (x1, y2), (x1 + clen, y2), color_bgr, thickness, cv2.LINE_AA)
            cv2.line(canvas, (x1, y2), (x1, y2 - clen), color_bgr, thickness, cv2.LINE_AA)
            # Bottom-right
            cv2.line(canvas, (x2, y2), (x2 - clen, y2), color_bgr, thickness, cv2.LINE_AA)
            cv2.line(canvas, (x2, y2), (x2, y2 - clen), color_bgr, thickness, cv2.LINE_AA)

        # Label pill
        label = f"{det['class_name'].upper()} {det['confidence'] * 100:.0f}%"
        (tw, th), baseline = cv2.getTextSize(label, font, font_scale, font_thick)
        pad_x, pad_y = 6, 4
        pill_w = tw + pad_x * 2
        pill_h = th + pad_y * 2 + baseline // 2
        py1 = y1 - pill_h - 2
        if py1 < 0:
            py1 = y1 + 2
        py2 = py1 + pill_h
        px1 = x1
        px2 = min(w - 1, x1 + pill_w)

        pill_bg = (25, 17, 11)  # Deep navy BGR close to #0B1728
        cv2.rectangle(canvas, (px1, py1), (px2, py2), pill_bg, -1)
        cv2.rectangle(canvas, (px1, py1), (px2, py2), color_bgr, 1, cv2.LINE_AA)
        # Small color accent bar on left edge of pill
        cv2.rectangle(canvas, (px1, py1), (min(px2, px1 + 3), py2), color_bgr, -1)
        text_y = py1 + pad_y + th
        cv2.putText(
            canvas,
            label,
            (px1 + pad_x + 2, text_y),
            font,
            font_scale,
            (255, 248, 245),  # #F5F8FF in BGR
            font_thick,
            cv2.LINE_AA,
        )

    if show_overlay_hud and hud_lines:
        box_h = 16 + len(hud_lines) * 20
        box_w = 210
        hud_overlay = canvas.copy()
        cv2.rectangle(hud_overlay, (10, 10), (10 + box_w, 10 + box_h), (25, 17, 11), -1)
        cv2.addWeighted(hud_overlay, 0.72, canvas, 0.28, 0, canvas)
        cv2.rectangle(canvas, (10, 10), (10 + box_w, 10 + box_h), hex_to_bgr("#00D9FF"), 1, cv2.LINE_AA)
        y = 28
        for text, color_hex in hud_lines:
            cv2.putText(
                canvas,
                text,
                (18, y),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.48,
                hex_to_bgr(color_hex),
                1,
                cv2.LINE_AA,
            )
            y += 20

    return canvas


def encode_image_base64(image_bgr: np.ndarray, ext: str = ".jpg", quality: int = 88) -> str:
    if ext.lower() == ".png":
        ok, buf = cv2.imencode(".png", image_bgr)
        mime = "image/png"
    else:
        ok, buf = cv2.imencode(".jpg", image_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
        mime = "image/jpeg"
    if not ok:
        raise RuntimeError("Failed to encode image.")
    return f"data:{mime};base64,{base64.b64encode(buf.tobytes()).decode('ascii')}"


class VisionEngine:
    """Thread-safe wrapper around the YOLOv8n model lifecycle and inference."""

    def __init__(self) -> None:
        self._load_lock = threading.Lock()
        self._infer_lock = threading.Lock()
        self.model: Any = None
        self.device: str = "cpu"
        self.model_name: str = settings.MODEL_PATH.name
        self.model_loading: bool = False
        self.model_error: Optional[str] = None
        self.classes: List[str] = []
        self._name_to_id: Dict[str, int] = {}

    @property
    def is_loaded(self) -> bool:
        return self.model is not None

    def load(self) -> None:
        if self.model is not None:
            return
        with self._load_lock:
            if self.model is not None:
                return
            self.model_loading = True
            self.model_error = None
            try:
                if YOLO is None:
                    raise RuntimeError("ultralytics package is not installed.")

                if settings.USE_OPENVINO and settings.OPENVINO_MODEL_PATH.exists():
                    logger.info("Loading OpenVINO model from %s", settings.OPENVINO_MODEL_PATH)
                    model = YOLO(str(settings.OPENVINO_MODEL_PATH))
                    self.device = "openvino"
                    self.model_name = settings.OPENVINO_MODEL_PATH.name
                else:
                    if not settings.MODEL_PATH.exists():
                        if settings.MODEL_AUTO_DOWNLOAD and settings.MODEL_PATH.suffix.lower() == ".pt":
                            from ultralytics.utils.downloads import attempt_download_asset

                            logger.info(
                                "Model weights missing at %s; downloading official Ultralytics asset...",
                                settings.MODEL_PATH,
                            )
                            settings.MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
                            attempt_download_asset(settings.MODEL_PATH)
                        if not settings.MODEL_PATH.exists():
                            raise FileNotFoundError(
                                f"Model weights not found at {settings.MODEL_PATH}. "
                                "Enable MODEL_AUTO_DOWNLOAD=true or download official weights from Ultralytics."
                            )
                    logger.info("Loading YOLO model from %s", settings.MODEL_PATH)
                    model = YOLO(str(settings.MODEL_PATH))
                    if IS_MAC:
                        self.device = "cpu"
                    else:
                        self.device = "cuda" if (torch and torch.cuda.is_available()) else "cpu"
                    model.to(self.device)
                    self.model_name = settings.MODEL_PATH.name

                names = model.names
                if isinstance(names, dict):
                    self.classes = [str(names[k]) for k in sorted(names.keys())]
                    self._name_to_id = {str(v).lower(): int(k) for k, v in names.items()}
                else:
                    self.classes = [str(n) for n in names]
                    self._name_to_id = {str(n).lower(): i for i, n in enumerate(self.classes)}

                self.model = model
                logger.info(
                    "Model loaded successfully: %s on %s (%d classes)",
                    self.model_name,
                    self.device,
                    len(self.classes),
                )
            except Exception as exc:
                self.model_error = str(exc)
                logger.exception("Failed to load YOLO model: %s", exc)
                raise
            finally:
                self.model_loading = False

    def ensure_loaded(self) -> None:
        if not self.is_loaded:
            self.load()

    def resolve_class_ids(self, allowed_classes: Optional[List[str]]) -> Tuple[Optional[List[int]], List[str]]:
        if not allowed_classes:
            return None, []
        clean = [c.strip().lower() for c in allowed_classes if c and c.strip()]
        if not clean or "all" in clean:
            return None, []
        ids = [self._name_to_id[c] for c in clean if c in self._name_to_id]
        matched_names = [c for c in clean if c in self._name_to_id]
        if not ids:
            return None, []
        return ids, matched_names

    def detect_array(
        self,
        frame_bgr: np.ndarray,
        *,
        conf: float = 0.25,
        iou: float = 0.45,
        imgsz: int = 640,
        allowed_classes: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """Run real YOLOv8 inference on a BGR NumPy image array."""
        self.ensure_loaded()
        conf = max(0.05, min(0.99, float(conf)))
        iou = max(0.1, min(0.95, float(iou)))
        imgsz = int(max(160, min(1280, imgsz)))
        class_ids, normalized_allowed = self.resolve_class_ids(allowed_classes)

        h, w = frame_bgr.shape[:2]
        t_start = time.perf_counter()
        with self._infer_lock:
            results = self.model.predict(
                source=frame_bgr,
                conf=conf,
                iou=iou,
                imgsz=imgsz,
                classes=class_ids,
                device=None if self.device == "openvino" else self.device,
                verbose=False,
            )[0]
        t_end = time.perf_counter()

        total_ms = (t_end - t_start) * 1000.0
        speed = getattr(results, "speed", None) or {}
        preprocess_ms = float(speed.get("preprocess", 0.0))
        inference_ms = float(speed.get("inference", total_ms))
        postprocess_ms = float(speed.get("postprocess", 0.0))

        detections: List[Dict[str, Any]] = []
        object_counts: Dict[str, int] = {}
        conf_sum = 0.0

        boxes = results.boxes
        if boxes is not None and len(boxes) > 0:
            xyxy_list = boxes.xyxy.cpu().numpy()
            conf_list = boxes.conf.cpu().numpy()
            cls_list = boxes.cls.cpu().numpy()

            for idx, (coords, score, cls_raw) in enumerate(zip(xyxy_list, conf_list, cls_list)):
                cls_id = int(cls_raw)
                class_name = str(results.names.get(cls_id, f"class_{cls_id}"))
                x1, y1, x2, y2 = [float(v) for v in coords]
                bw = max(0.0, x2 - x1)
                bh = max(0.0, y2 - y1)
                confidence = float(score)
                conf_sum += confidence
                object_counts[class_name] = object_counts.get(class_name, 0) + 1

                detections.append(
                    {
                        "id": idx + 1,
                        "class_id": cls_id,
                        "class_name": class_name,
                        "confidence": round(confidence, 4),
                        "color": get_class_color_hex(cls_id, class_name),
                        "bbox": {
                            "x1": round(x1, 1),
                            "y1": round(y1, 1),
                            "x2": round(x2, 1),
                            "y2": round(y2, 1),
                            "width": round(bw, 1),
                            "height": round(bh, 1),
                            "nx1": round(max(0.0, min(1.0, x1 / w)) if w else 0.0, 5),
                            "ny1": round(max(0.0, min(1.0, y1 / h)) if h else 0.0, 5),
                            "nx2": round(max(0.0, min(1.0, x2 / w)) if w else 0.0, 5),
                            "ny2": round(max(0.0, min(1.0, y2 / h)) if h else 0.0, 5),
                        },
                    }
                )

        # Sort highest confidence first
        detections.sort(key=lambda d: d["confidence"], reverse=True)
        total_objects = len(detections)
        avg_conf = (conf_sum / total_objects) if total_objects > 0 else 0.0

        return {
            "width": w,
            "height": h,
            "total_objects": total_objects,
            "object_counts": object_counts,
            "average_confidence": round(avg_conf, 4),
            "latency_ms": round(total_ms, 2),
            "preprocess_ms": round(preprocess_ms, 2),
            "inference_ms": round(inference_ms, 2),
            "postprocess_ms": round(postprocess_ms, 2),
            "allowed_classes": normalized_allowed,
            "detections": detections,
            "device": self.device,
            "model_name": self.model_name,
        }


class ThreadedCameraManager:
    """
    Multi-threaded OpenCV camera & RTSP capture manager with bounded-queue
    frame dropping, pause/resume, dynamic config, MJPEG streaming, snapshot & recording support.
    """

    def __init__(self, engine: VisionEngine) -> None:
        self.engine = engine
        self._state_lock = threading.Lock()
        self._frame_lock = threading.Lock()

        self._capture_thread: Optional[threading.Thread] = None
        self._infer_thread: Optional[threading.Thread] = None
        self._stop_event = threading.Event()
        self._frame_queue: queue.Queue = queue.Queue(maxsize=settings.MAX_QUEUE_SIZE)

        self.active: bool = False
        self.paused: bool = False
        self.source: str = "webcam"
        self.cam_index: int = settings.CAM_INDEX
        self.rtsp_url: str = ""
        self.frame_width: int = settings.FRAME_WIDTH
        self.frame_height: int = settings.FRAME_HEIGHT
        self.confidence: float = settings.DEFAULT_CONFIDENCE
        self.iou: float = settings.DEFAULT_IOU
        self.imgsz: int = settings.DEFAULT_IMGSZ
        self.allowed_classes: List[str] = []

        self.error: Optional[str] = None
        self.input_fps: float = 0.0
        self.output_fps: float = 0.0
        self.latency_ms: float = 0.0
        self.frames_processed: int = 0
        self.started_at: Optional[float] = None
        self.session_id: Optional[str] = None

        self._latest_jpeg: Optional[bytes] = None
        self._latest_annotated: Optional[np.ndarray] = None
        self._latest_raw: Optional[np.ndarray] = None
        self._latest_detections: List[Dict[str, Any]] = []
        self._latest_counts: Dict[str, int] = {}
        self._latest_avg_conf: float = 0.0
        self._cumulative_counts: Dict[str, int] = {}
        self._cumulative_total: int = 0
        self._cumulative_conf_sum: float = 0.0
        self._cumulative_latency_sum: float = 0.0
        self._last_db_flush: float = 0.0

        # Recording state
        self._recording: bool = False
        self._recording_id: Optional[str] = None
        self._recording_writer: Optional[cv2.VideoWriter] = None
        self._recording_path: Optional[Path] = None
        self._recording_started_at: Optional[float] = None

    def start(
        self,
        *,
        source: str = "webcam",
        cam_index: int = 0,
        rtsp_url: Optional[str] = None,
        confidence: float = 0.25,
        iou: float = 0.45,
        imgsz: int = 640,
        allowed_classes: Optional[List[str]] = None,
        frame_width: int = 640,
        frame_height: int = 480,
    ) -> Dict[str, Any]:
        with self._state_lock:
            if self.active:
                self._stop_unlocked()

            self.engine.ensure_loaded()

            self.source = source
            self.cam_index = cam_index
            self.rtsp_url = (rtsp_url or settings.RTSP_URL or "").strip()
            if source == "rtsp" and not self.rtsp_url:
                self.error = "RTSP stream URL is required. Configure RTSP_URL in .env or provide it in the UI."
                raise ValueError(self.error)

            self.confidence = confidence
            self.iou = iou
            self.imgsz = imgsz
            self.allowed_classes = allowed_classes or []
            self.frame_width = frame_width
            self.frame_height = frame_height
            self.error = None
            self.paused = False
            self.input_fps = 0.0
            self.output_fps = 0.0
            self.latency_ms = 0.0
            self.frames_processed = 0
            self._cumulative_counts = {}
            self._cumulative_total = 0
            self._cumulative_conf_sum = 0.0
            self._cumulative_latency_sum = 0.0
            self._latest_detections = []
            self._latest_counts = {}
            self._latest_avg_conf = 0.0
            self._stop_event.clear()
            self._frame_queue = queue.Queue(maxsize=settings.MAX_QUEUE_SIZE)

            # Try opening camera synchronously so errors are reported cleanly to the UI
            cap = self._open_capture()
            if cap is None or not cap.isOpened():
                if cap is not None:
                    cap.release()
                if source == "rtsp":
                    self.error = "Could not connect to RTSP stream. Verify the URL and network access."
                else:
                    self.error = (
                        f"Could not open webcam (index {cam_index}). "
                        "Make sure a camera is connected, not used by another app, or switch to Browser Webcam mode."
                    )
                raise RuntimeError(self.error)

            self.active = True
            self.started_at = time.time()
            self._last_db_flush = time.time()
            self.session_id = new_id("live")

            with SessionLocal() as db:
                db.add(DetectionSession(
                    id=self.session_id,
                    source_type="live",
                    status="completed",
                    filename="rtsp-stream" if source == "rtsp" else f"webcam-{cam_index}",
                    model_name=self.engine.model_name,
                    device=self.engine.device,
                    width=frame_width,
                    height=frame_height,
                    confidence_threshold=confidence,
                    iou_threshold=iou,
                    allowed_classes=self.allowed_classes,
                    total_objects=0,
                    object_counts={},
                    average_confidence=0.0,
                    latency_ms=0.0,
                    fps=0.0,
                ))
                db.commit()

            self._capture_thread = threading.Thread(
                target=self._capture_loop, args=(cap,), daemon=True, name="nexus-cam-capture"
            )
            self._infer_thread = threading.Thread(
                target=self._inference_loop, daemon=True, name="nexus-cam-infer"
            )
            self._capture_thread.start()
            self._infer_thread.start()

            return self.get_status()

    def _open_capture(self) -> Optional[cv2.VideoCapture]:
        if self.source == "rtsp":
            return cv2.VideoCapture(self.rtsp_url)
        if IS_MAC:
            return cv2.VideoCapture(self.cam_index, cv2.CAP_AVFOUNDATION)
        if platform.system() == "Windows":
            cap = cv2.VideoCapture(self.cam_index, cv2.CAP_DSHOW)
            if cap.isOpened():
                return cap
            cap.release()
        return cv2.VideoCapture(self.cam_index)

    def _capture_loop(self, cap: cv2.VideoCapture) -> None:
        last_time = time.time()
        consecutive_failures = 0
        try:
            while not self._stop_event.is_set():
                ret, frame = cap.read()
                if not ret or frame is None:
                    consecutive_failures += 1
                    if consecutive_failures >= 50:
                        self.error = "Camera stream lost or stopped delivering frames."
                        break
                    time.sleep(0.02)
                    continue
                consecutive_failures = 0

                now = time.time()
                dt = now - last_time
                if dt > 0:
                    inst_fps = 1.0 / dt
                    self.input_fps = (
                        0.9 * self.input_fps + 0.1 * inst_fps if self.input_fps > 0 else inst_fps
                    )
                last_time = now

                if self._frame_queue.qsize() >= settings.MAX_QUEUE_SIZE:
                    try:
                        self._frame_queue.get_nowait()
                    except queue.Empty:
                        pass
                try:
                    self._frame_queue.put_nowait(frame)
                except queue.Full:
                    pass
        finally:
            cap.release()
            logger.info("Camera capture thread released hardware.")

    def _inference_loop(self) -> None:
        last_infer_time = time.time()
        while not self._stop_event.is_set():
            if self.paused:
                time.sleep(0.05)
                continue
            try:
                frame = self._frame_queue.get(timeout=0.5)
            except queue.Empty:
                continue

            try:
                h, w = frame.shape[:2]
                target_w = self.frame_width
                if w > target_w:
                    scale = target_w / float(w)
                    frame_proc = cv2.resize(frame, (target_w, max(1, int(round(h * scale)))))
                else:
                    frame_proc = frame

                result = self.engine.detect_array(
                    frame_proc,
                    conf=self.confidence,
                    iou=self.iou,
                    imgsz=self.imgsz,
                    allowed_classes=self.allowed_classes,
                )

                now = time.time()
                dt = now - last_infer_time
                if dt > 0:
                    inst_fps = 1.0 / dt
                    self.output_fps = (
                        0.85 * self.output_fps + 0.15 * inst_fps
                        if self.output_fps > 0
                        else inst_fps
                    )
                last_infer_time = now

                annotated = draw_nexus_annotations(
                    frame_proc,
                    result["detections"],
                    show_overlay_hud=False,
                )

                ok, buf = cv2.imencode(".jpg", annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
                jpeg_bytes = buf.tobytes() if ok else None

                with self._frame_lock:
                    self._latest_raw = frame_proc
                    self._latest_annotated = annotated
                    if jpeg_bytes is not None:
                        self._latest_jpeg = jpeg_bytes
                    self._latest_detections = result["detections"]
                    self._latest_counts = result["object_counts"]
                    self._latest_avg_conf = result["average_confidence"]
                    self.latency_ms = result["latency_ms"]
                    self.frames_processed += 1

                    if self._recording and self._recording_writer is not None:
                        rec_frame = cv2.resize(
                            annotated,
                            (self._rec_width, self._rec_height),
                        )
                        self._recording_writer.write(rec_frame)

                # Accumulate real session stats
                self._cumulative_total += result["total_objects"]
                self._cumulative_latency_sum += result["latency_ms"]
                for k, v in result["object_counts"].items():
                    self._cumulative_counts[k] = self._cumulative_counts.get(k, 0) + v
                if result["total_objects"] > 0:
                    self._cumulative_conf_sum += result["average_confidence"] * result["total_objects"]

                # Periodically flush real telemetry to SQLite (every 5 seconds)
                if self.session_id and (now - self._last_db_flush >= 5.0):
                    self._last_db_flush = now
                    avg_c = (
                        self._cumulative_conf_sum / self._cumulative_total
                        if self._cumulative_total > 0
                        else 0.0
                    )
                    avg_l = (
                        self._cumulative_latency_sum / self.frames_processed
                        if self.frames_processed > 0
                        else 0.0
                    )
                    with SessionLocal() as db:
                        s = db.query(DetectionSession).filter(DetectionSession.id == self.session_id).first()
                        if s:
                            s.total_objects = self._cumulative_total
                            s.object_counts = self._cumulative_counts
                            s.average_confidence = round(avg_c, 4)
                            s.latency_ms = round(avg_l, 2)
                            s.fps = round(self.output_fps, 2)
                            s.frames_processed = self.frames_processed
                            s.duration_seconds = round(time.time() - (self.started_at or time.time()), 2)
                        for d in (result["detections"][:15] if result["detections"] else []):
                            db.add(DetectedObject(
                                session_id=self.session_id,
                                class_id=d["class_id"],
                                class_name=d["class_name"],
                                confidence=d["confidence"],
                                color=d["color"],
                                bbox=d["bbox"],
                                frame_index=self.frames_processed,
                            ))
                        db.commit()
            except Exception as exc:
                logger.exception("Error in live inference loop: %s", exc)
                self.error = str(exc)
                time.sleep(0.1)

    def stop(self) -> Dict[str, Any]:
        with self._state_lock:
            self._stop_unlocked()
            return self.get_status()

    def _stop_unlocked(self) -> None:
        if self._recording:
            self._stop_recording_unlocked()

        self._stop_event.set()
        if self._capture_thread and self._capture_thread.is_alive():
            self._capture_thread.join(timeout=3.0)
        if self._infer_thread and self._infer_thread.is_alive():
            self._infer_thread.join(timeout=3.0)

        if self.session_id and self.frames_processed > 0:
            avg_c = (
                self._cumulative_conf_sum / self._cumulative_total
                if self._cumulative_total > 0
                else 0.0
            )
            avg_l = (
                self._cumulative_latency_sum / self.frames_processed
                if self.frames_processed > 0
                else 0.0
            )
            with SessionLocal() as db:
                s = db.query(DetectionSession).filter(DetectionSession.id == self.session_id).first()
                if s:
                    s.total_objects = self._cumulative_total
                    s.object_counts = self._cumulative_counts
                    s.average_confidence = round(avg_c, 4)
                    s.latency_ms = round(avg_l, 2)
                    s.fps = round(self.output_fps, 2)
                    s.frames_processed = self.frames_processed
                    s.duration_seconds = round(time.time() - (self.started_at or time.time()), 2)
                    db.commit()
        elif self.session_id and self.frames_processed == 0:
            with SessionLocal() as db:
                s = db.query(DetectionSession).filter(DetectionSession.id == self.session_id).first()
                if s:
                    db.delete(s)
                    db.commit()

        self.active = False
        self.paused = False
        self.started_at = None
        self.input_fps = 0.0
        self.output_fps = 0.0
        self._capture_thread = None
        self._infer_thread = None

    def pause(self) -> Dict[str, Any]:
        self.paused = True
        return self.get_status()

    def resume(self) -> Dict[str, Any]:
        self.paused = False
        return self.get_status()

    def update_config(
        self,
        *,
        confidence: Optional[float] = None,
        iou: Optional[float] = None,
        imgsz: Optional[int] = None,
        allowed_classes: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        if confidence is not None:
            self.confidence = max(0.05, min(0.99, confidence))
        if iou is not None:
            self.iou = max(0.1, min(0.95, iou))
        if imgsz is not None:
            self.imgsz = max(160, min(1280, imgsz))
        if allowed_classes is not None:
            self.allowed_classes = allowed_classes
        return self.get_status()

    def capture_snapshot(self) -> Dict[str, Any]:
        with self._frame_lock:
            if self._latest_annotated is None or self._latest_raw is None:
                raise RuntimeError("No frame available to snapshot.")
            annotated = self._latest_annotated.copy()
            raw = self._latest_raw.copy()
            detections = list(self._latest_detections)
            counts = dict(self._latest_counts)
            avg_conf = self._latest_avg_conf
            lat = self.latency_ms

        sid = new_id("snp")
        ann_name = f"{sid}.jpg"
        ann_path = settings.OUTPUT_DIR / ann_name
        cv2.imwrite(str(ann_path), annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
        h, w = annotated.shape[:2]
        created = utcnow().isoformat()

        with SessionLocal() as db:
            frec = UploadedFile(
                original_filename=f"snapshot-{sid[-6:]}.jpg",
                stored_filename=ann_name,
                storage_path=str(ann_path),
                mime_type="image/jpeg",
                file_kind="output",
                size_bytes=ann_path.stat().st_size,
                sha256=sha256_file(ann_path),
            )
            db.add(frec)
            db.flush()
            db.add(DetectionSession(
                id=sid,
                source_type="snapshot",
                status="completed",
                filename=f"snapshot-{sid[-6:]}.jpg",
                model_name=self.engine.model_name,
                device=self.engine.device,
                width=w,
                height=h,
                confidence_threshold=self.confidence,
                iou_threshold=self.iou,
                allowed_classes=self.allowed_classes,
                total_objects=len(detections),
                object_counts=counts,
                average_confidence=avg_conf,
                latency_ms=lat,
                fps=self.output_fps,
                annotated_file_id=frec.id,
            ))
            db.flush()
            for d in detections:
                db.add(DetectedObject(
                    session_id=sid,
                    class_id=d["class_id"],
                    class_name=d["class_name"],
                    confidence=d["confidence"],
                    color=d["color"],
                    bbox=d["bbox"],
                ))
            db.commit()

        return {
            "session_id": sid,
            "filename": f"snapshot-{sid[-6:]}.jpg",
            "width": w,
            "height": h,
            "total_objects": len(detections),
            "object_counts": counts,
            "average_confidence": round(avg_conf, 4),
            "latency_ms": round(lat, 2),
            "detections": detections,
            "annotated_image": encode_image_base64(annotated, ".jpg", 90),
            "original_image": encode_image_base64(raw, ".jpg", 85),
            "created_at": created,
        }

    def start_recording(self) -> Dict[str, Any]:
        with self._frame_lock:
            if not self.active or self._latest_annotated is None:
                raise RuntimeError("Start the camera before recording.")
            if self._recording:
                return {"recording_id": self._recording_id, "recording": True}

            h, w = self._latest_annotated.shape[:2]
            self._rec_width = w
            self._rec_height = h
            rec_id = f"rec-{uuid.uuid4().hex[:10]}"
            out_path = settings.OUTPUT_DIR / f"{rec_id}.mp4"
            fourcc = cv2.VideoWriter_fourcc(*"mp4v")
            fps = max(5.0, min(30.0, self.output_fps or 15.0))
            writer = cv2.VideoWriter(str(out_path), fourcc, fps, (w, h))
            if not writer.isOpened():
                raise RuntimeError("Could not initialize video recorder.")
            self._recording = True
            self._recording_id = rec_id
            self._recording_path = out_path
            self._recording_writer = writer
            self._recording_started_at = time.time()
            return {"recording_id": rec_id, "recording": True}

    def _stop_recording_unlocked(self) -> Optional[Dict[str, Any]]:
        if not self._recording:
            return None
        rec_id = self._recording_id
        rec_path = self._recording_path
        duration = time.time() - (self._recording_started_at or time.time())
        if self._recording_writer is not None:
            self._recording_writer.release()
        self._recording = False
        self._recording_writer = None
        self._recording_started_at = None
        if rec_path and rec_path.exists():
            return {
                "recording_id": rec_id,
                "duration_seconds": round(duration, 2),
                "size_bytes": rec_path.stat().st_size,
            }
        return None

    def stop_recording(self) -> Dict[str, Any]:
        with self._frame_lock:
            res = self._stop_recording_unlocked()
            if not res:
                raise RuntimeError("No active recording.")
            return res

    def get_recording_path(self, recording_id: str) -> Optional[Path]:
        safe_id = Path(recording_id).name
        p = settings.OUTPUT_DIR / f"{safe_id}.mp4"
        return p if p.exists() else None

    def get_latest_jpeg(self) -> Optional[bytes]:
        with self._frame_lock:
            return self._latest_jpeg

    def stream_mjpeg(self) -> Generator[bytes, None, None]:
        while self.active:
            jpeg = self.get_latest_jpeg()
            if jpeg:
                yield (
                    b"--frame\r\n"
                    b"Content-Type: image/jpeg\r\n\r\n" + jpeg + b"\r\n"
                )
            time.sleep(0.035)

    def get_status(self) -> Dict[str, Any]:
        with self._frame_lock:
            return {
                "active": self.active,
                "paused": self.paused,
                "recording": self._recording,
                "recording_id": self._recording_id,
                "recording_seconds": (
                    round(time.time() - self._recording_started_at, 1)
                    if self._recording and self._recording_started_at
                    else 0.0
                ),
                "source": self.source,
                "cam_index": self.cam_index,
                "error": self.error,
                "input_fps": round(self.input_fps, 1),
                "output_fps": round(self.output_fps, 1),
                "latency_ms": round(self.latency_ms, 1),
                "total_objects": len(self._latest_detections),
                "object_counts": dict(self._latest_counts),
                "average_confidence": round(self._latest_avg_conf, 4),
                "frames_processed": self.frames_processed,
                "session_id": self.session_id,
                "detections": list(self._latest_detections),
                "confidence": self.confidence,
                "iou": self.iou,
                "allowed_classes": list(self.allowed_classes),
                "frame_width": self.frame_width,
                "frame_height": self.frame_height,
                "uptime_seconds": (
                    round(time.time() - self.started_at, 1)
                    if self.active and self.started_at
                    else 0.0
                ),
            }


engine = VisionEngine()
camera_manager = ThreadedCameraManager(engine)
