"""NEXUS VISION AI — Standalone CLI powered by backend.detector.

Provides direct command-line object detection for webcams, RTSP streams,
images, and videos using the platform's shared VisionEngine and renderer.
"""

from __future__ import annotations

import argparse
import json
import sys
import threading
import time
from pathlib import Path
from typing import List, Optional

# Import backend first so Windows msvc-runtime DLL directories are registered.
import backend  # noqa: F401
import cv2

from backend.core.config import settings
from backend.detector import draw_nexus_annotations, engine


class _LatestFrameReader:
    """Background OpenCV VideoCapture reader keeping only the freshest frame."""

    def __init__(self, source: int | str, use_avfoundation: bool = False) -> None:
        self._source = source
        self._use_avfoundation = use_avfoundation
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._latest = None
        self._ready = threading.Event()
        self._failed = False
        self._input_fps = 0.0
        self._cap: Optional[cv2.VideoCapture] = None
        self._thread = threading.Thread(target=self._run, daemon=True, name="nexus-cli-capture")

    def start(self, timeout: float = 5.0) -> bool:
        self._thread.start()
        self._ready.wait(timeout=timeout)
        return not self._failed

    def _run(self) -> None:
        if self._use_avfoundation and isinstance(self._source, int):
            self._cap = cv2.VideoCapture(self._source, cv2.CAP_AVFOUNDATION)
        else:
            self._cap = cv2.VideoCapture(self._source)

        if not self._cap or not self._cap.isOpened():
            self._failed = True
            self._ready.set()
            return

        self._ready.set()
        prev = time.perf_counter()
        while not self._stop.is_set():
            ok, frame = self._cap.read()
            if not ok or frame is None:
                time.sleep(0.01)
                continue
            now = time.perf_counter()
            dt = now - prev
            prev = now
            if dt > 0:
                inst = 1.0 / dt
                self._input_fps = inst if self._input_fps == 0.0 else (0.9 * self._input_fps + 0.1 * inst)
            with self._lock:
                self._latest = frame

        self._cap.release()

    def read(self):
        with self._lock:
            frame = self._latest
            self._latest = None
            return frame, self._input_fps

    def close(self) -> None:
        self._stop.set()
        if self._thread.is_alive():
            self._thread.join(timeout=3.0)


def _parse_classes(raw: Optional[str], core4: bool) -> Optional[List[str]]:
    if core4:
        return list(settings.ORIGINAL_FOUR_CLASSES)
    if not raw or raw.strip().lower() == "all":
        return None
    return [c.strip().lower() for c in raw.split(",") if c.strip()]


def _run_image(
    input_path: Path,
    output_path: Optional[Path],
    *,
    conf: float,
    iou: float,
    imgsz: int,
    classes: Optional[List[str]],
    save_json: Optional[Path],
) -> int:
    frame = cv2.imread(str(input_path))
    if frame is None:
        print(f"[Error] Could not read image: {input_path}", file=sys.stderr)
        return 1

    result = engine.detect_array(frame, conf=conf, iou=iou, imgsz=imgsz, allowed_classes=classes)
    if output_path:
        annotated = draw_nexus_annotations(frame, result["detections"])
        output_path.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(output_path), annotated)
        print(f"[Image] Saved annotated output to {output_path}")

    summary = {
        "source": str(input_path),
        "model": result["model_name"],
        "device": result["device"],
        "total_objects": result["total_objects"],
        "object_counts": result["object_counts"],
        "average_confidence": result["average_confidence"],
        "latency_ms": result["latency_ms"],
        "detections": result["detections"],
    }
    if save_json:
        save_json.parent.mkdir(parents=True, exist_ok=True)
        save_json.write_text(json.dumps(summary, indent=2), encoding="utf-8")
        print(f"[Image] Saved JSON results to {save_json}")
    else:
        print(json.dumps(summary, indent=2))
    return 0


def _run_video(
    input_path: Path,
    output_path: Optional[Path],
    *,
    conf: float,
    iou: float,
    imgsz: int,
    classes: Optional[List[str]],
    frame_skip: int,
) -> int:
    cap = cv2.VideoCapture(str(input_path))
    if not cap.isOpened():
        print(f"[Error] Could not open video: {input_path}", file=sys.stderr)
        return 1

    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)) or settings.FRAME_WIDTH
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)) or settings.FRAME_HEIGHT
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    writer = None
    if output_path:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        writer = cv2.VideoWriter(str(output_path), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))

    stride = max(1, frame_skip)
    idx = 0
    processed = 0
    total_counts: dict[str, int] = {}
    last_dets = []
    try:
        while True:
            ok, frame = cap.read()
            if not ok or frame is None:
                break
            if idx % stride == 0:
                res = engine.detect_array(frame, conf=conf, iou=iou, imgsz=imgsz, allowed_classes=classes)
                last_dets = res["detections"]
                processed += 1
                for k, v in res["object_counts"].items():
                    total_counts[k] = total_counts.get(k, 0) + v
            if writer is not None:
                writer.write(draw_nexus_annotations(frame, last_dets))
            idx += 1
    finally:
        cap.release()
        if writer is not None:
            writer.release()

    print(
        json.dumps(
            {
                "source": str(input_path),
                "frames_read": idx,
                "frames_inferred": processed,
                "object_counts": total_counts,
                "output": str(output_path) if output_path else None,
            },
            indent=2,
        )
    )
    return 0


