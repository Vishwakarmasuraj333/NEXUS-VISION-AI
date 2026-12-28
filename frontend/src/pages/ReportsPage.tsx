import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  Download,
  Eye,
  FileBarChart,
  FileJson,
  FileSpreadsheet,
  FileText,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api, formatBytes, formatRelativeTime } from '../lib/api';
import type { GeneratedReportItem, ReportTypeMeta } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';

export const ReportsPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canGenerate = hasPermission('reports:generate');

  const [types, setTypes] = useState<ReportTypeMeta[]>([]);
  const [reports, setReports] = useState<GeneratedReportItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [reportType, setReportType] = useState('detection_session');
  const [format, setFormat] = useState<'pdf' | 'csv' | 'json'>('pdf');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [generating, setGenerating] = useState(false);

  const [filterFmt, setFilterFmt] = useState('all');
  const [filterType, setFilterType] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    id: string;
    title: string;
    format: string;
    record_count: number;
    checksum_sha256: string | null;
    summary: Record<string, number | string>;
    preview_type: 'table' | 'json' | 'pdf' | 'metadata';
    columns?: string[];
    rows?: string[][];
    json_preview?: Record<string, unknown>;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, rRes] = await Promise.all([
        api.getReportTypes(),
        api.listReports({
          format: filterFmt,
          report_type: filterType,
          search: searchQuery.trim() || undefined,
        }),
      ]);
      setTypes(tRes.items);
      setReports(rRes.items);
    } catch (err) {
      toast.error('Failed to load reports', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [filterFmt, filterType, searchQuery, toast]);

  const openPreview = async (id: string) => {
    try {
      const data = await api.previewReport(id);
      setPreview(data);
    } catch (err) {
      toast.error('Preview failed', err instanceof Error ? err.message : undefined);
    }
  };

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await api.generateReport({
        report_type: reportType,
        format,
        title: customTitle.trim() || undefined,
        date_from: dateFrom ? new Date(dateFrom).toISOString() : undefined,
        date_to: dateTo ? new Date(`${dateTo}T23:59:59`).toISOString() : undefined,
      });
      toast.success(
        'Report Generated',
        `${res.title} (${res.format.toUpperCase()}, ${res.record_count} record(s)) is ready.`,
      );
      setCustomTitle('');
      loadAll();
    } catch (err) {
      toast.error('Report generation failed', err instanceof Error ? err.message : undefined);
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await api.deleteReport(deleteId);
      setDeleteId(null);
      toast.success('Report deleted');
      loadAll();
    } catch (err) {
      toast.error('Delete failed', err instanceof Error ? err.message : undefined);
    }
  };

  const fmtIcon = (fmt: string) => {
    if (fmt === 'pdf') return <FileText className="h-4 w-4 text-[#FF5D73]" />;
    if (fmt === 'csv') return <FileSpreadsheet className="h-4 w-4 text-[#35E6A5]" />;
    return <FileJson className="h-4 w-4 text-[#00D9FF]" />;
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      <div>
        <h1
          className="text-2xl font-bold tracking-tight sm:text-3xl"
          style={{ fontFamily: "'Space Grotesk', sans-serif" }}
        >
          Reports Management
        </h1>
        <p className="mt-1 text-sm text-[var(--nx-text-secondary)]">
          Generate branded PDF, spreadsheet-safe CSV, and schema-versioned JSON reports directly from live database records.
        </p>
      </div>

      <div className="grid gap-5 xl:grid-cols-12">
        {/* Builder Card */}
        <div className="nx-card space-y-4 p-5 xl:col-span-5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-secondary)]">
            Generate New Report
          </h2>

          <div>
            <label htmlFor="rpt-type" className="mb-1.5 block text-xs text-[var(--nx-text-secondary)]">
              Report Type (12 Enterprise Templates)
            </label>
            <select
              id="rpt-type"
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2.5 text-xs text-[var(--nx-text)]"
            >
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] text-[var(--nx-text-muted)]">
              {types.find((t) => t.id === reportType)?.description}
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-[var(--nx-text-secondary)]">
              Export Format
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['pdf', 'csv', 'json'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormat(f)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-semibold uppercase transition ${
                    format === f
                      ? 'border-[#00D9FF]/60 bg-[#00D9FF]/15 text-[#00D9FF]'
                      : 'border-[var(--nx-border)] text-[var(--nx-text-secondary)] hover:border-[#00D9FF]/30'
                  }`}
                >
                  {fmtIcon(f)} {f}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rpt-from" className="mb-1 block text-xs text-[var(--nx-text-secondary)]">
                From Date
              </label>
              <input
                id="rpt-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2 text-xs text-[var(--nx-text)]"
              />
            </div>
            <div>
              <label htmlFor="rpt-to" className="mb-1 block text-xs text-[var(--nx-text-secondary)]">
                To Date
              </label>
              <input
                id="rpt-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2 text-xs text-[var(--nx-text)]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="rpt-title" className="mb-1 block text-xs text-[var(--nx-text-secondary)]">
              Custom Title (optional)
            </label>
            <input
              id="rpt-title"
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="e.g. Q4 Warehouse Detection Summary"
              className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2 text-xs text-[var(--nx-text)] placeholder:text-[var(--nx-text-muted)]"
            />
          </div>

          <button
            type="button"
            disabled={!canGenerate || generating}
            onClick={handleGenerate}
            className="nx-btn-primary w-full py-2.5 text-sm"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Generating Report...
              </>
            ) : (
              <>
                <FileBarChart className="h-4 w-4" /> Generate {format.toUpperCase()} Report
              </>
            )}
          </button>
          {!canGenerate && (
            <p className="text-[11px] text-[#FFBE55]">
              Your role has read-only report access. Contact an Admin to generate new reports.
            </p>
          )}
        </div>

        {/* Generated History */}
        <div className="nx-card p-5 xl:col-span-7">
          <div className="mb-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-secondary)]">
                Report History ({reports.length})
              </h2>
              <div className="flex gap-1.5">
                {['all', 'pdf', 'csv', 'json'].map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilterFmt(f)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium uppercase ${
                      filterFmt === f
                        ? 'bg-[#00D9FF]/16 text-[#00D9FF]'
                        : 'text-[var(--nx-text-secondary)] hover:bg-white/5'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nx-text-muted)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search report titles..."
                  className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] py-1.5 pl-8 pr-3 text-xs text-[var(--nx-text)]"
                />
              </div>
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                aria-label="Filter report type"
                className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-1.5 text-xs text-[var(--nx-text)]"
              >
                <option value="all">All Report Types</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => <div key={i} className="nx-skeleton h-16 w-full" />)}
            </div>
          ) : reports.length === 0 ? (
            <EmptyState
              icon={<FileBarChart className="h-5 w-5" />}
              title="No generated reports yet"
              description="Select a report type and format on the left to build a real report backed by PostgreSQL/SQLite records."
            />
          ) : (
            <div className="space-y-2.5">
              {reports.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-col gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)]/55 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/5">
                      {fmtIcon(r.format)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--nx-text)]">{r.title}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-[var(--nx-text-muted)]">
                        <span className="uppercase text-[#00D9FF]">{r.format}</span>
                        <span>•</span>
                        <span>{r.record_count} record(s)</span>
                        <span>•</span>
                        <span>{formatBytes(r.file_size_bytes)}</span>
                        <span>•</span>
                        <span>{formatRelativeTime(r.created_at)}</span>
                      </div>
                      {r.checksum_sha256 && (
                        <p className="mt-1 truncate font-mono text-[9px] text-[var(--nx-text-muted)]">
                          SHA-256: {r.checksum_sha256.slice(0, 20)}…
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {r.status === 'completed' ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#35E6A5]/15 px-2 py-0.5 font-mono text-[10px] text-[#35E6A5]">
                        <CheckCircle2 className="h-3 w-3" /> READY
                      </span>
                    ) : (
                      <span className="rounded-md bg-[#FFBE55]/15 px-2 py-0.5 font-mono text-[10px] uppercase text-[#FFBE55]">
                        {r.status}
                      </span>
                    )}
                    {r.status === 'completed' && r.has_file && (
                      <>
                        <button
                          type="button"
                          onClick={() => openPreview(r.id)}
                          aria-label={`Preview ${r.title}`}
                          className="nx-btn-secondary px-2.5 py-1.5 text-xs"
                        >
                          <Eye className="h-3.5 w-3.5" /> Preview
                        </button>
                        <a
                          href={`/api/v1/reports/${r.id}/download`}
                          className="nx-btn-secondary px-3 py-1.5 text-xs text-[#00D9FF]"
                        >
                          <Download className="h-3.5 w-3.5" /> Download
                        </a>
                      </>
                    )}
                    {canGenerate && (
                      <button
                        type="button"
                        aria-label={`Delete ${r.title}`}
                        onClick={() => setDeleteId(r.id)}
                        className="rounded-lg p-1.5 text-[var(--nx-text-muted)] hover:bg-[#FF5D73]/15 hover:text-[#FF5D73]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {preview && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPreview(null)}
            className="fixed inset-0 z-[75] flex items-center justify-center bg-[#030811]/80 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.95 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.96 }}
              onClick={(e) => e.stopPropagation()}
              className="nx-card flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden p-5"
            >
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <span className="font-mono text-[10px] uppercase text-[#00D9FF]">
                    {preview.format} Preview • {preview.record_count} record(s)
                  </span>
                  <h2 className="text-base font-semibold text-[var(--nx-text)]">{preview.title}</h2>
                </div>
                <button
                  type="button"
                  aria-label="Close preview"
                  onClick={() => setPreview(null)}
                  className="rounded-lg p-1.5 hover:bg-white/10"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg)]">
                {preview.preview_type === 'pdf' && (
                  <iframe
                    src={`/api/v1/reports/${preview.id}/download`}
                    title={preview.title}
                    className="h-[62vh] w-full border-0 bg-white"
                  />
                )}
                {preview.preview_type === 'table' && preview.columns && (
                  <div className="overflow-x-auto p-3">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--nx-border)] text-[#00D9FF]">
                          {preview.columns.map((c) => (
                            <th key={c} className="whitespace-nowrap px-2 py-1.5 font-mono text-[10px]">{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--nx-border)]">
                        {(preview.rows || []).map((row, ri) => (
                          <tr key={ri}>
                            {row.map((val, ci) => (
                              <td key={ci} className="whitespace-nowrap px-2 py-1.5 font-mono text-[11px] text-[var(--nx-text-secondary)]">
                                {val}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {preview.preview_type === 'json' && (
                  <pre className="overflow-x-auto p-4 font-mono text-[11px] leading-relaxed text-[#A4B3C8]">
                    {JSON.stringify(preview.json_preview, null, 2)}
                  </pre>
                )}
              </div>
              <div className="mt-4 flex items-center justify-end gap-2">
                <a
                  href={`/api/v1/reports/${preview.id}/download`}
                  className="nx-btn-primary px-4 py-2 text-xs"
                >
                  <Download className="h-3.5 w-3.5" /> Download {preview.format.toUpperCase()}
                </a>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        open={Boolean(deleteId)}
        title="Delete Report"
        description="Permanently delete this generated report record and its exported file from disk?"
        confirmLabel="Delete Report"
        danger
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
      />
    </motion.div>
  );
};
