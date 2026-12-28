import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { BarChart3, RefreshCw } from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { api } from '../lib/api';
import type { AnalyticsResponse } from '../types';
import { EmptyState } from '../components/ui/EmptyState';

const COLORS = ['#00D9FF', '#287BFF', '#806BFF', '#35E6A5', '#FFBE55', '#FF5D73'];
const tooltipStyle = { backgroundColor: '#0B1728', border: '1px solid #263851', borderRadius: 10, fontSize: 12, color: '#F5F8FF' };

export const AnalyticsPage: React.FC = () => {
  const [granularity, setGranularity] = useState<'daily' | 'weekly' | 'monthly' | 'custom'>('weekly');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAnalytics({
        granularity,
        date_from: granularity === 'custom' && dateFrom ? new Date(dateFrom).toISOString() : undefined,
        date_to: granularity === 'custom' && dateTo ? new Date(`${dateTo}T23:59:59`).toISOString() : undefined,
      });
      setData(res);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, granularity]);

  useEffect(() => {
    load();
  }, [load]);

  const hasData = (data?.summary.total_sessions ?? 0) > 0;

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
            Analytics Dashboard
          </h1>
          <p className="mt-1 text-sm text-[var(--nx-text-secondary)]">
            Aggregated database metrics. Note: confidence score reflects model certainty, not ground-truth accuracy.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(['daily', 'weekly', 'monthly', 'custom'] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGranularity(g)}
              className={`rounded-xl px-3 py-1.5 text-xs font-medium capitalize ${
                granularity === g ? 'bg-[#00D9FF]/16 text-[#00D9FF] ring-1 ring-[#00D9FF]/40' : 'text-[var(--nx-text-secondary)] hover:bg-white/5'
              }`}
            >
              {g}
            </button>
          ))}
          <button type="button" onClick={load} aria-label="Refresh analytics" className="nx-btn-secondary p-2">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {granularity === 'custom' && (
        <div className="nx-card flex flex-wrap items-center gap-3 p-3.5">
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-1.5 text-xs" />
          <span className="text-xs text-[var(--nx-text-muted)]">to</span>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-1.5 text-xs" />
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">{[1, 2, 3, 4].map((i) => <div key={i} className="nx-skeleton h-64 w-full" />)}</div>
      ) : !hasData || !data ? (
        <div className="nx-card p-8">
          <EmptyState
            icon={<BarChart3 className="h-6 w-6" />}
            title="No analytics data in this period"
            description="Run an image, video, or live detection session to generate real database metrics."
            actionLabel="Open Image Studio"
            actionTo="/app/image"
          />
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="nx-card p-4"><p className="text-xs text-[var(--nx-text-secondary)]">Total Objects</p><p className="mt-1 font-mono text-2xl font-bold text-[#00D9FF]">{data.summary.total_objects_detected}</p></div>
            <div className="nx-card p-4"><p className="text-xs text-[var(--nx-text-secondary)]">Mean Confidence</p><p className="mt-1 font-mono text-2xl font-bold text-[#35E6A5]">{data.summary.mean_confidence_pct}%</p></div>
            <div className="nx-card p-4"><p className="text-xs text-[var(--nx-text-secondary)]">Avg Latency / FPS</p><p className="mt-1 font-mono text-lg font-bold text-[#FFBE55]">{data.summary.avg_latency_ms} ms · {data.summary.avg_fps} FPS</p></div>
            <div className="nx-card p-4"><p className="text-xs text-[var(--nx-text-secondary)]">Jobs (OK / Failed)</p><p className="mt-1 font-mono text-lg font-bold"><span className="text-[#35E6A5]">{data.summary.successful_jobs}</span> / <span className="text-[#FF5D73]">{data.summary.failed_jobs}</span></p></div>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="nx-card p-5">
              <h2 className="mb-3 text-sm font-semibold">Detection Activity Over Time</h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.activity_series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(164,179,200,0.12)" />
                    <XAxis dataKey="period" stroke="#6f839e" fontSize={11} />
                    <YAxis stroke="#6f839e" fontSize={11} allowDecimals={false} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Area type="monotone" dataKey="objects" name="Objects" stroke="#00D9FF" fill="#00D9FF" fillOpacity={0.18} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="nx-card p-5">
              <h2 className="mb-3 text-sm font-semibold">Object Class Distribution</h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.class_distribution.slice(0, 10)}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(164,179,200,0.12)" />
                    <XAxis dataKey="class_name" stroke="#6f839e" fontSize={11} />
                    <YAxis stroke="#6f839e" fontSize={11} allowDecimals={false} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                      {data.class_distribution.slice(0, 10).map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="nx-card p-5">
              <h2 className="mb-3 text-sm font-semibold">Confidence Distribution</h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.confidence_distribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(164,179,200,0.12)" />
                    <XAxis dataKey="range" stroke="#6f839e" fontSize={11} />
                    <YAxis stroke="#6f839e" fontSize={11} allowDecimals={false} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Bar dataKey="count" fill="#806BFF" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="nx-card p-5">
              <h2 className="mb-3 text-sm font-semibold">Image vs Video vs Live Sessions</h2>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data.source_breakdown} dataKey="sessions" nameKey="source_type" innerRadius={50} outerRadius={78} paddingAngle={4}>
                      {data.source_breakdown.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap justify-center gap-3 text-xs">
                {data.source_breakdown.map((s, i) => (
                  <span key={s.source_type} className="inline-flex items-center gap-1.5 capitalize">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                    {s.source_type} ({s.sessions})
                  </span>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </motion.div>
  );
};