def _run_stream(
    source_kind: str,
    cam_index: int,
    rtsp_url: str,
    *,
    conf: float,
    iou: float,
    imgsz: int,
    classes: Optional[List[str]],
    width: int,
    height: int,
    max_frames: int,
    no_display: bool,
) -> int:
    if source_kind == "rtsp":
        url = (rtsp_url or settings.RTSP_URL).strip()
        if not url:
            print("[Error] RTSP URL required via --rtsp-url or RTSP_URL environment variable.", file=sys.stderr)
            return 1
        reader = _LatestFrameReader(url)
    else:
        reader = _LatestFrameReader(cam_index, use_avfoundation=(sys.platform == "darwin"))

    if not reader.start():
        print(f"[Error] Could not open {source_kind} source.", file=sys.stderr)
        return 1

    engine.ensure_loaded()
    output_fps = 0.0
    prev = time.perf_counter()
    count = 0
    if not no_display:
        print("Running NEXUS VISION AI CLI. Press ESC or Q to exit.")

    try:
        while max_frames <= 0 or count < max_frames:
            frame, in_fps = reader.read()
            if frame is None:
                time.sleep(0.01)
                continue

            resized = cv2.resize(frame, (width, height))
            res = engine.detect_array(resized, conf=conf, iou=iou, imgsz=imgsz, allowed_classes=classes)
            now = time.perf_counter()
            dt = now - prev
            prev = now
            if dt > 0:
                inst = 1.0 / dt
                output_fps = inst if output_fps == 0.0 else (0.9 * output_fps + 0.1 * inst)
            count += 1

            if no_display:
                print(
                    f"[Frame {count}] objects={res['total_objects']} "
                    f"latency={res['latency_ms']:.1f}ms counts={res['object_counts']}"
                )
            else:
                hud = [
                    (f"In FPS:   {in_fps:.1f}", "#35E6A5"),
                    (f"Out FPS:  {output_fps:.1f}", "#00D9FF"),
                    (f"Latency:  {res['latency_ms']:.1f} ms", "#FFBE55"),
                    (f"Objects:  {res['total_objects']}", "#F5F8FF"),
                ]
                annotated = draw_nexus_annotations(resized, res["detections"], show_overlay_hud=True, hud_lines=hud)
                cv2.imshow("NEXUS VISION AI - CLI", annotated)
                key = cv2.waitKey(1) & 0xFF
                if key in (27, ord("q"), ord("Q")):
                    break
    finally:
        reader.close()
        if not no_display:
            cv2.destroyAllWindows()
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="nexus-vision-cli",
        description="NEXUS VISION AI standalone object detection CLI powered by backend.detector.",
    )
    parser.add_argument(
        "--source",
        choices=["webcam", "rtsp", "image", "video"],
        default="rtsp" if settings.USE_RTSP else "webcam",
        help="Input source mode (default: webcam, or rtsp if USE_RTSP=true).",
    )
    parser.add_argument("--input", type=Path, help="Input file path for image or video mode.")
    parser.add_argument("--output", type=Path, help="Optional annotated output path for image or video mode.")
    parser.add_argument("--save-json", type=Path, help="Optional JSON output path for image mode.")
    parser.add_argument("--cam-index", type=int, default=settings.CAM_INDEX, help="OpenCV webcam index.")
    parser.add_argument("--rtsp-url", type=str, default=settings.RTSP_URL, help="RTSP stream URL.")
    parser.add_argument("--conf", type=float, default=settings.DEFAULT_CONFIDENCE, help="Confidence threshold.")
    parser.add_argument("--iou", type=float, default=settings.DEFAULT_IOU, help="NMS IoU threshold.")
    parser.add_argument("--imgsz", type=int, default=settings.DEFAULT_IMGSZ, help="Inference image size.")
    parser.add_argument("--classes", type=str, default=settings.DEFAULT_ALLOWED_CLASSES, help="Comma-separated class filter or 'all'.")
    parser.add_argument("--core4", action="store_true", help="Restrict detections to Core 4 classes (person, dog, cat, car).")
    parser.add_argument("--width", type=int, default=settings.FRAME_WIDTH, help="Stream resize width.")
    parser.add_argument("--height", type=int, default=settings.FRAME_HEIGHT, help="Stream resize height.")
    parser.add_argument("--frame-skip", type=int, default=1, help="Run inference every Nth frame in video mode.")
    parser.add_argument("--max-frames", type=int, default=0, help="Stop stream mode after N frames (0 = unlimited).")
    parser.add_argument("--no-display", action="store_true", help="Disable OpenCV preview window in stream mode.")
    parser.add_argument("--download-model", action="store_true", help="Download/verify configured YOLO weights and exit.")
    return parser


def main(argv: Optional[List[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    if args.download_model:
        engine.load()
        print(f"Model ready: {engine.model_name} on {engine.device} ({len(engine.classes)} classes)")
        return 0

    classes = _parse_classes(args.classes, args.core4)
    if args.source == "image":
        if not args.input:
            print("[Error] --input is required when --source image is used.", file=sys.stderr)
            return 2
        return _run_image(
            args.input,
            args.output,
            conf=args.conf,
            iou=args.iou,
            imgsz=args.imgsz,
            classes=classes,
            save_json=args.save_json,
        )

    if args.source == "video":
        if not args.input:
            print("[Error] --input is required when --source video is used.", file=sys.stderr)
            return 2
        return _run_video(
            args.input,
            args.output,
            conf=args.conf,
            iou=args.iou,
            imgsz=args.imgsz,
            classes=classes,
            frame_skip=args.frame_skip,
        )

    return _run_stream(
        args.source,
        args.cam_index,
        args.rtsp_url,
        conf=args.conf,
        iou=args.iou,
        imgsz=args.imgsz,
        classes=classes,
        width=args.width,
        height=args.height,
        max_frames=args.max_frames,
        no_display=args.no_display,
    )


if __name__ == "__main__":
    raise SystemExit(main())
