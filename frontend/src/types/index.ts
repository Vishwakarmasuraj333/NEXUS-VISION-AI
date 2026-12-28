export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_verified: boolean;
  roles: string[];
  permissions: string[];
  last_login_at: string | null;
  created_at: string;
}

export interface BoundingBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  height: number;
  nx1: number;
  ny1: number;
  nx2: number;
  ny2: number;
}

export interface DetectionItem {
  id: number;
  class_id: number;
  class_name: string;
  confidence: number;
  bbox: BoundingBox;
  color: string;
  frame_index?: number;
}

export interface ImageDetectionResponse {
  session_id: string;
  filename: string;
  source_type: string;
  width: number;
  height: number;
  total_objects: number;
  object_counts: Record<string, number>;
  average_confidence: number;
  latency_ms: number;
  preprocess_ms: number;
  inference_ms: number;
  postprocess_ms: number;
  confidence_threshold: number;
  iou_threshold: number;
  allowed_classes: string[];
  device: string;
  model_name: string;
  detections: DetectionItem[];
  original_image?: string;
  annotated_image: string;
  created_at: string;
}

export interface VideoJob {
  job_id: string;
  user_id?: string | null;
  session_id?: string | null;
  filename: string;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  total_frames: number;
  processed_frames: number;
  frame_skip: number;
  fps: number;
  processing_fps: number;
  duration_seconds: number;
  eta_seconds: number | null;
  width: number;
  height: number;
  confidence_threshold: number;
  iou_threshold: number;
  allowed_classes: string[];
  total_detections: number;
  unique_classes: number;
  peak_objects_per_frame: number;
  average_confidence: number;
  average_latency_ms: number;
  object_counts: Record<string, number>;
  timeline_sample: Array<{ frame: number; time_sec: number; objects: number }>;
  error: string | null;
  has_output: boolean;
  has_original: boolean;
  encoder: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface HistorySession {
  id: string;
  user_id?: string | null;
  source_type: string;
  status: string;
  filename: string;
  width: number;
  height: number;
  total_objects: number;
  object_counts: Record<string, number>;
  average_confidence: number;
  latency_ms: number;
  fps: number;
  confidence_threshold: number;
  iou_threshold: number;
  allowed_classes: string[];
  device: string;
  model_name: string;
  has_image: boolean;
  has_original?: boolean;
  duration_seconds: number;
  frames_processed: number;
  error_message?: string | null;
  created_at: string;
  detections?: DetectionItem[];
}

export interface DashboardSummary {
  total_sessions: number;
  total_objects_detected: number;
  active_jobs: number;
  current_fps: number;
  average_confidence: number;
  average_latency_ms: number;
  system_health: string;
  recent_reports: Array<{
    id: string;
    title: string;
    report_type: string;
    format: string;
    status: string;
    record_count: number;
    created_at: string;
  }>;
  recent_sessions: Array<{
    id: string;
    source_type: string;
    filename: string;
    total_objects: number;
    average_confidence: number;
    latency_ms: number;
    status: string;
    created_at: string;
  }>;
}

export interface AnalyticsResponse {
  granularity: string;
  date_from: string | null;
  date_to: string | null;
  summary: {
    total_sessions: number;
    total_objects_detected: number;
    total_events: number;
    unique_classes: number;
    mean_confidence_pct: number;
    avg_latency_ms: number;
    min_latency_ms: number;
    max_latency_ms: number;
    avg_fps: number;
    successful_jobs: number;
    failed_jobs: number;
  };
  activity_series: Array<{
    period: string;
    sessions: number;
    objects: number;
    avg_latency_ms: number;
    avg_fps: number;
  }>;
  class_distribution: Array<{ class_name: string; count: number; mean_confidence: number }>;
  confidence_distribution: Array<{ range: string; count: number }>;
  source_breakdown: Array<{ source_type: string; sessions: number; objects: number }>;
  job_outcomes: Array<{ status: string; count: number }>;
  user_activity: Array<{ user: string; sessions: number; objects: number }>;
}

export interface ReportTypeMeta {
  id: string;
  name: string;
  description: string;
}

export interface GeneratedReportItem {
  id: string;
  report_type: string;
  title: string;
  format: 'pdf' | 'csv' | 'json';
  status: 'pending' | 'generating' | 'completed' | 'failed';
  date_from: string | null;
  date_to: string | null;
  record_count: number;
  summary: Record<string, number | string>;
  file_size_bytes: number;
  checksum_sha256: string | null;
  has_file: boolean;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface AuditLogItem {
  id: number;
  user_id: string | null;
  actor_email: string | null;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  status: string;
  ip_address: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface SystemHealthInfo {
  status: string;
  app_name: string;
  version: string;
  environment: string;
  database: { connected: boolean; dialect: string };
  redis: { configured: boolean; connected: boolean | null };
  model: {
    loaded: boolean;
    loading: boolean;
    error: string | null;
    name: string;
    device: string;
    cuda_available: boolean;
  };
  compute: {
    cpu_percent: number;
    cpu_cores: number;
    memory_percent: number;
    memory_used_gb: number;
    memory_total_gb: number;
    disk_percent: number;
    disk_free_gb: number;
  };
  runtime: {
    uptime_seconds: number;
    active_websockets: number;
    total_requests: number;
    api_errors: number;
    active_jobs: number;
    camera_active: boolean;
    ffmpeg_available: boolean;
    python_version: string;
    opencv_version: string;
    numpy_version: string;
    torch_version: string | null;
    ultralytics_version: string;
  };
}

export interface CameraStatus {
  active: boolean;
  paused: boolean;
  recording: boolean;
  recording_id: string | null;
  recording_seconds: number;
  source: string;
  cam_index: number;
  error: string | null;
  input_fps: number;
  output_fps: number;
  latency_ms: number;
  total_objects: number;
  object_counts: Record<string, number>;
  average_confidence: number;
  frames_processed: number;
  session_id: string | null;
  detections: DetectionItem[];
  confidence: number;
  iou: number;
  allowed_classes: string[];
  frame_width: number;
  frame_height: number;
  uptime_seconds: number;
}

export interface PublicHealth {
  status: string;
  app_name: string;
  version: string;
  model_loaded: boolean;
  model_name: string;
  device: string;
}

export interface ModelMeta {
  model_name: string;
  device: string;
  classes: string[];
  original_four_classes: string[];
  upload_limits: { image_mb: number; video_mb: number; video_duration_seconds: number };
}

export interface AppSettings {
  default_confidence: number;
  default_iou: number;
  default_imgsz: number;
  default_allowed_classes: string[];
  frame_width: number;
  frame_height: number;
  cam_index: number;
  max_history_records: number;
  temp_file_ttl_hours?: number;
  theme: 'dark' | 'light';
}
