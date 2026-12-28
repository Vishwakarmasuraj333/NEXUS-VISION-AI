import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  Download,
  FileJson,
  Film,
  Loader2,
  Play,
  StopCircle,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, downloadJson, formatRelativeTime } from '../lib/api';
import type { VideoJob } from '../types';
import { useSystem } from '../context/SystemContext';
import { useToast } from '../context/ToastContext';
import { ClassFilterPicker } from '../components/ui/ClassFilterPicker';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';

const ALLOWED_EXT = ['.mp4', '.mov', '.avi', '.mkv', '.webm'];

export const VideoDetectionPage: React.FC = () => {
  const { modelMeta, settings, refreshHealth } = useSystem();
  const toast = useToast();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [confidence, setConfidence] = useState(0.25);
  const [iou, setIou] = useState(0.45);
  const [frameSkip, setFrameSkip] = useState(2);
  const [allowedClasses, setAllowedClasses] = useState<string[]>([]);

  const [uploading, setUploading] = useState(false);
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [activeJob, setActiveJob] = useState<VideoJob | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VideoJob | null>(null);

  useEffect(() => {
    if (settings) {
      setConfidence(settings.default_confidence);
      setIou(settings.default_iou);
      setAllowedClasses(settings.default_allowed_classes || []);
    }
  }, [settings]);

  const loadJobs = useCallback(async () => {
    try {
      const data = await api.listJobs();
      setJobs(data.items);
      setActiveJob((curr) => {
        if (!curr) return data.items[0] ?? null;
        return data.items.find((j) => j.job_id === curr.job_id) ?? data.items[0] ?? null;
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  // Poll while any job is queued or processing
  useEffect(() => {
    const hasActive = jobs.some((j) => j.status === 'queued' || j.status === 'processing');
    if (!hasActive) return;
    const id = window.setInterval(async () => {
      try {
        const data = await api.listJobs();
        setJobs(data.items);
        if (activeJob) {
          const updated = data.items.find((j) => j.job_id === activeJob.job_id);
          if (updated) {
            if (
              activeJob.status !== 'completed' &&
              updated.status === 'completed'
            ) {
              toast.success('Video Processing Complete', `${updated.filename} is ready to watch & download.`);
              refreshHealth();
            } else if (
              activeJob.status !== 'failed' &&
              updated.status === 'failed'
            ) {
              toast.error('Video Processing Failed', updated.error || 'Unknown error');
            }
            setActiveJob(updated);
          }
        }
      } catch {
        // ignore transient errors
      }
    }, 800);
    return () => window.clearInterval(id);
  }, [activeJob, jobs, refreshHealth, toast]);

  const handleSelectFile = (incoming: File | null) => {
    if (!incoming) return;
    const lower = incoming.name.toLowerCase();
    if (!ALLOWED_EXT.some((ext) => lower.endsWith(ext))) {
      toast.error('Unsupported video format', `Allowed: ${ALLOWED_EXT.join(', ')}`);
      return;
    }
    const maxMb = modelMeta?.upload_limits.video_mb ?? 150;
    if (incoming.size > maxMb * 1024 * 1024) {
      toast.error('File too large', `Maximum allowed video size is ${maxMb} MB.`);
      return;
    }
    setFile(incoming);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(incoming);
    });
  };

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleStartProcessing = async () => {
    if (!file) return;
    setUploading(true);
    try {
      const queued = await api.uploadVideo(file, {
        confidence,
        iou,
        imgsz: settings?.default_imgsz ?? 640,
        frameSkip,
        allowedClasses,
      });
      const job = await api.getJob(queued.job_id);
      setActiveJob(job);
      setJobs((prev) => [job, ...prev]);
      setFile(null);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      toast.info('Video Job Queued', 'Running frame-by-frame YOLOv8 detection in background.');
    } catch (err) {
      toast.error('Upload failed', err instanceof Error ? err.message : undefined);
    } finally {
      setUploading(false);
    }
  };

  const handleCancel = async (jobId: string) => {
    try {
      await api.cancelJob(jobId);
      toast.warning('Cancellation requested', 'Stopping video processing job...');
      loadJobs();
    } catch (err) {
      toast.error('Cancel failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteJob(deleteTarget.job_id);
      toast.success('Job deleted', `Removed ${deleteTarget.filename}.`);
      setDeleteTarget(null);
      setJobs((prev) => prev.filter((j) => j.job_id !== deleteTarget.job_id));
      if (activeJob?.job_id === deleteTarget.job_id) {
        setActiveJob(null);
      }
    } catch (err) {
      toast.error('Delete failed', err instanceof Error ? err.message : undefined);
    }
  };

  const chartData = activeJob
    ? Object.entries(activeJob.object_counts)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10)
    : [];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="space-y-5"
    >
      <div>
        <h1
          className="text-2xl font-bold tracking-tight sm:text-3xl"
          style={{ fontFamily: "'Space Grotesk', sans-serif" }}
        >
          Video Intelligence Studio
        </h1>
        <p className="mt-1 text-sm text-[var(--nx-text-secondary)]">
          Upload video footage for frame-by-frame YOLOv8 detection, timeline summaries, and browser-playable H.264 MP4 export.
        </p>
      </div>

      <div className="grid gap-5 xl:grid-cols-12">
        {/* Upload & Config */}
        <div className="space-y-4 xl:col-span-5">
          <div className="nx-card space-y-4 p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-secondary)]">
              Upload Video
            </h2>
            <input
              ref={fileInputRef}
              type="file"
              accept={ALLOWED_EXT.join(',')}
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
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  handleSelectFile(e.dataTransfer.files?.[0] ?? null);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-7 text-center transition ${
                  dragActive
                    ? 'border-[#00D9FF] bg-[#00D9FF]/8'
                    : 'border-[var(--nx-border)] bg-[var(--nx-bg-secondary)]/45 hover:border-[#00D9FF]/50'
                }`}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#806BFF]/18 text-[#C4B8FF]">
                  <Upload className="h-6 w-6" />
                </div>
                <p className="mt-3 text-sm font-medium text-[var(--nx-text)]">
                  Drop MP4, MOV, AVI, MKV, or WEBM
                </p>
                <p className="mt-1 text-xs text-[var(--nx-text-muted)]">
                  Up to {modelMeta?.upload_limits.video_mb ?? 150} MB
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                <video
                  src={previewUrl}
                  controls
                  className="max-h-48 w-full rounded-xl border border-[var(--nx-border)] bg-black object-contain"
                />
                <div className="flex items-center justify-between text-xs">
                  <span className="truncate font-medium text-[var(--nx-text)]">{file?.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setFile(null);
                      setPreviewUrl(null);
                    }}
                    className="text-[#FF5D73] hover:underline"
                  >
                    Remove
                  </button>
                </div>
              </div>
            )}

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
                <span className="text-[var(--nx-text-secondary)]">
                  Frame Sampling (every Nth frame)
                </span>
                <span className="font-mono font-semibold text-[#35E6A5]">
                  Every {frameSkip} {frameSkip === 1 ? 'frame' : 'frames'}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={6}
                step={1}
                value={frameSkip}
                onChange={(e) => setFrameSkip(parseInt(e.target.value, 10))}
                className="nx-slider"
              />
              <p className="mt-1 text-[10px] text-[var(--nx-text-muted)]">
                Higher sampling speeds up CPU video processing while preserving smooth overlays.
              </p>
            </div>

            <ClassFilterPicker
              availableClasses={modelMeta?.classes ?? []}
              selected={allowedClasses}
              onChange={setAllowedClasses}
              compact
            />

            <button
              type="button"
              disabled={!file || uploading}
              onClick={handleStartProcessing}
              className="nx-btn-primary w-full py-2.5 text-sm"
            >
              {uploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Uploading...
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" /> Start Processing
                </>
              )}
            </button>
          </div>

          {/* Job List */}
          <div className="nx-card p-5">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-secondary)]">
              Processing Jobs ({jobs.length})
            </h2>
            {jobs.length > 0 ? (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {jobs.map((job) => {
                  const selected = activeJob?.job_id === job.job_id;
                  return (
                    <div
                      key={job.job_id}
                      onClick={() => setActiveJob(job)}
                      className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition ${
                        selected
                          ? 'border-[#00D9FF]/55 bg-[#00D9FF]/10'
                          : 'border-[var(--nx-border)] bg-[var(--nx-bg-secondary)]/45 hover:border-[var(--nx-border-strong)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-[var(--nx-text)]">
                          {job.filename}
                        </p>
                        <div className="mt-1 flex items-center gap-2 text-[10px] text-[var(--nx-text-muted)]">
                          <span
                            className={`font-mono uppercase ${
                              job.status === 'completed'
                                ? 'text-[#35E6A5]'
                                : job.status === 'failed'
                                ? 'text-[#FF5D73]'
                                : job.status === 'processing'
                                ? 'text-[#00D9FF]'
                                : 'text-[#FFBE55]'
                            }`}
                          >
                            {job.status} {job.status === 'processing' ? `${job.progress}%` : ''}
                          </span>
                          <span>·</span>
                          <span>{formatRelativeTime(job.created_at)}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete ${job.filename}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(job);
                        }}
                        className="rounded-lg p-1.5 text-[var(--nx-text-muted)] hover:bg-[#FF5D73]/15 hover:text-[#FF5D73]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="py-6 text-center text-xs text-[var(--nx-text-muted)]">
                No video jobs yet. Upload a clip above to get started.
              </p>
            )}
          </div>
        </div>

        {/* Active Job Output & Summary */}
        <div className="space-y-4 xl:col-span-7">
          {!activeJob ? (
            <div className="nx-card flex h-full min-h-[420px] items-center justify-center p-6">
              <EmptyState
                icon={<Film className="h-5 w-5" />}
                title="Select or upload a video"
                description="Processed videos with YOLOv8 bounding boxes, detection timelines, and downloadable H.264 MP4 output appear here."
              />
            </div>
          ) : (
            <>
              <div className="nx-card space-y-4 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--nx-text)]">
                      {activeJob.filename}
                    </h2>
                    <p className="mt-0.5 font-mono text-[11px] text-[var(--nx-text-muted)]">
                      {activeJob.width}×{activeJob.height} · {activeJob.fps} FPS ·{' '}
                      {activeJob.duration_seconds}s · Encoder: {activeJob.encoder || 'pending'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {(activeJob.status === 'queued' || activeJob.status === 'processing') && (
                      <button
                        type="button"
                        onClick={() => handleCancel(activeJob.job_id)}
                        className="nx-btn-secondary px-3 py-1.5 text-xs text-[#FF5D73]"
                      >
                        <StopCircle className="h-3.5 w-3.5" /> Cancel
                      </button>
                    )}
                    {activeJob.status === 'completed' && activeJob.has_output && (
                      <>
                        <a
                          href={`/api/v1/jobs/${activeJob.job_id}/output?download=true`}
                          className="nx-btn-primary px-3.5 py-1.5 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" /> Download MP4
                        </a>
                        <button
                          type="button"
                          onClick={() => downloadJson(activeJob, `nexus_${activeJob.job_id}.json`)}
                          className="nx-btn-secondary px-3 py-1.5 text-xs"
                        >
                          <FileJson className="h-3.5 w-3.5" /> Summary
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Progress bar when active */}
                {(activeJob.status === 'queued' || activeJob.status === 'processing') && (
                  <div className="space-y-2 rounded-xl border border-[#00D9FF]/30 bg-[#00D9FF]/8 p-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-medium text-[#00D9FF]">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {activeJob.status === 'queued'
                          ? 'Queued for processing...'
                          : `Processing frames (${activeJob.processed_frames} / ${activeJob.total_frames || '?'})`}
                      </span>
                      <span className="font-mono font-bold text-[#00D9FF]">
                        {activeJob.progress.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#00D9FF] via-[#287BFF] to-[#806BFF] transition-all duration-300"
                        style={{ width: `${Math.min(100, activeJob.progress)}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap gap-4 font-mono text-[11px] text-[var(--nx-text-secondary)]">
                      <span>Speed: {activeJob.processing_fps.toFixed(1)} fps</span>
                      <span>
                        ETA: {activeJob.eta_seconds != null ? `${activeJob.eta_seconds.toFixed(0)}s` : 'calculating...'}
                      </span>
                      <span>Detections so far: {activeJob.total_detections}</span>
                    </div>
                  </div>
                )}

                {activeJob.status === 'failed' && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-[#FF5D73]/40 bg-[#FF5D73]/10 p-4 text-xs text-[#ffb0bb]">
                    <XCircle className="h-4 w-4 shrink-0 text-[#FF5D73]" />
                    <span>{activeJob.error || 'Video processing failed.'}</span>
                  </div>
                )}

                {/* Output Video Player */}
                {activeJob.status === 'completed' && activeJob.has_output && (
                  <div className="nx-glow-border overflow-hidden bg-black">
                    <video
                      key={activeJob.job_id}
                      src={`/api/v1/jobs/${activeJob.job_id}/output`}
                      controls
                      playsInline
                      className="max-h-[420px] w-full object-contain"
                    />
                  </div>
                )}

                {/* KPI Strip */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl bg-[var(--nx-bg-secondary)]/70 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">
                      Total Detections
                    </p>
                    <p className="mt-1 font-mono text-lg font-bold text-[#00D9FF]">
                      {activeJob.total_detections}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--nx-bg-secondary)]/70 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">
                      Unique Classes
                    </p>
                    <p className="mt-1 font-mono text-lg font-bold text-[#35E6A5]">
                      {activeJob.unique_classes}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--nx-bg-secondary)]/70 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">
                      Peak / Frame
                    </p>
                    <p className="mt-1 font-mono text-lg font-bold text-[#806BFF]">
                      {activeJob.peak_objects_per_frame}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--nx-bg-secondary)]/70 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">
                      Avg Latency
                    </p>
                    <p className="mt-1 font-mono text-lg font-bold text-[#FFBE55]">
                      {activeJob.average_latency_ms.toFixed(0)} ms
                    </p>
                  </div>
                </div>
              </div>

              {/* Class Breakdown Chart */}
              {chartData.length > 0 && (
                <div className="nx-card p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-secondary)]">
                      Detected Object Summary
                    </h3>
                    {activeJob.status === 'completed' && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#35E6A5]">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                      </span>
                    )}
                  </div>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(164,179,200,0.12)" />
                        <XAxis dataKey="name" stroke="#6f839e" fontSize={11} />
                        <YAxis stroke="#6f839e" fontSize={11} allowDecimals={false} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0B1728',
                            border: '1px solid rgba(0,217,255,0.3)',
                            borderRadius: '10px',
                            fontSize: '12px',
                            color: '#F5F8FF',
                          }}
                        />
                        <Bar dataKey="count" fill="#00D9FF" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Video Job"
        description={`Are you sure you want to delete "${deleteTarget?.filename}" and its generated output file?`}
        confirmLabel="Delete Job"
        danger
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />
    </motion.div>
  );
};
