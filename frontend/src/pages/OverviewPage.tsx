import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Activity,
  Camera,
  Clock,
  FileBarChart,
  Film,
  Gauge,
  ImageIcon,
  RefreshCw,
  ShieldCheck,
  Target,
} from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, formatRelativeTime } from '../lib/api';
import type { DashboardSummary } from '../types';
import { AnimatedCounter } from '../components/ui/AnimatedCounter';
import { EmptyState } from '../components/ui/EmptyState';

export const OverviewPage: React.FC = () => {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [activity, setActivity] = useState<Array<{ label: string; objects: number }>>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [s, a] = await Promise.all([api.getDashboardSummary(), api.getDashboardActivity()]);
      setSummary(s);
      setActivity(a.items);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = window.setInterval(load, 8000);
    return () => window.clearInterval(id);
  }, [load]);

  const kpis = [
    { label: 'Detection Sessions', value: summary?.total_sessions ?? 0, icon: Activity, color: '#00D9FF', decimals: 0, suffix: '' },
    { label: 'Objects Detected', value: summary?.total_objects_detected ?? 0, icon: Target, color: '#35E6A5', decimals: 0, suffix: '' },
    { label: 'Active Jobs', value: summary?.active_jobs ?? 0, icon: Film, color: '#287BFF', decimals: 0, suffix: '' },
    { label: 'Current FPS', value: summary?.current_fps ?? 0, icon: Gauge, color: '#806BFF', decimals: 1, suffix: '' },
    { label: 'Mean Confidence', value: summary?.average_confidence ?? 0, icon: ShieldCheck, color: '#FFBE55', decimals: 1, suffix: '%' },
    { label: 'Avg Latency', value: summary?.average_latency_ms ?? 0, icon: Clock, color: '#00D9FF', decimals: 1, suffix: ' ms' },
  ];

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
            Command Overview
          </h1>
          <p className="mt-1 text-sm text-[var(--nx-text-secondary)]">
            Live metrics aggregated directly from your database and active YOLOv8 engine.
          </p>
        </div>
        <button type="button" onClick={load} className="nx-btn-secondary self-start px-3.5 py-2 text-xs sm:self-auto">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* 6 Real KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="nx-card nx-card-hover p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[var(--nx-text-secondary)]">{k.label}</span>
                <Icon className="h-4 w-4" style={{ color: k.color }} />
              </div>
              {loading ? (
                <div className="nx-skeleton mt-3 h-7 w-16" />
              ) : (
                <p className="mt-3 font-mono text-2xl font-bold text-[var(--nx-text)]">
                  <AnimatedCounter value={k.value} decimals={k.decimals} suffix={k.suffix} />
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Quick Actions */}
      <div className="grid gap-4 md:grid-cols-3">
        {[
          { to: '/app/live', title: 'Live Detection Studio', desc: 'Authenticated WebSocket & OpenCV webcam inference.', icon: Camera, color: '#00D9FF' },
          { to: '/app/image', title: 'Image Detection Studio', desc: 'Upload, compare before/after, and export annotated photos.', icon: ImageIcon, color: '#287BFF' },
          { to: '/app/reports', title: 'Reports Management', desc: 'Generate 12 real PDF, CSV, and JSON report templates.', icon: FileBarChart, color: '#35E6A5' },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <Link key={card.to} to={card.to} className="nx-card nx-card-hover p-5">
              <Icon className="h-6 w-6" style={{ color: card.color }} />
              <h2 className="mt-3 text-base font-semibold">{card.title}</h2>
              <p className="mt-1 text-xs text-[var(--nx-text-secondary)]">{card.desc}</p>
            </Link>
          );
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="nx-card p-5 lg:col-span-7">
          <h2 className="mb-3 text-sm font-semibold">Recent Detection Activity</h2>
          {activity.length > 0 ? (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={activity}>
                  <defs>
                    <linearGradient id="ovGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#00D9FF" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#00D9FF" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(164,179,200,0.12)" />
                  <XAxis dataKey="label" stroke="#6f839e" fontSize={11} />
                  <YAxis stroke="#6f839e" fontSize={11} allowDecimals={false} />
                  <Tooltip contentStyle={{ backgroundColor: '#0B1728', border: '1px solid #263851', borderRadius: 10, fontSize: 12 }} />
                  <Area type="monotone" dataKey="objects" stroke="#00D9FF" fill="url(#ovGrad)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              icon={<Activity className="h-5 w-5" />}
              title="No detections recorded yet"
              description="Zero fake metrics — run an image, video, or live detection to populate this timeline."
              actionLabel="Analyze an Image"
              actionTo="/app/image"
            />
          )}
        </div>

        <div className="nx-card p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Recent Reports</h2>
            <Link to="/app/reports" className="text-xs text-[#00D9FF] hover:underline">View All</Link>
          </div>
          {summary && summary.recent_reports.length > 0 ? (
            <div className="space-y-2.5">
              {summary.recent_reports.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)]/55 px-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{r.title}</p>
                    <p className="font-mono text-[10px] text-[var(--nx-text-muted)]">
                      {r.format.toUpperCase()} • {r.record_count} rec • {formatRelativeTime(r.created_at)}
                    </p>
                  </div>
                  <span className="rounded bg-[#35E6A5]/15 px-2 py-0.5 font-mono text-[10px] uppercase text-[#35E6A5]">
                    {r.status}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-12 text-center text-xs text-[var(--nx-text-muted)]">
              No generated reports yet.
            </p>
          )}
        </div>
      </div>
    </motion.div>
  );
};
