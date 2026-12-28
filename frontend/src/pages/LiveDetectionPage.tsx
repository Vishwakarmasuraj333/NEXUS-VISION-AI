import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Camera,
  CameraOff,
  CircleDot,
  Download,
  Gauge,
  Pause,
  Play,
  Radio,
  Scan,
  ShieldAlert,
  Square,
  Timer,
  Video,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { api, downloadDataUrl, getWebSocketUrl } from '../lib/api';
import type { CameraStatus, DetectionItem } from '../types';
import { useSystem } from '../context/SystemContext';
import { useToast } from '../context/ToastContext';
import { ClassFilterPicker } from '../components/ui/ClassFilterPicker';

type CaptureMode = 'browser' | 'opencv' | 'rtsp';

export const LiveDetectionPage: React.FC = () => {
  const { modelMeta, settings, connected, refreshHealth } = useSystem();
  const toast = useToast();

  const [mode, setMode] = useState<CaptureMode>('browser');
  const [confidence, setConfidence] = useState(0.25);
  const [iou, setIou] = useState(0.45);
  const [allowedClasses, setAllowedClasses] = useState<string[]>([]);
  const [camIndex, setCamIndex] = useState(0);
  const [rtspUrl, setRtspUrl] = useState('');
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const reconnectAttemptsRef = useRef(0);

  // Shared live state
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detections, setDetections] = useState<DetectionItem[]>([]);
  const [objectCounts, setObjectCounts] = useState<Record<string, number>>({});
  const [fps, setFps] = useState(0);
  const [latencyMs, setLatencyMs] = useState(0);
  const [avgConfidence, setAvgConfidence] = useState(0);
  const [wsConnected, setWsConnected] = useState(false);

  // Snapshot & recording
  const [lastSnapshot, setLastSnapshot] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [recordingFilename, setRecordingFilename] = useState('nexus-recording.webm');
  const [recordingSec, setRecordingSec] = useState(0);

  // Browser webcam refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const runningRef = useRef(false);
  const pausedRef = useRef(false);
  const inflightRef = useRef(false);
  const sendFrameRef = useRef<() => void>(() => {});
  const lastFrameTimeRef = useRef(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const opencvPollRef = useRef<number | null>(null);
  const [streamTick, setStreamTick] = useState(0);

  // Initialize defaults from persisted settings
  useEffect(() => {
    if (settings) {
      setConfidence(settings.default_confidence);
      setIou(settings.default_iou);
      setAllowedClasses(settings.default_allowed_classes || []);
      setCamIndex(settings.cam_index ?? 0);
    }
  }, [settings]);

  useEffect(() => {
    runningRef.current = running;
  }, [running]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // Enumerate available browser camera devices when supported
  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((list) => {
        const cams = list.filter((d) => d.kind === 'videoinput');
        setVideoDevices(cams);
        if (cams.length > 0 && !selectedDeviceId) {
          setSelectedDeviceId(cams[0].deviceId);
        }
      })
      .catch(() => {});
  }, [selectedDeviceId]);

  // Draw bounding boxes onto browser overlay canvas
  const drawOverlay = useCallback((dets: DetectionItem[]) => {
    const canvas = overlayCanvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    const rect = video.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    // Account for object-contain sizing
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const scale = Math.min(rect.width / vw, rect.height / vh);
    const drawW = vw * scale;
    const drawH = vh * scale;
    const offsetX = (rect.width - drawW) / 2;
    const offsetY = (rect.height - drawH) / 2;

    for (const det of dets) {
      const x1 = offsetX + det.bbox.nx1 * drawW;
      const y1 = offsetY + det.bbox.ny1 * drawH;
      const x2 = offsetX + det.bbox.nx2 * drawW;
      const y2 = offsetY + det.bbox.ny2 * drawH;
      const bw = x2 - x1;
      const bh = y2 - y1;
      if (bw < 2 || bh < 2) continue;

      const color = det.color || '#00D9FF';
      ctx.fillStyle = `${color}18`;
      ctx.fillRect(x1, y1, bw, bh);

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x1, y1, bw, bh);

      // Corner brackets
      const clen = Math.min(16, bw / 3, bh / 3);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x1, y1 + clen); ctx.lineTo(x1, y1); ctx.lineTo(x1 + clen, y1);
      ctx.moveTo(x2 - clen, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + clen);
      ctx.moveTo(x1, y2 - clen); ctx.lineTo(x1, y2); ctx.lineTo(x1 + clen, y2);
      ctx.moveTo(x2 - clen, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - clen);
      ctx.stroke();

      // Label pill
      const label = `${det.class_name.toUpperCase()} ${(det.confidence * 100).toFixed(0)}%`;
      ctx.font = '600 11px "JetBrains Mono", monospace';
      const tw = ctx.measureText(label).width;
      const pillW = tw + 14;
      const pillH = 20;
      const py = y1 - pillH - 2 >= 0 ? y1 - pillH - 2 : y1 + 2;

      ctx.fillStyle = 'rgba(7, 17, 31, 0.9)';
      ctx.fillRect(x1, py, pillW, pillH);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.strokeRect(x1, py, pillW, pillH);
      ctx.fillStyle = color;
      ctx.fillRect(x1, py, 3, pillH);
      ctx.fillStyle = '#F5F8FF';
      ctx.fillText(label, x1 + 8, py + 14);
    }
  }, []);

  // Push live config changes to active backend/WS stream
  useEffect(() => {
    if (!running) return;
    if (mode === 'browser' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'config',
          confidence,
          iou,
          imgsz: 480,
          allowed_classes: allowedClasses,
        }),
      );
    } else if (mode === 'opencv' || mode === 'rtsp') {
      api.updateCameraConfig({ confidence, iou, allowed_classes: allowedClasses }).catch(() => {});
    }
  }, [confidence, iou, allowedClasses, mode, running]);

  const stopBrowserCapture = useCallback(() => {
    runningRef.current = false;
    inflightRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (recTimerRef.current) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    setRecording(false);
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setWsConnected(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    const oc = overlayCanvasRef.current;
    if (oc) {
      const ctx = oc.getContext('2d');
      ctx?.clearRect(0, 0, oc.width, oc.height);
    }
  }, []);

  const stopOpenCVCapture = useCallback(async () => {
    if (opencvPollRef.current) {
      window.clearInterval(opencvPollRef.current);
      opencvPollRef.current = null;
    }
    try {
      await api.stopCamera();
    } catch {
      // ignore
    }
    setRecording(false);
  }, []);

  const stopAll = useCallback(async () => {
    stopBrowserCapture();
    if (mode !== 'browser') {
      await stopOpenCVCapture();
    }
    setRunning(false);
    setPaused(false);
    setFps(0);
    setLatencyMs(0);
    setDetections([]);
    setObjectCounts({});
    setAvgConfidence(0);
    refreshHealth();
  }, [mode, refreshHealth, stopBrowserCapture, stopOpenCVCapture]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopBrowserCapture();
      if (opencvPollRef.current) window.clearInterval(opencvPollRef.current);
    };
  }, [stopBrowserCapture]);

  const sendNextBrowserFrame = useCallback(() => {
    if (!runningRef.current || pausedRef.current || inflightRef.current) return;
    const ws = wsRef.current;
    const video = videoRef.current;
    const canvas = captureCanvasRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !video || !canvas || video.readyState < 2) {
      window.setTimeout(() => sendFrameRef.current(), 80);
      return;
    }

    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const targetW = Math.min(640, vw);
    const targetH = Math.round((vh * targetW) / vw);
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, targetW, targetH);

    inflightRef.current = true;
    canvas.toBlob(
      (blob) => {
        if (!blob || !runningRef.current || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          inflightRef.current = false;
          return;
        }
        blob.arrayBuffer().then((buf) => {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(buf);
          } else {
            inflightRef.current = false;
          }
        });
      },
      'image/jpeg',
      0.72,
    );
  }, []);

  useEffect(() => {
    sendFrameRef.current = sendNextBrowserFrame;
  }, [sendNextBrowserFrame]);

  const startBrowserMode = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Your browser does not support webcam capture (getUserMedia). Try Chrome/Edge or switch to OpenCV Webcam mode.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        ...(selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : { facingMode: 'user' }),
      },
      audio: false,
    });
    streamRef.current = stream;

    const video = videoRef.current;
    if (!video) throw new Error('Video preview element not mounted.');
    video.srcObject = stream;
    await video.play();

    // Connect WebSocket for real backend YOLOv8 inference
    const ws = new WebSocket(getWebSocketUrl('/api/v1/ws/detection'));
    wsRef.current = ws;

    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        reject(new Error('WebSocket connection timed out. Ensure the backend is running.'));
      }, 6000);
      ws.onopen = () => {
        window.clearTimeout(timeout);
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'config',
            confidence,
            iou,
            imgsz: 480,
            allowed_classes: allowedClasses,
          }),
        );
        resolve();
      };
      ws.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Could not connect to live detection WebSocket endpoint.'));
      };
    });

    lastFrameTimeRef.current = performance.now();
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'detections') {
          const now = performance.now();
          const dt = (now - lastFrameTimeRef.current) / 1000;
          if (dt > 0) {
            const instFps = 1 / dt;
            setFps((prev) => (prev > 0 ? prev * 0.75 + instFps * 0.25 : instFps));
          }
          lastFrameTimeRef.current = now;
          const dets: DetectionItem[] = data.detections || [];
          setDetections(dets);
          setObjectCounts(data.object_counts || {});
          setLatencyMs(data.latency_ms || 0);
          setAvgConfidence((data.average_confidence || 0) * 100);
          drawOverlay(dets);
          inflightRef.current = false;
          if (runningRef.current && !pausedRef.current) {
            window.setTimeout(sendNextBrowserFrame, 12);
          }
        }
      } catch {
        inflightRef.current = false;
      }
    };
    ws.onclose = (ev) => {
      setWsConnected(false);
      inflightRef.current = false;
      // Exponential backoff reconnect if session is still active and wasn't intentionally stopped
      if (runningRef.current && ev.code !== 1000 && ev.code !== 4401 && ev.code !== 4403 && reconnectAttemptsRef.current < 4) {
        reconnectAttemptsRef.current += 1;
        const delay = Math.min(4000, 600 * Math.pow(2, reconnectAttemptsRef.current - 1));
        window.setTimeout(() => {
          if (!runningRef.current) return;
          const retryWs = new WebSocket(getWebSocketUrl('/api/v1/ws/detection'));
          retryWs.onopen = () => {
            reconnectAttemptsRef.current = 0;
            setWsConnected(true);
            retryWs.send(JSON.stringify({ type: 'config', confidence, iou, imgsz: 480, allowed_classes: allowedClasses }));
            wsRef.current = retryWs;
            sendNextBrowserFrame();
          };
          retryWs.onmessage = ws.onmessage;
          retryWs.onclose = ws.onclose;
        }, delay);
      }
    };

    runningRef.current = true;
    pausedRef.current = false;
    setRunning(true);
    setPaused(false);
    sendNextBrowserFrame();
    toast.success('Live Detection Active', 'Streaming webcam frames to YOLOv8 engine.');
  };

  const startOpenCVMode = async () => {
    await api.startCamera({
      source: mode === 'rtsp' ? 'rtsp' : 'webcam',
      cam_index: camIndex,
      rtsp_url: mode === 'rtsp' ? rtspUrl.trim() : undefined,
      confidence,
      iou,
      allowed_classes: allowedClasses,
      frame_width: settings?.frame_width ?? 640,
      frame_height: settings?.frame_height ?? 480,
    });
    setRunning(true);
    setPaused(false);
    setStreamTick((t) => t + 1);

    opencvPollRef.current = window.setInterval(async () => {
      try {
        const st: CameraStatus = await api.getCameraStatus();
        setFps(st.output_fps);
        setLatencyMs(st.latency_ms);
        setDetections(st.detections || []);
        setObjectCounts(st.object_counts || {});
        setAvgConfidence((st.average_confidence || 0) * 100);
        setRecording(st.recording);
        setRecordingSec(st.recording_seconds);
        if (st.error) setError(st.error);
        if (!st.active) {
          setRunning(false);
          if (opencvPollRef.current) {
            window.clearInterval(opencvPollRef.current);
            opencvPollRef.current = null;
          }
        }
      } catch {
        setError('Lost connection to backend camera stream.');
      }
    }, 350);
    toast.success(
      mode === 'rtsp' ? 'RTSP Stream Connected' : 'OpenCV Webcam Started',
      'Multi-threaded YOLOv8 capture pipeline is running.',
    );
  };

  const handleStart = async () => {
    setError(null);
    setStarting(true);
    try {
      if (!connected) {
        throw new Error('Backend server is offline. Start uvicorn backend.main:app --port 8000 first.');
      }
      if (mode === 'browser') {
        await startBrowserMode();
      } else {
        await startOpenCVMode();
      }
      refreshHealth();
    } catch (err) {
      stopBrowserCapture();
      const rawMsg = err instanceof Error ? err.message : String(err);
      let friendly = rawMsg;
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        friendly = 'Camera permission denied. Allow camera access in your browser settings and try again.';
      } else if (err instanceof DOMException && err.name === 'NotFoundError') {
        friendly = 'No webcam device found on this computer. Connect a camera or try Image / Video Detection.';
      }
      setError(friendly);
      setRunning(false);
      toast.error('Unable to start camera', friendly);
    } finally {
      setStarting(false);
    }
  };

  const handleTogglePause = async () => {
    if (!running) return;
    if (mode === 'browser') {
      const next = !paused;
      setPaused(next);
      pausedRef.current = next;
      if (!next) {
        sendNextBrowserFrame();
      }
    } else {
      try {
        if (paused) {
          await api.resumeCamera();
          setPaused(false);
        } else {
          await api.pauseCamera();
          setPaused(true);
        }
      } catch (err) {
        toast.error('Camera control failed', err instanceof Error ? err.message : undefined);
      }
    }
  };

  const handleSnapshot = async () => {
    try {
      if (mode === 'browser') {
        const video = videoRef.current;
        const canvas = captureCanvasRef.current;
        if (!video || !canvas) return;
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 480;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(video, 0, 0);
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
        if (!blob) return;
        const snap = await api.saveSnapshot(blob, { confidence, iou, allowedClasses });
        setLastSnapshot(snap.annotated_image);
        toast.success('Snapshot Saved', `Detected ${snap.total_objects} object(s) & logged to database.`);
      } else {
        toast.info('Use Browser Mode', 'Server OpenCV snapshot works via Browser Webcam mode.');
      }
    } catch (err) {
      toast.error('Snapshot failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleToggleRecord = async () => {
    if (mode === 'browser') {
      if (recording) {
        mediaRecorderRef.current?.stop();
        if (recTimerRef.current) {
          window.clearInterval(recTimerRef.current);
          recTimerRef.current = null;
        }
        setRecording(false);
        toast.success('Recording Ready', 'Download your captured video below.');
      } else {
        const stream = streamRef.current;
        if (!stream) return;
        recordedChunksRef.current = [];
        const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) recordedChunksRef.current.push(e.data);
        };
        recorder.onstop = () => {
          const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
          setRecordingUrl(URL.createObjectURL(blob));
          setRecordingFilename(`nexus-live-${Date.now()}.webm`);
        };
        recorder.start(250);
        mediaRecorderRef.current = recorder;
        setRecording(true);
        setRecordingSec(0);
        recTimerRef.current = window.setInterval(() => setRecordingSec((s) => s + 1), 1000);
      }
    } else {
      toast.info('Recording', 'Use Browser Webcam mode for in-browser WebM recording & download.');
    }
  };

  const countEntries = Object.entries(objectCounts).sort((a, b) => b[1] - a[1]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1
            className="text-2xl font-bold tracking-tight sm:text-3xl"
            style={{ fontFamily: "'Space Grotesk', sans-serif" }}
          >
            Live Detection Studio
          </h1>
          <p className="mt-1 text-sm text-[var(--nx-text-secondary)]">
            Real-time YOLOv8n inference powered by WebSocket streaming and OpenCV capture threads.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-medium ${
              running
                ? paused
                  ? 'border-[#FFBE55]/40 bg-[#FFBE55]/12 text-[#FFBE55]'
                  : 'border-[#35E6A5]/40 bg-[#35E6A5]/12 text-[#35E6A5]'
                : 'border-[var(--nx-border)] bg-[var(--nx-card)] text-[var(--nx-text-secondary)]'
            }`}
          >
            {running ? (
              <Wifi className="h-3.5 w-3.5" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" />
            )}
            {running ? (paused ? 'PAUSED' : 'STREAMING LIVE') : 'IDLE'}
          </span>
          {recording && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FF5D73]/50 bg-[#FF5D73]/15 px-3 py-1 font-mono text-[11px] font-semibold text-[#FF5D73]">
              <CircleDot className="h-3.5 w-3.5 animate-pulse" />
              REC {recordingSec}s
            </span>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="nx-card flex flex-wrap items-center gap-2 p-2.5">
        {(
          [
            { id: 'browser', label: 'Browser Webcam (WebSocket)', icon: Camera },
            { id: 'opencv', label: 'OpenCV Camera (Server)', icon: Video },
            { id: 'rtsp', label: 'RTSP Network Stream', icon: Radio },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              disabled={running}
              onClick={() => {
                setMode(tab.id);
                setError(null);
              }}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${
                active
                  ? 'bg-[#00D9FF]/16 text-[#00D9FF] ring-1 ring-[#00D9FF]/40'
                  : 'text-[var(--nx-text-secondary)] hover:bg-white/5 hover:text-[var(--nx-text)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}

        {mode === 'browser' && !running && videoDevices.length > 0 && (
          <div className="flex w-full items-center gap-2 pt-2 sm:ml-auto sm:w-auto sm:pt-0">
            <label htmlFor="browser-cam-select" className="text-xs text-[var(--nx-text-secondary)]">
              Camera:
            </label>
            <select
              id="browser-cam-select"
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="max-w-[220px] rounded-lg border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-2.5 py-1 text-xs text-[var(--nx-text)]"
            >
              {videoDevices.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          </div>
        )}

        {mode === 'opencv' && !running && (
          <div className="ml-auto flex items-center gap-2 px-2">
            <label htmlFor="cam-index" className="text-xs text-[var(--nx-text-secondary)]">
              Index:
            </label>
            <input
              id="cam-index"
              type="number"
              min={0}
              max={10}
              value={camIndex}
              onChange={(e) => setCamIndex(Number(e.target.value) || 0)}
              className="w-16 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-2 py-1 text-xs font-mono text-[var(--nx-text)]"
            />
          </div>
        )}

        {mode === 'rtsp' && !running && (
          <div className="flex w-full items-center gap-2 pt-2 sm:ml-auto sm:w-auto sm:pt-0">
            <input
              type="text"
              value={rtspUrl}
              onChange={(e) => setRtspUrl(e.target.value)}
              placeholder="rtsp://user:pass@ip:554/stream (or configure RTSP_URL in .env)"
              className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-1.5 font-mono text-xs text-[var(--nx-text)] placeholder:text-[var(--nx-text-muted)] sm:w-72"
            />
          </div>
        )}
      </div>

      {/* Main Layout */}
      <div className="grid gap-5 xl:grid-cols-12">
        {/* Left: Video Viewport + Controls */}
        <div className="space-y-4 xl:col-span-8">
          <div className="nx-glow-border relative overflow-hidden bg-[#050C16]">
            <div className="relative aspect-[16/10] w-full overflow-hidden">
              {/* Browser mode video & overlay */}
              <video
                ref={videoRef}
                muted
                playsInline
                className={`h-full w-full object-contain ${
                  mode === 'browser' && running ? 'block' : 'hidden'
                }`}
              />
              <canvas
                ref={overlayCanvasRef}
                className={`pointer-events-none absolute inset-0 h-full w-full ${
                  mode === 'browser' && running ? 'block' : 'hidden'
                }`}
              />
              <canvas ref={captureCanvasRef} className="hidden" />

              {/* OpenCV MJPEG stream */}
              {(mode === 'opencv' || mode === 'rtsp') && running && (
                <img
                  key={streamTick}
                  src={`/api/v1/camera/stream?t=${streamTick}`}
                  alt="Live OpenCV YOLOv8 detection stream"
                  className="h-full w-full object-contain"
                />
              )}

              {/* Idle / Error placeholder */}
              {!running && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center nx-grid-bg">
                  {error ? (
                    <>
                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FF5D73]/15 text-[#FF5D73] ring-1 ring-[#FF5D73]/30">
                        <ShieldAlert className="h-7 w-7" />
                      </div>
                      <h3 className="mt-4 text-base font-semibold text-[#F5F8FF]">
                        Camera Connection Failed
                      </h3>
                      <p className="mt-2 max-w-md text-xs leading-relaxed text-[#A4B3C8]">
                        {error}
                      </p>
                      <button
                        type="button"
                        onClick={handleStart}
                        className="nx-btn-primary mt-5 px-5 py-2.5 text-xs"
                      >
                        Retry Connection
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#00D9FF]/12 text-[#00D9FF] ring-1 ring-[#00D9FF]/30">
                        <Scan className="h-8 w-8" />
                      </div>
                      <h3 className="mt-4 text-base font-semibold text-[#F5F8FF]">
                        Ready for Real-Time Detection
                      </h3>
                      <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#A4B3C8]">
                        Click <strong className="text-[#00D9FF]">Start Camera</strong> to stream live
                        frames directly into the YOLOv8n neural detector.
                      </p>
                      <button
                        type="button"
                        disabled={starting}
                        onClick={handleStart}
                        className="nx-btn-primary mt-6 px-6 py-2.5 text-sm"
                      >
                        <Play className="h-4 w-4" />
                        {starting ? 'Connecting...' : 'Start Camera'}
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Subtle scanning indicator bar */}
              {running && !paused && (
                <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-lg bg-[#07111F]/80 px-2.5 py-1 font-mono text-[10px] text-[#00D9FF] ring-1 ring-[#00D9FF]/30 backdrop-blur-sm">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#35E6A5]" />
                  {wsConnected || mode !== 'browser' ? 'AI SCANNING ACTIVE' : 'RECONNECTING...'}
                </div>
              )}
              {running && (
                <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-2">
                  <span className="rounded-lg bg-[#07111F]/80 px-2.5 py-1 font-mono text-[11px] text-[#35E6A5] ring-1 ring-white/10">
                    FPS: {fps.toFixed(1)}
                  </span>
                  <span className="rounded-lg bg-[#07111F]/80 px-2.5 py-1 font-mono text-[11px] text-[#FFBE55] ring-1 ring-white/10">
                    Latency: {latencyMs.toFixed(0)} ms
                  </span>
                  <span className="rounded-lg bg-[#07111F]/80 px-2.5 py-1 font-mono text-[11px] text-[#00D9FF] ring-1 ring-white/10">
                    Objects: {detections.length}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Primary Controls Bar */}
          <div className="nx-card flex flex-wrap items-center gap-2.5 p-3.5">
            {!running ? (
              <button
                type="button"
                disabled={starting}
                onClick={handleStart}
                className="nx-btn-primary px-4 py-2 text-xs"
              >
                <Play className="h-4 w-4" />
                {starting ? 'Starting...' : 'Start Camera'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={stopAll}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#FF5D73] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#ff4761]"
                >
                  <CameraOff className="h-4 w-4" /> Stop Camera
                </button>
                <button
                  type="button"
                  onClick={handleTogglePause}
                  className="nx-btn-secondary px-4 py-2 text-xs"
                >
                  {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                  {paused ? 'Resume' : 'Pause'}
                </button>
                <button
                  type="button"
                  onClick={handleSnapshot}
                  className="nx-btn-secondary px-4 py-2 text-xs"
                >
                  <Camera className="h-4 w-4" /> Capture Snapshot
                </button>
                <button
                  type="button"
                  onClick={handleToggleRecord}
                  className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium transition ${
                    recording
                      ? 'border-[#FF5D73]/60 bg-[#FF5D73]/18 text-[#FF5D73]'
                      : 'border-[var(--nx-border)] text-[var(--nx-text)] hover:border-[#00D9FF]/45'
                  }`}
                >
                  {recording ? <Square className="h-3.5 w-3.5" /> : <CircleDot className="h-3.5 w-3.5" />}
                  {recording ? 'Stop Recording' : 'Record Video'}
                </button>
              </>
            )}

            {recordingUrl && (
              <a
                href={recordingUrl}
                download={recordingFilename}
                className="nx-btn-secondary ml-auto px-3.5 py-2 text-xs text-[#35E6A5]"
              >
                <Download className="h-3.5 w-3.5" /> Download Output
              </a>
            )}
          </div>

          {/* Snapshot preview */}
          {lastSnapshot && (
            <div className="nx-card flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
              <img
                src={lastSnapshot}
                alt="Captured detection snapshot"
                className="h-24 w-36 rounded-xl border border-[var(--nx-border)] object-cover"
              />
              <div className="flex-1">
                <p className="text-sm font-semibold text-[var(--nx-text)]">Latest Snapshot Saved</p>
                <p className="mt-0.5 text-xs text-[var(--nx-text-secondary)]">
                  Persisted with full bounding-box detections in Detection History.
                </p>
              </div>
              <button
                type="button"
                onClick={() => downloadDataUrl(lastSnapshot, `nexus-snapshot-${Date.now()}.jpg`)}
                className="nx-btn-secondary px-3.5 py-2 text-xs"
              >
                <Download className="h-3.5 w-3.5" /> Download
              </button>
            </div>
          )}
        </div>

        {/* Right: Telemetry & Parameters Sidebar */}
        <div className="space-y-4 xl:col-span-4">
          {/* Live Telemetry KPIs */}
          <div className="nx-card grid grid-cols-2 gap-3 p-4">
            <div className="rounded-xl bg-[var(--nx-bg-secondary)]/70 p-3">
              <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">
                <Scan className="h-3 w-3 text-[#00D9FF]" /> Objects
              </p>
              <p className="mt-1 font-mono text-xl font-bold text-[#00D9FF]">{detections.length}</p>
            </div>
            <div className="rounded-xl bg-[var(--nx-bg-secondary)]/70 p-3">
              <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">
                <Gauge className="h-3 w-3 text-[#35E6A5]" /> FPS
              </p>
              <p className="mt-1 font-mono text-xl font-bold text-[#35E6A5]">{fps.toFixed(1)}</p>
            </div>
            <div className="rounded-xl bg-[var(--nx-bg-secondary)]/70 p-3">
              <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">
                <Timer className="h-3 w-3 text-[#FFBE55]" /> Latency
              </p>
              <p className="mt-1 font-mono text-xl font-bold text-[#FFBE55]">
                {latencyMs.toFixed(0)}
                <span className="ml-1 text-xs font-normal">ms</span>
              </p>
            </div>
            <div className="rounded-xl bg-[var(--nx-bg-secondary)]/70 p-3">
              <p className="text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">
                Avg Conf
              </p>
              <p className="mt-1 font-mono text-xl font-bold text-[#806BFF]">
                {avgConfidence.toFixed(0)}
                <span className="ml-0.5 text-xs font-normal">%</span>
              </p>
            </div>
          </div>

          {/* Thresholds & Class Filter */}
          <div className="nx-card space-y-4 p-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-secondary)]">
              Detection Controls
            </h2>

            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-[var(--nx-text-secondary)]">Confidence Threshold</span>
                <span className="font-mono font-semibold text-[#00D9FF]">
                  {Math.round(confidence * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.95}
                step={0.05}
                value={confidence}
                onChange={(e) => setConfidence(parseFloat(e.target.value))}
                className="nx-slider"
                aria-label="Confidence threshold"
              />
            </div>

            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-[var(--nx-text-secondary)]">IoU NMS Threshold</span>
                <span className="font-mono font-semibold text-[#806BFF]">
                  {iou.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.9}
                step={0.05}
                value={iou}
                onChange={(e) => setIou(parseFloat(e.target.value))}
                className="nx-slider"
                aria-label="IoU threshold"
              />
            </div>

            <ClassFilterPicker
              availableClasses={modelMeta?.classes ?? []}
              selected={allowedClasses}
              onChange={setAllowedClasses}
              compact
            />
          </div>

          {/* Live Objects Detected List */}
          <div className="nx-card p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-secondary)]">
                Live Detections
              </h2>
              <span className="font-mono text-[10px] text-[var(--nx-text-muted)]">
                {countEntries.length} class(es)
              </span>
            </div>

            {countEntries.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                {countEntries.map(([name, cnt]) => (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#00D9FF]/30 bg-[#00D9FF]/10 px-2.5 py-1 text-[11px] font-medium capitalize text-[#00D9FF]"
                  >
                    {name}
                    <span className="rounded bg-[#07111F]/60 px-1.5 font-mono text-[10px] text-[#F5F8FF]">
                      {cnt}
                    </span>
                  </span>
                ))}
              </div>
            )}

            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {detections.length > 0 ? (
                detections.map((d, i) => (
                  <div
                    key={`${d.class_id}-${i}`}
                    className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)]/55 px-3 py-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-medium capitalize text-[var(--nx-text)]">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: d.color }}
                        />
                        {d.class_name}
                      </span>
                      <span className="font-mono font-semibold" style={{ color: d.color }}>
                        {(d.confidence * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full transition-all duration-150"
                        style={{
                          width: `${Math.min(100, d.confidence * 100)}%`,
                          backgroundColor: d.color,
                        }}
                      />
                    </div>
                  </div>
                ))
              ) : (
                <p className="py-6 text-center text-xs text-[var(--nx-text-muted)]">
                  {running
                    ? 'No objects detected in current frame above threshold.'
                    : 'Start the camera to see real-time detections.'}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
