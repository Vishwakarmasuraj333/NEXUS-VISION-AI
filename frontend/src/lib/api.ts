import type {
  AnalyticsResponse,
  AppSettings,
  AuditLogItem,
  AuthUser,
  CameraStatus,
  DashboardSummary,
  GeneratedReportItem,
  HistorySession,
  ImageDetectionResponse,
  ModelMeta,
  PublicHealth,
  ReportTypeMeta,
  SystemHealthInfo,
  VideoJob,
} from '../types';

async function rawRequest<T>(path: string, init?: RequestInit, allowRefresh = true): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
  });

  // Attempt silent cookie refresh on 401 except for auth endpoints themselves
  if (
    res.status === 401 &&
    allowRefresh &&
    !path.startsWith('/api/v1/auth/login') &&
    !path.startsWith('/api/v1/auth/register') &&
    !path.startsWith('/api/v1/auth/refresh')
  ) {
    const refreshRes = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    });
    if (refreshRes.ok) {
      return rawRequest<T>(path, init, false);
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      if (err && typeof err.detail === 'string') {
        message = err.detail;
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  // Public Health & Model Metadata
  getPublicHealth: () => rawRequest<PublicHealth>('/api/v1/dashboard/health', undefined, false),
  getModelClasses: () => rawRequest<ModelMeta>('/api/v1/dashboard/classes', undefined, false),

  // Auth
  me: () => rawRequest<{ user: AuthUser }>('/api/v1/auth/me'),
  login: (email: string, password: string) =>
    rawRequest<{ user: AuthUser }>('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }, false),
  register: (email: string, full_name: string, password: string) =>
    rawRequest<{ user: AuthUser; message: string }>('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, full_name, password }),
    }, false),
  logout: () => rawRequest<{ message: string }>('/api/v1/auth/logout', { method: 'POST' }, false),
  forgotPassword: (email: string) =>
    rawRequest<{ message: string; email_configured: boolean; dev_reset_token?: string }>(
      '/api/v1/auth/forgot-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      },
      false,
    ),
  resetPassword: (token: string, new_password: string) =>
    rawRequest<{ message: string }>(
      '/api/v1/auth/reset-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, new_password }),
      },
      false,
    ),
  getLoginHistory: () =>
    rawRequest<{ items: Array<{ id: number; action: string; status: string; ip_address: string; created_at: string }> }>(
      '/api/v1/auth/login-history',
    ),

  // Dashboard & Analytics
  getDashboardSummary: () => rawRequest<DashboardSummary>('/api/v1/dashboard/summary'),
  getDashboardActivity: () =>
    rawRequest<{
      items: Array<{
        id: string;
        label: string;
        date: string;
        source_type: string;
        objects: number;
        confidence: number;
        latency_ms: number;
        fps: number;
      }>;
    }>('/api/v1/dashboard/activity'),
  getAnalytics: (params?: { granularity?: string; date_from?: string; date_to?: string }) => {
    const sp = new URLSearchParams();
    if (params?.granularity) sp.set('granularity', params.granularity);
    if (params?.date_from) sp.set('date_from', params.date_from);
    if (params?.date_to) sp.set('date_to', params.date_to);
    const q = sp.toString();
    return rawRequest<AnalyticsResponse>(`/api/v1/analytics${q ? `?${q}` : ''}`);
  },
  getPreferences: () => rawRequest<AppSettings>('/api/v1/settings/preferences'),

  // Image Detection
  detectImage: (
    file: File,
    options: { confidence: number; iou: number; imgsz?: number; allowedClasses?: string[]; saveHistory?: boolean },
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('confidence', String(options.confidence));
    fd.append('iou', String(options.iou));
    fd.append('imgsz', String(options.imgsz ?? 640));
    fd.append('save_history', String(options.saveHistory ?? true));
    if (options.allowedClasses?.length) {
      fd.append('allowed_classes', JSON.stringify(options.allowedClasses));
    }
    return rawRequest<ImageDetectionResponse>('/api/v1/detection/image', { method: 'POST', body: fd });
  },
  saveSnapshot: (
    blob: Blob,
    options: { confidence: number; iou: number; imgsz?: number; allowedClasses?: string[] },
  ) => {
    const fd = new FormData();
    fd.append('file', blob, 'snapshot.jpg');
    fd.append('confidence', String(options.confidence));
    fd.append('iou', String(options.iou));
    fd.append('imgsz', String(options.imgsz ?? 640));
    if (options.allowedClasses?.length) {
      fd.append('allowed_classes', JSON.stringify(options.allowedClasses));
    }
    return rawRequest<ImageDetectionResponse>('/api/v1/detection/frame/snapshot', { method: 'POST', body: fd });
  },

  // Video Jobs
  uploadVideo: (
    file: File,
    options: { confidence: number; iou: number; imgsz?: number; frameSkip: number; allowedClasses?: string[] },
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('confidence', String(options.confidence));
    fd.append('iou', String(options.iou));
    fd.append('imgsz', String(options.imgsz ?? 640));
    fd.append('frame_skip', String(options.frameSkip));
    if (options.allowedClasses?.length) {
      fd.append('allowed_classes', JSON.stringify(options.allowedClasses));
    }
    return rawRequest<{ job_id: string; status: string; filename: string }>('/api/v1/detection/video', {
      method: 'POST',
      body: fd,
    });
  },
  listJobs: () => rawRequest<{ items: VideoJob[] }>('/api/v1/jobs'),
  getJob: (jobId: string) => rawRequest<VideoJob>(`/api/v1/jobs/${encodeURIComponent(jobId)}`),
  cancelJob: (jobId: string) =>
    rawRequest<{ cancelled: boolean }>(`/api/v1/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' }),
  deleteJob: (jobId: string) =>
    rawRequest<{ deleted: boolean }>(`/api/v1/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' }),

  // Detection Sessions History
  listSessions: (params?: {
    search?: string;
    source_type?: string;
    object_class?: string;
    status?: string;
    min_confidence?: number;
    date_from?: string;
    date_to?: string;
    sort_by?: string;
    sort_dir?: string;
    page?: number;
    page_size?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '' && v !== 'all') sp.set(k, String(v));
      });
    }
    const q = sp.toString();
    return rawRequest<{
      total: number;
      page: number;
      page_size: number;
      total_pages: number;
      items: HistorySession[];
    }>(`/api/v1/detection/sessions${q ? `?${q}` : ''}`);
  },
  getSession: (id: string) => rawRequest<HistorySession>(`/api/v1/detection/sessions/${encodeURIComponent(id)}`),
  deleteSession: (id: string) =>
    rawRequest<{ deleted: boolean }>(`/api/v1/detection/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  clearSessions: () =>
    rawRequest<{ deleted_count: number }>('/api/v1/detection/sessions', { method: 'DELETE' }),

  // Camera (Server OpenCV)
  getCameraStatus: () => rawRequest<CameraStatus>('/api/v1/camera/status'),
  startCamera: (payload: {
    source: 'webcam' | 'rtsp';
    cam_index: number;
    rtsp_url?: string;
    confidence: number;
    iou: number;
    allowed_classes?: string[];
    frame_width?: number;
    frame_height?: number;
  }) =>
    rawRequest<CameraStatus>('/api/v1/camera/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  stopCamera: () => rawRequest<CameraStatus>('/api/v1/camera/stop', { method: 'POST' }),
  pauseCamera: () => rawRequest<CameraStatus>('/api/v1/camera/pause', { method: 'POST' }),
  resumeCamera: () => rawRequest<CameraStatus>('/api/v1/camera/resume', { method: 'POST' }),
  updateCameraConfig: (payload: { confidence?: number; iou?: number; allowed_classes?: string[] }) =>
    rawRequest<CameraStatus>('/api/v1/camera/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  // Reports
  getReportTypes: () => rawRequest<{ items: ReportTypeMeta[]; formats: string[] }>('/api/v1/reports/types'),
  generateReport: (payload: {
    report_type: string;
    format: 'pdf' | 'csv' | 'json';
    title?: string;
    date_from?: string;
    date_to?: string;
  }) =>
    rawRequest<GeneratedReportItem>('/api/v1/reports/generate?sync=true', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  listReports: (params?: { report_type?: string; format?: string; search?: string; date_from?: string; date_to?: string }) => {
    const sp = new URLSearchParams();
    if (params?.report_type && params.report_type !== 'all') sp.set('report_type', params.report_type);
    if (params?.format && params.format !== 'all') sp.set('format', params.format);
    if (params?.search) sp.set('search', params.search);
    if (params?.date_from) sp.set('date_from', params.date_from);
    if (params?.date_to) sp.set('date_to', params.date_to);
    const q = sp.toString();
    return rawRequest<{ items: GeneratedReportItem[] }>(`/api/v1/reports${q ? `?${q}` : ''}`);
  },
  previewReport: (id: string) =>
    rawRequest<
      GeneratedReportItem & {
        preview_type: 'table' | 'json' | 'pdf' | 'metadata';
        columns?: string[];
        rows?: string[][];
        json_preview?: Record<string, unknown>;
      }
    >(`/api/v1/reports/${encodeURIComponent(id)}/preview`),
  deleteReport: (id: string) =>
    rawRequest<{ deleted: boolean }>(`/api/v1/reports/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Admin
  listUsers: () => rawRequest<{ items: AuthUser[] }>('/api/v1/admin/users'),
  createUser: (payload: { email: string; full_name: string; password: string; roles: string[] }) =>
    rawRequest<AuthUser>('/api/v1/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateUser: (id: string, payload: { full_name?: string; is_active?: boolean; roles?: string[] }) =>
    rawRequest<AuthUser>(`/api/v1/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  listAuditLogs: (params?: { action?: string; status?: string; limit?: number }) => {
    const sp = new URLSearchParams();
    if (params?.action) sp.set('action', params.action);
    if (params?.status && params.status !== 'all') sp.set('status', params.status);
    if (params?.limit) sp.set('limit', String(params.limit));
    const q = sp.toString();
    return rawRequest<{ items: AuditLogItem[] }>(`/api/v1/admin/audit-logs${q ? `?${q}` : ''}`);
  },
  getSystemHealth: () => rawRequest<SystemHealthInfo>('/api/v1/admin/system-health'),
  getAdminSettings: () => rawRequest<AppSettings>('/api/v1/admin/settings'),
  saveAdminSettings: (payload: AppSettings) =>
    rawRequest<AppSettings>('/api/v1/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
};

export function getWebSocketUrl(path = '/api/v1/ws/detection'): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}`;
}

export function formatRelativeTime(iso: string): string {
  // SQLite returns naive ISO timestamps stored in UTC; normalize to UTC before diffing.
  const normalized = /(Z|[+-]\d{2}:\d{2})$/.test(iso) ? iso : `${iso}Z`;
  const diffMs = Date.now() - new Date(normalized).getTime();
  const sec = Math.floor(Math.max(0, diffMs) / 1000);
  if (sec < 60) return `${Math.max(1, sec)}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
