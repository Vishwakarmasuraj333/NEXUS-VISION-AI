import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileJson,
  Film,
  History,
  ImageIcon,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api, downloadJson, formatRelativeTime } from '../lib/api';
import type { HistorySession } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';

export const HistoryPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canDelete = hasPermission('detection:delete');

  const [items, setItems] = useState<HistorySession[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [sourceFilter, setSourceFilter] = useState('all');
  const [objectClass, setObjectClass] = useState('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('created_at');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minConf, setMinConf] = useState(0);

  const [detail, setDetail] = useState<HistorySession | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [clearAllOpen, setClearAllOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listSessions({
        page,
        page_size: 15,
        source_type: sourceFilter,
        object_class: objectClass.trim() || undefined,
        search: search.trim() || undefined,
        sort_by: sortBy,
        sort_dir: 'desc',
        min_confidence: minConf > 0 ? minConf : undefined,
        date_from: dateFrom ? new Date(dateFrom).toISOString() : undefined,
        date_to: dateTo ? new Date(`${dateTo}T23:59:59`).toISOString() : undefined,
      });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.total_pages);
    } catch (err) {
      toast.error('Failed to load history', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, minConf, objectClass, page, search, sortBy, sourceFilter, toast]);

  useEffect(() => {
    const t = window.setTimeout(load, 200);
    return () => window.clearTimeout(t);
  }, [load]);

  const openDetail = async (id: string) => {
    try {
      setDetail(await api.getSession(id));
    } catch (err) {
      toast.error('Failed to load details', err instanceof Error ? err.message : undefined);
    }
  };

  const confirmDelete = async () => {
    if (!deleteId) return;
    try {
      await api.deleteSession(deleteId);
      setDeleteId(null);
      if (detail?.id === deleteId) setDetail(null);
      toast.success('Session deleted');
      load();
    } catch (err) {
      toast.error('Delete failed', err instanceof Error ? err.message : undefined);
    }
  };

  const confirmClearAll = async () => {
    try {
      const res = await api.clearSessions();
      setClearAllOpen(false);
      setDetail(null);
      toast.success('History cleared', `Removed ${res.deleted_count} session(s).`);
      load();
    } catch (err) {
      toast.error('Clear failed', err instanceof Error ? err.message : undefined);
    }
  };

  const srcIcon = (t: string) =>
    t === 'image' ? <ImageIcon className="h-3.5 w-3.5 text-[#287BFF]" /> :
    t === 'video' ? <Film className="h-3.5 w-3.5 text-[#806BFF]" /> :
    <Camera className="h-3.5 w-3.5 text-[#00D9FF]" />;

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
            Detection History
          </h1>
          <p className="mt-1 text-sm text-[var(--nx-text-secondary)]">
            {total} persisted detection session(s) with server-side search, filters, sorting, and pagination.
          </p>
        </div>
        {canDelete && total > 0 && (
          <button
            type="button"
            onClick={() => setClearAllOpen(true)}
            className="nx-btn-secondary self-start px-3.5 py-2 text-xs text-[#FF5D73] sm:self-auto"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear History
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="nx-card space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nx-text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search filename..."
              className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] py-2 pl-9 pr-3 text-xs text-[var(--nx-text)]"
            />
          </div>
          <input
            type="text"
            value={objectClass}
            onChange={(e) => { setObjectClass(e.target.value); setPage(1); }}
            placeholder="Filter object class (e.g. person)"
            className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2 text-xs text-[var(--nx-text)]"
          />
          <select
            value={sourceFilter}
            onChange={(e) => { setSourceFilter(e.target.value); setPage(1); }}
            className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2 text-xs text-[var(--nx-text)]"
          >
            <option value="all">All Types</option>
            <option value="image">Image</option>
            <option value="video">Video</option>
            <option value="live">Live Stream</option>
            <option value="snapshot">Snapshot</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2 text-xs text-[var(--nx-text)]"
          >
            <option value="created_at">Sort: Newest</option>
            <option value="total_objects">Sort: Most Objects</option>
            <option value="average_confidence">Sort: Highest Confidence</option>
            <option value="latency_ms">Sort: Latency</option>
          </select>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <input
            type="date"
            aria-label="From date"
            value={dateFrom}
            onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
            className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-1.5 text-xs text-[var(--nx-text)]"
          />
          <input
            type="date"
            aria-label="To date"
            value={dateTo}
            onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
            className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-1.5 text-xs text-[var(--nx-text)]"
          />
          <div className="flex items-center gap-2 text-xs">
            <span className="shrink-0 text-[var(--nx-text-secondary)]">Min Conf: {Math.round(minConf * 100)}%</span>
            <input type="range" min={0} max={0.9} step={0.1} value={minConf} onChange={(e) => { setMinConf(parseFloat(e.target.value)); setPage(1); }} className="nx-slider" />
          </div>
        </div>
      </div>

      {/* Results Table */}
      <div className="nx-card p-5">
        {loading ? (
          <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="nx-skeleton h-12 w-full" />)}</div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<History className="h-5 w-5" />}
            title="No matching sessions"
            description="Run a real detection or clear your active filters."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--nx-border)] text-[var(--nx-text-muted)]">
                    <th className="pb-2.5 font-medium">Type</th>
                    <th className="pb-2.5 font-medium">Input</th>
                    <th className="pb-2.5 font-medium">Objects</th>
                    <th className="pb-2.5 font-medium">Confidence</th>
                    <th className="pb-2.5 font-medium">Latency</th>
                    <th className="pb-2.5 font-medium">Status</th>
                    <th className="pb-2.5 font-medium">Time</th>
                    <th className="pb-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--nx-border)]">
                  {items.map((item) => (
                    <tr key={item.id} className="hover:bg-white/[0.02]">
                      <td className="py-3">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase">
                          {srcIcon(item.source_type)} {item.source_type}
                        </span>
                      </td>
                      <td className="py-3 font-medium">{item.filename}</td>
                      <td className="py-3 font-mono text-[#00D9FF]">{item.total_objects}</td>
                      <td className="py-3 font-mono text-[#35E6A5]">{(item.average_confidence * 100).toFixed(1)}%</td>
                      <td className="py-3 font-mono text-[#FFBE55]">{item.latency_ms.toFixed(1)} ms</td>
                      <td className="py-3"><span className="rounded bg-[#35E6A5]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#35E6A5]">{item.status}</span></td>
                      <td className="py-3 text-[var(--nx-text-muted)]">{formatRelativeTime(item.created_at)}</td>
                      <td className="py-3 text-right">
                        <button type="button" onClick={() => openDetail(item.id)} aria-label="View details" className="rounded-lg p-1.5 hover:bg-[#00D9FF]/15 hover:text-[#00D9FF]">
                          <Eye className="h-4 w-4" />
                        </button>
                        {canDelete && (
                          <button type="button" onClick={() => setDeleteId(item.id)} aria-label="Delete" className="rounded-lg p-1.5 hover:bg-[#FF5D73]/15 hover:text-[#FF5D73]">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs">
                <span className="text-[var(--nx-text-muted)]">Page {page} of {totalPages}</span>
                <div className="flex gap-2">
                  <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="nx-btn-secondary px-3 py-1.5 text-xs"><ChevronLeft className="h-3.5 w-3.5" /> Prev</button>
                  <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="nx-btn-secondary px-3 py-1.5 text-xs">Next <ChevronRight className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Detail Modal */}
      <AnimatePresence>
        {detail && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDetail(null)} className="fixed inset-0 z-[70] flex items-center justify-center bg-[#030811]/80 p-4 backdrop-blur-sm">
            <motion.div initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.96 }} onClick={(e) => e.stopPropagation()} className="nx-card max-h-[90vh] w-full max-w-3xl overflow-y-auto p-6">
              <div className="flex items-start justify-between">
                <div>
                  <span className="font-mono text-[10px] uppercase text-[#00D9FF]">{detail.source_type}</span>
                  <h2 className="text-lg font-semibold">{detail.filename}</h2>
                </div>
                <button type="button" onClick={() => setDetail(null)} aria-label="Close" className="rounded-lg p-1.5 hover:bg-white/10"><X className="h-5 w-5" /></button>
              </div>
              {detail.has_image && (
                <img src={`/api/v1/detection/sessions/${detail.id}/image`} alt={detail.filename} className="mt-4 max-h-80 w-full rounded-xl border border-[var(--nx-border)] bg-black object-contain" />
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {Object.entries(detail.object_counts).map(([k, v]) => (
                  <span key={k} className="rounded-lg bg-[#00D9FF]/12 px-2.5 py-1 text-xs capitalize text-[#00D9FF]">{k}: {v}</span>
                ))}
              </div>
              <div className="mt-6 flex justify-end gap-2">
                <button type="button" onClick={() => downloadJson(detail, `nexus_${detail.id}.json`)} className="nx-btn-secondary px-4 py-2 text-xs">
                  <FileJson className="h-3.5 w-3.5" /> Export JSON
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        open={Boolean(deleteId)}
        title="Delete Detection Session"
        description="This permanently removes the session record and its stored files."
        confirmLabel="Delete"
        danger
        onConfirm={confirmDelete}
        onCancel={() => setDeleteId(null)}
      />

      <ConfirmDialog
        open={clearAllOpen}
        title="Clear All History"
        description={`This permanently removes all ${total} accessible detection session(s) and stored images.`}
        confirmLabel="Clear Everything"
        danger
        onConfirm={confirmClearAll}
        onCancel={() => setClearAllOpen(false)}
      />
    </motion.div>
  );
};
