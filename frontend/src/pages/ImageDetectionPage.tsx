import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  Columns2,
  Download,
  FileJson,
  ImageIcon,
  RotateCcw,
  Scan,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api, downloadDataUrl, downloadJson } from '../lib/api';
import type { ImageDetectionResponse } from '../types';
import { useSystem } from '../context/SystemContext';
import { useToast } from '../context/ToastContext';
import { ClassFilterPicker } from '../components/ui/ClassFilterPicker';

type ViewMode = 'compare' | 'side-by-side' | 'annotated';

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

export const ImageDetectionPage: React.FC = () => {
  const { modelMeta, settings, refreshHealth } = useSystem();
  const toast = useToast();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [confidence, setConfidence] = useState(0.25);
  const [iou, setIou] = useState(0.45);
  const [allowedClasses, setAllowedClasses] = useState<string[]>([]);

  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<ImageDetectionResponse | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('compare');
  const [comparePos, setComparePos] = useState(50);
  const [hoveredDetId, setHoveredDetId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setConfidence(settings.default_confidence);
      setIou(settings.default_iou);
      setAllowedClasses(settings.default_allowed_classes || []);
    }
  }, [settings]);

  const handleSelectFile = useCallback(
    (incoming: File | null) => {
      if (!incoming) return;
      if (!ALLOWED_TYPES.includes(incoming.type.toLowerCase())) {
        toast.error('Unsupported format', 'Please upload a JPG, JPEG, PNG, or WEBP image.');
        return;
      }
      const maxBytes = (modelMeta?.upload_limits.image_mb ?? 20) * 1024 * 1024;
      if (incoming.size > maxBytes) {
        toast.error('File too large', `Maximum allowed image size is ${modelMeta?.upload_limits.image_mb ?? 20} MB.`);
        return;
      }
      setFile(incoming);
      setResult(null);
      setError(null);
      setHoveredDetId(null);
      const url = URL.createObjectURL(incoming);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    },
    [modelMeta?.upload_limits.image_mb, toast],
  );

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) handleSelectFile(dropped);
  };

  const handleDetect = async () => {
    if (!file) return;
    setAnalyzing(true);
    setError(null);
    try {
      const res = await api.detectImage(file, {
        confidence,
        iou,
        imgsz: settings?.default_imgsz ?? 640,
        allowedClasses,
        saveHistory: true,
      });
      setResult(res);
      setComparePos(50);
      refreshHealth();
      toast.success(
        'Analysis Complete',
        `Detected ${res.total_objects} object(s) in ${res.latency_ms.toFixed(0)} ms.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Detection failed.';
      setError(msg);
      toast.error('Detection failed', msg);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleReset = () => {
    setFile(null);
    setResult(null);
    setError(null);
    setHoveredDetId(null);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const countEntries = Object.entries(result?.object_counts ?? {}).sort((a, b) => b[1] - a[1]);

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
            Image Detection Studio
          </h1>
          <p className="mt-1 text-sm text-[var(--nx-text-secondary)]">
            Upload any photo for high-precision YOLOv8n analysis, comparison slider, and annotated export.
          </p>
        </div>

        {(file || result) && (
          <button type="button" onClick={handleReset} className="nx-btn-secondary self-start px-3.5 py-2 text-xs sm:self-auto">
            <RotateCcw className="h-3.5 w-3.5" /> Reset & Upload Another
          </button>
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-12">
        {/* Left: Workspace Viewport */}
        <div className="space-y-4 xl:col-span-8">
          <input
            ref={fileInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
            className="hidden"
          />

          {!previewUrl ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
              className={`nx-card nx-grid-bg flex min-h-[420px] cursor-pointer flex-col items-center justify-center border-2 border-dashed p-8 text-center transition ${
                dragActive
                  ? 'border-[#00D9FF] bg-[#00D9FF]/8'
                  : 'border-[var(--nx-border)] hover:border-[#00D9FF]/50'
              }`}
            >
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#00D9FF]/12 text-[#00D9FF] ring-1 ring-[#00D9FF]/30">
                <Upload className="h-8 w-8" />
              </div>
              <h2 className="mt-5 text-lg font-semibold text-[var(--nx-text)]">
                Drop your image here or click to browse
              </h2>
              <p className="mt-2 max-w-sm text-xs text-[var(--nx-text-secondary)]">
                Supports JPG, JPEG, PNG, and WEBP up to {modelMeta?.upload_limits.image_mb ?? 20} MB.
                Processed securely by your local YOLOv8n backend.
              </p>
              <span className="nx-btn-primary mt-6 px-5 py-2.5 text-xs">
                <ImageIcon className="h-4 w-4" /> Select Image File
              </span>
            </div>
          ) : (
            <div className="space-y-3">
              {/* View mode toolbar when result available */}
              {result && (
                <div className="nx-card flex flex-wrap items-center justify-between gap-2 p-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'compare', label: 'Comparison Slider', icon: SlidersHorizontal },
                        { id: 'side-by-side', label: 'Side by Side', icon: Columns2 },
                        { id: 'annotated', label: 'Detected Only', icon: Scan },
                      ] as const
                    ).map((m) => {
                      const Icon = m.icon;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setViewMode(m.id)}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                            viewMode === m.id
                              ? 'bg-[#00D9FF]/16 text-[#00D9FF] ring-1 ring-[#00D9FF]/40'
                              : 'text-[var(--nx-text-secondary)] hover:bg-white/5'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" /> {m.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadDataUrl(
                          result.annotated_image,
                          `nexus_detected_${result.filename}`,
                        )
                      }
                      className="nx-btn-secondary px-3 py-1.5 text-xs text-[#35E6A5]"
                    >
                      <Download className="h-3.5 w-3.5" /> Image
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadJson(
                          {
                            session_id: result.session_id,
                            filename: result.filename,
                            model: result.model_name,
                            device: result.device,
                            latency_ms: result.latency_ms,
                            total_objects: result.total_objects,
                            object_counts: result.object_counts,
                            detections: result.detections,
                          },
                          `nexus_report_${result.session_id}.json`,
                        )
                      }
                      className="nx-btn-secondary px-3 py-1.5 text-xs"
                    >
                      <FileJson className="h-3.5 w-3.5" /> JSON
                    </button>
                  </div>
                </div>
              )}

              {/* Main Image Frame */}
              <div className="nx-glow-border relative overflow-hidden bg-[#050C16]">
                {result && viewMode === 'side-by-side' ? (
                  <div className="grid gap-1 sm:grid-cols-2">
                    <div className="relative">
                      <img
                        src={result.original_image || previewUrl}
                        alt="Original upload"
                        className="h-full max-h-[520px] w-full object-contain"
                      />
                      <span className="absolute left-3 top-3 rounded-md bg-[#07111F]/80 px-2 py-0.5 font-mono text-[10px] text-[#A4B3C8] ring-1 ring-white/10">
                        ORIGINAL
                      </span>
                    </div>
                    <div className="relative">
                      <img
                        src={result.annotated_image}
                        alt="YOLOv8 annotated detection"
                        className="h-full max-h-[520px] w-full object-contain"
                      />
                      <span className="absolute left-3 top-3 rounded-md bg-[#07111F]/80 px-2 py-0.5 font-mono text-[10px] text-[#00D9FF] ring-1 ring-[#00D9FF]/30">
                        DETECTED ({result.total_objects})
                      </span>
                    </div>
                  </div>
                ) : result && viewMode === 'compare' ? (
                  <div className="relative mx-auto select-none overflow-hidden">
                    <img
                      src={result.original_image || previewUrl}
                      alt="Original"
                      className="block max-h-[540px] w-full object-contain"
                    />
                    <div
                      className="absolute inset-0 overflow-hidden"
                      style={{ clipPath: `inset(0 ${100 - comparePos}% 0 0)` }}
                    >
                      <img
                        src={result.annotated_image}
                        alt="Detected overlay"
                        className="block h-full max-h-[540px] w-full object-contain"
                      />
                    </div>
                    {/* Divider line */}
                    <div
                      className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#00D9FF] shadow-[0_0_12px_#00D9FF]"
                      style={{ left: `${comparePos}%` }}
                    >
                      <div className="absolute top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#00D9FF] bg-[#07111F]/90 text-[#00D9FF] shadow-lg">
                        <SlidersHorizontal className="h-4 w-4" />
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={comparePos}
                      onChange={(e) => setComparePos(Number(e.target.value))}
                      aria-label="Comparison slider"
                      className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
                    />
                    <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-[#07111F]/80 px-2 py-0.5 font-mono text-[10px] text-[#00D9FF] ring-1 ring-[#00D9FF]/30">
                      DETECTED
                    </span>
                    <span className="pointer-events-none absolute right-3 top-3 rounded-md bg-[#07111F]/80 px-2 py-0.5 font-mono text-[10px] text-[#A4B3C8] ring-1 ring-white/10">
                      ORIGINAL
                    </span>
                  </div>
                ) : (
                  <div className="relative">
                    <img
                      src={result ? result.annotated_image : previewUrl}
                      alt={result ? 'Detected output' : 'Uploaded image preview'}
                      className="block max-h-[540px] w-full object-contain"
                    />
                    {/* Interactive hover highlight box */}
                    {result && hoveredDetId !== null && (() => {
                      const d = result.detections.find((item) => item.id === hoveredDetId);
                      if (!d) return null;
                      return (
                        <div
                          className="pointer-events-none absolute rounded border-2 shadow-[0_0_24px_rgba(0,217,255,0.65)]"
                          style={{
                            left: `${d.bbox.nx1 * 100}%`,
                            top: `${d.bbox.ny1 * 100}%`,
                            width: `${(d.bbox.nx2 - d.bbox.nx1) * 100}%`,
                            height: `${(d.bbox.ny2 - d.bbox.ny1) * 100}%`,
                            borderColor: d.color,
                            backgroundColor: `${d.color}22`,
                          }}
                        />
                      );
                    })()}
                  </div>
                )}

                {/* Processing scan overlay */}
                {analyzing && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#07111F]/65 backdrop-blur-[2px]">
                    <div className="nx-scan-line" />
                    <div className="rounded-2xl border border-[#00D9FF]/40 bg-[#07111F]/90 px-6 py-4 text-center shadow-2xl">
                      <Sparkles className="mx-auto h-6 w-6 animate-pulse text-[#00D9FF]" />
                      <p className="mt-2 font-mono text-xs font-semibold uppercase tracking-widest text-[#00D9FF]">
                        Running YOLOv8 Inference...
                      </p>
                      <p className="mt-1 text-[11px] text-[#A4B3C8]">
                        Localizing objects & scoring confidence
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {error && (
                <div className="rounded-xl border border-[#FF5D73]/40 bg-[#FF5D73]/10 p-3 text-xs text-[#ffb0bb]">
                  {error}
                </div>
              )}

              {/* Result summary strip */}
              {result && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="nx-card p-3.5">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">Objects Found</p>
                    <p className="mt-1 font-mono text-xl font-bold text-[#00D9FF]">{result.total_objects}</p>
                  </div>
                  <div className="nx-card p-3.5">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">Avg Confidence</p>
                    <p className="mt-1 font-mono text-xl font-bold text-[#35E6A5]">
                      {(result.average_confidence * 100).toFixed(1)}%
                    </p>
                  </div>
                  <div className="nx-card p-3.5">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">Total Latency</p>
                    <p className="mt-1 font-mono text-xl font-bold text-[#FFBE55]">
                      {result.latency_ms.toFixed(1)} ms
                    </p>
                  </div>
                  <div className="nx-card p-3.5">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">Resolution</p>
                    <p className="mt-1 font-mono text-base font-bold text-[var(--nx-text)]">
                      {result.width}×{result.height}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Controls & Object List */}
        <div className="space-y-4 xl:col-span-4">
          <div className="nx-card space-y-4 p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-secondary)]">
              Inference Parameters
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
              />
            </div>

            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-[var(--nx-text-secondary)]">IoU Threshold</span>
                <span className="font-mono font-semibold text-[#806BFF]">{iou.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.9}
                step={0.05}
                value={iou}
                onChange={(e) => setIou(parseFloat(e.target.value))}
                className="nx-slider"
              />
            </div>

            <ClassFilterPicker
              availableClasses={modelMeta?.classes ?? []}
              selected={allowedClasses}
              onChange={setAllowedClasses}
              compact
            />

            <button
              type="button"
              disabled={!file || analyzing}
              onClick={handleDetect}
              className="nx-btn-primary w-full py-2.5 text-sm"
            >
              <Scan className="h-4 w-4" />
              {analyzing ? 'Analyzing Image...' : result ? 'Re-Run Detection' : 'Detect Objects'}
            </button>
          </div>

          {/* Classification Breakdown */}
          <div className="nx-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-secondary)]">
                Object Classification List
              </h2>
              {result && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#35E6A5]/15 px-2 py-0.5 font-mono text-[10px] text-[#35E6A5]">
                  <CheckCircle2 className="h-3 w-3" /> {result.total_objects}
                </span>
              )}
            </div>

            {countEntries.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                {countEntries.map(([name, cnt]) => (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#00D9FF]/30 bg-[#00D9FF]/10 px-2.5 py-1 text-[11px] font-medium capitalize text-[#00D9FF]"
                  >
                    {name}
                    <span className="rounded bg-[#07111F]/70 px-1.5 font-mono text-[10px] text-[#F5F8FF]">
                      {cnt}
                    </span>
                  </span>
                ))}
              </div>
            )}

            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {result && result.detections.length > 0 ? (
                result.detections.map((d) => (
                  <div
                    key={d.id}
                    onMouseEnter={() => setHoveredDetId(d.id)}
                    onMouseLeave={() => setHoveredDetId(null)}
                    className={`rounded-xl border p-3 transition ${
                      hoveredDetId === d.id
                        ? 'border-[#00D9FF]/60 bg-[#00D9FF]/10'
                        : 'border-[var(--nx-border)] bg-[var(--nx-bg-secondary)]/55'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-semibold capitalize text-[var(--nx-text)]">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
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
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, d.confidence * 100)}%`,
                          backgroundColor: d.color,
                        }}
                      />
                    </div>
                    <p className="mt-1.5 font-mono text-[10px] text-[var(--nx-text-muted)]">
                      Box: [{Math.round(d.bbox.x1)}, {Math.round(d.bbox.y1)}] → [{Math.round(d.bbox.x2)},{' '}
                      {Math.round(d.bbox.y2)}] ({Math.round(d.bbox.width)}×{Math.round(d.bbox.height)}px)
                    </p>
                  </div>
                ))
              ) : (
                <p className="py-8 text-center text-xs text-[var(--nx-text-muted)]">
                  {result
                    ? 'No objects detected above the selected confidence threshold. Try lowering it.'
                    : 'Upload an image and click Detect Objects to inspect classifications.'}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
