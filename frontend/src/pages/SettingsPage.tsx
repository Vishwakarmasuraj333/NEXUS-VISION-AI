import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Moon, Save, ShieldCheck, Sun, User } from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { AppSettings } from '../types';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSystem } from '../context/SystemContext';
import { useToast } from '../context/ToastContext';

export const SettingsPage: React.FC = () => {
  const { user, hasPermission } = useAuth();
  const { theme, setTheme } = useTheme();
  const { settings, modelMeta, refreshSettings } = useSystem();
  const toast = useToast();
  const canEditSystem = hasPermission('system:manage');

  const [loginHistory, setLoginHistory] = useState<Array<{ id: number; action: string; status: string; ip_address: string; created_at: string }>>([]);
  const [form, setForm] = useState<AppSettings>({
    default_confidence: 0.25,
    default_iou: 0.45,
    default_imgsz: 640,
    default_allowed_classes: [],
    frame_width: 640,
    frame_height: 480,
    cam_index: 0,
    max_history_records: 1000,
    temp_file_ttl_hours: 24,
    theme: 'dark',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings) setForm({ ...settings, theme });
  }, [settings, theme]);

  useEffect(() => {
    api.getLoginHistory().then((r) => setLoginHistory(r.items)).catch(() => {});
  }, []);

  const handleHealthCheck = async () => {
    try {
      const h = await api.getPublicHealth();
      toast.success('API Healthy', `Status: ${h.status} • Model: ${h.model_name} (${h.device.toUpperCase()})`);
    } catch (err) {
      toast.error('Health check failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.saveAdminSettings({ ...form, theme });
      await refreshSettings();
      toast.success('System Settings Saved', 'Changes persisted in database.');
    } catch (err) {
      toast.error('Save failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
            Account & System Settings
          </h1>
          <p className="mt-1 text-sm text-[var(--nx-text-secondary)]">
            Profile details, recent sign-in history, theme preference, and system defaults.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button type="button" onClick={handleHealthCheck} className="nx-btn-secondary px-3.5 py-2 text-xs">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#35E6A5]" /> Test API Health
          </button>
          {canEditSystem && (
            <button type="button" onClick={handleSave} disabled={saving} className="nx-btn-primary px-5 py-2.5 text-xs">
              <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save System Defaults'}
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-6">
          <div className="nx-card space-y-3 p-6">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <User className="h-4 w-4 text-[#00D9FF]" /> Active Profile
            </h2>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between rounded-lg bg-[var(--nx-bg-secondary)]/60 px-3 py-2">
                <span className="text-[var(--nx-text-secondary)]">Full Name</span>
                <span className="font-semibold">{user?.full_name}</span>
              </div>
              <div className="flex justify-between rounded-lg bg-[var(--nx-bg-secondary)]/60 px-3 py-2">
                <span className="text-[var(--nx-text-secondary)]">Email</span>
                <span className="font-mono">{user?.email}</span>
              </div>
              <div className="flex justify-between rounded-lg bg-[var(--nx-bg-secondary)]/60 px-3 py-2">
                <span className="text-[var(--nx-text-secondary)]">Assigned Roles</span>
                <span className="font-mono text-[#00D9FF]">{user?.roles.join(', ')}</span>
              </div>
              <div className="flex justify-between rounded-lg bg-[var(--nx-bg-secondary)]/60 px-3 py-2">
                <span className="text-[var(--nx-text-secondary)]">Permissions</span>
                <span className="font-mono text-[var(--nx-text-muted)]">{user?.permissions.length ?? 0} granted</span>
              </div>
            </div>
          </div>

          <div className="nx-card flex items-center justify-between p-6">
            <div>
              <h2 className="text-sm font-semibold">Interface Theme</h2>
              <p className="text-xs text-[var(--nx-text-secondary)]">Consistent dark & light color tokens.</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${theme === 'dark' ? 'bg-[#00D9FF]/18 text-[#00D9FF]' : 'text-[var(--nx-text-secondary)]'}`}
              >
                <Moon className="h-3.5 w-3.5" /> Dark
              </button>
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${theme === 'light' ? 'bg-[#00D9FF]/18 text-[#00D9FF]' : 'text-[var(--nx-text-secondary)]'}`}
              >
                <Sun className="h-3.5 w-3.5" /> Light
              </button>
            </div>
          </div>

          <div className="nx-card space-y-4 p-6">
            <h2 className="text-sm font-semibold">Default Inference Parameters</h2>
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span>Confidence Threshold</span>
                <span className="font-mono text-[#00D9FF]">{Math.round(form.default_confidence * 100)}%</span>
              </div>
              <input
                type="range" min={0.05} max={0.95} step={0.05}
                disabled={!canEditSystem}
                value={form.default_confidence}
                onChange={(e) => setForm((f) => ({ ...f, default_confidence: parseFloat(e.target.value) }))}
                className="nx-slider"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--nx-text-secondary)]">Image Size</label>
                <select
                  disabled={!canEditSystem}
                  value={form.default_imgsz}
                  onChange={(e) => setForm((f) => ({ ...f, default_imgsz: Number(e.target.value) }))}
                  className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2 text-xs font-mono"
                >
                  <option value={320}>320px</option>
                  <option value={480}>480px</option>
                  <option value={640}>640px</option>
                  <option value={800}>800px</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--nx-text-secondary)]">Model</label>
                <input readOnly value={modelMeta?.model_name ?? 'yolov8n.pt'} className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2 text-xs font-mono text-[var(--nx-text-muted)]" />
              </div>
            </div>
            {!canEditSystem && (
              <p className="text-[11px] text-[#FFBE55]">Only SUPER_ADMIN can modify global system defaults.</p>
            )}
          </div>
        </div>

        <div className="nx-card p-6 lg:col-span-6">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="h-4 w-4 text-[#35E6A5]" /> Your Login History
          </h2>
          {loginHistory.length > 0 ? (
            <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
              {loginHistory.map((item) => (
                <div key={item.id} className="flex items-center justify-between rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)]/55 px-3 py-2.5 text-xs">
                  <div>
                    <p className="font-mono text-[11px] text-[#00D9FF]">{item.action}</p>
                    <p className="font-mono text-[10px] text-[var(--nx-text-muted)]">IP: {item.ip_address || '-'}</p>
                  </div>
                  <div className="text-right">
                    <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${item.status === 'success' ? 'bg-[#35E6A5]/15 text-[#35E6A5]' : 'bg-[#FF5D73]/15 text-[#FF5D73]'}`}>
                      {item.status}
                    </span>
                    <p className="mt-1 text-[10px] text-[var(--nx-text-muted)]">{formatRelativeTime(item.created_at)}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-12 text-center text-xs text-[var(--nx-text-muted)]">No login events recorded yet.</p>
          )}
        </div>
      </div>
    </motion.div>
  );
};
