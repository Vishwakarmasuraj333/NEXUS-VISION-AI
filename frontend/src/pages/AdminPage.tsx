import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  Cpu,
  Database,
  HardDrive,
  RefreshCw,
  ScrollText,
  Server,
  Shield,
  UserPlus,
  Users,
} from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { AuditLogItem, AuthUser, SystemHealthInfo } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

type Tab = 'users' | 'audit' | 'health';

export const AdminPage: React.FC = () => {
  const { hasRole } = useAuth();
  const toast = useToast();
  const isSuper = hasRole('SUPER_ADMIN');

  const [tab, setTab] = useState<Tab>('users');
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [health, setHealth] = useState<SystemHealthInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('OPERATOR');
  const [auditFilter, setAuditFilter] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, lRes, hRes] = await Promise.all([
        api.listUsers(),
        api.listAuditLogs({ action: auditFilter.trim() || undefined, limit: 100 }),
        api.getSystemHealth(),
      ]);
      setUsers(uRes.items);
      setLogs(lRes.items);
      setHealth(hRes);
    } catch (err) {
      toast.error('Admin data load failed', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [auditFilter, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createUser({
        email: newEmail.trim(),
        full_name: newName.trim(),
        password: newPassword,
        roles: [newRole],
      });
      setNewEmail('');
      setNewName('');
      setNewPassword('');
      toast.success('User Created', `Assigned role ${newRole}.`);
      load();
    } catch (err) {
      toast.error('Create user failed', err instanceof Error ? err.message : undefined);
    }
  };

  const toggleActive = async (u: AuthUser) => {
    try {
      await api.updateUser(u.id, { is_active: !u.is_active });
      toast.success('User Updated', `${u.email} is now ${!u.is_active ? 'active' : 'disabled'}.`);
      load();
    } catch (err) {
      toast.error('Update failed', err instanceof Error ? err.message : undefined);
    }
  };

  const changeRole = async (u: AuthUser, role: string) => {
    try {
      await api.updateUser(u.id, { roles: [role] });
      toast.success('Role Updated', `${u.email} assigned to ${role}.`);
      load();
    } catch (err) {
      toast.error('Role update failed', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1
            className="text-2xl font-bold tracking-tight sm:text-3xl"
            style={{ fontFamily: "'Space Grotesk', sans-serif" }}
          >
            Admin & Security Console
          </h1>
          <p className="mt-1 text-sm text-[var(--nx-text-secondary)]">
            Manage RBAC accounts, inspect immutable audit trails, and monitor live infrastructure telemetry.
          </p>
        </div>
        <button type="button" onClick={load} className="nx-btn-secondary self-start px-3.5 py-2 text-xs sm:self-auto">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* Tabs */}
      <div className="nx-card flex flex-wrap gap-2 p-2">
        {(
          [
            { id: 'users', label: `Users (${users.length})`, icon: Users },
            { id: 'audit', label: `Audit Logs (${logs.length})`, icon: ScrollText },
            { id: 'health', label: 'System Health', icon: Activity },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium transition ${
                tab === t.id
                  ? 'bg-[#00D9FF]/16 text-[#00D9FF] ring-1 ring-[#00D9FF]/40'
                  : 'text-[var(--nx-text-secondary)] hover:bg-white/5'
              }`}
            >
              <Icon className="h-4 w-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* USERS TAB */}
      {tab === 'users' && (
        <div className="grid gap-5 xl:grid-cols-12">
          <form onSubmit={handleCreateUser} className="nx-card space-y-3.5 p-5 xl:col-span-4">
            <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-secondary)]">
              <UserPlus className="h-4 w-4 text-[#00D9FF]" /> Provision User
            </h2>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full Name"
              className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2 text-xs text-[var(--nx-text)]"
            />
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Email Address"
              className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2 text-xs text-[var(--nx-text)]"
            />
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Initial Password (8+ chars)"
              className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2 text-xs text-[var(--nx-text)]"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2 text-xs text-[var(--nx-text)]"
            >
              <option value="OPERATOR">OPERATOR</option>
              <option value="VIEWER">VIEWER</option>
              <option value="ADMIN">ADMIN</option>
              {isSuper && <option value="SUPER_ADMIN">SUPER_ADMIN</option>}
            </select>
            <button type="submit" className="nx-btn-primary w-full py-2 text-xs">
              Create User Account
            </button>
          </form>

          <div className="nx-card overflow-x-auto p-5 xl:col-span-8">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--nx-border)] text-[var(--nx-text-muted)]">
                  <th className="pb-2.5 font-medium">User</th>
                  <th className="pb-2.5 font-medium">Role</th>
                  <th className="pb-2.5 font-medium">Status</th>
                  <th className="pb-2.5 font-medium">Last Login</th>
                  <th className="pb-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--nx-border)]">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3">
                      <p className="font-semibold text-[var(--nx-text)]">{u.full_name}</p>
                      <p className="font-mono text-[10px] text-[var(--nx-text-muted)]">{u.email}</p>
                    </td>
                    <td className="py-3">
                      {isSuper ? (
                        <select
                          value={u.roles[0] || 'VIEWER'}
                          onChange={(e) => changeRole(u, e.target.value)}
                          className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-2 py-1 font-mono text-[10px] text-[#00D9FF]"
                        >
                          <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                          <option value="ADMIN">ADMIN</option>
                          <option value="OPERATOR">OPERATOR</option>
                          <option value="VIEWER">VIEWER</option>
                        </select>
                      ) : (
                        <span className="rounded bg-[#806BFF]/18 px-2 py-0.5 font-mono text-[10px] text-[#C4B8FF]">
                          {u.roles.join(', ')}
                        </span>
                      )}
                    </td>
                    <td className="py-3">
                      <span
                        className={`rounded-md px-2 py-0.5 font-mono text-[10px] ${
                          u.is_active
                            ? 'bg-[#35E6A5]/15 text-[#35E6A5]'
                            : 'bg-[#FF5D73]/15 text-[#FF5D73]'
                        }`}
                      >
                        {u.is_active ? 'ACTIVE' : 'DISABLED'}
                      </span>
                    </td>
                    <td className="py-3 text-[var(--nx-text-muted)]">
                      {u.last_login_at ? formatRelativeTime(u.last_login_at) : 'Never'}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleActive(u)}
                        className="nx-btn-secondary px-2.5 py-1 text-[11px]"
                      >
                        {u.is_active ? 'Disable' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* AUDIT TAB */}
      {tab === 'audit' && (
        <div className="nx-card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-secondary)]">
              <Shield className="h-4 w-4 text-[#806BFF]" /> Security & Activity Audit Trail
            </h2>
            <input
              type="text"
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              placeholder="Filter action (e.g. auth.login)"
              className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-1.5 text-xs text-[var(--nx-text)] sm:w-64"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--nx-border)] text-[var(--nx-text-muted)]">
                  <th className="pb-2.5 font-medium">Action</th>
                  <th className="pb-2.5 font-medium">Actor</th>
                  <th className="pb-2.5 font-medium">Status</th>
                  <th className="pb-2.5 font-medium">IP</th>
                  <th className="pb-2.5 font-medium">Details</th>
                  <th className="pb-2.5 text-right font-medium">When</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--nx-border)]">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 font-mono text-[11px] text-[#00D9FF]">{l.action}</td>
                    <td className="py-2.5 text-[var(--nx-text)]">{l.actor_email || 'system'}</td>
                    <td className="py-2.5">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          l.status === 'success'
                            ? 'bg-[#35E6A5]/15 text-[#35E6A5]'
                            : 'bg-[#FF5D73]/15 text-[#FF5D73]'
                        }`}
                      >
                        {l.status}
                      </span>
                    </td>
                    <td className="py-2.5 font-mono text-[10px] text-[var(--nx-text-muted)]">
                      {l.ip_address || '-'}
                    </td>
                    <td className="max-w-[200px] truncate py-2.5 font-mono text-[10px] text-[var(--nx-text-secondary)]">
                      {JSON.stringify(l.details)}
                    </td>
                    <td className="py-2.5 text-right text-[var(--nx-text-muted)]">
                      {formatRelativeTime(l.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* HEALTH TAB */}
      {tab === 'health' && health && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="nx-card p-5">
            <Cpu className="h-5 w-5 text-[#00D9FF]" />
            <p className="mt-3 text-xs text-[var(--nx-text-secondary)]">CPU Utilization</p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#00D9FF]">
              {health.compute.cpu_percent}%
            </p>
            <p className="text-[11px] text-[var(--nx-text-muted)]">
              {health.compute.cpu_cores} logical cores
            </p>
          </div>
          <div className="nx-card p-5">
            <Server className="h-5 w-5 text-[#806BFF]" />
            <p className="mt-3 text-xs text-[var(--nx-text-secondary)]">Memory Usage</p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#806BFF]">
              {health.compute.memory_percent}%
            </p>
            <p className="text-[11px] text-[var(--nx-text-muted)]">
              {health.compute.memory_used_gb} / {health.compute.memory_total_gb} GB
            </p>
          </div>
          <div className="nx-card p-5">
            <HardDrive className="h-5 w-5 text-[#FFBE55]" />
            <p className="mt-3 text-xs text-[var(--nx-text-secondary)]">Disk Space</p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#FFBE55]">
              {health.compute.disk_percent}%
            </p>
            <p className="text-[11px] text-[var(--nx-text-muted)]">
              {health.compute.disk_free_gb} GB free
            </p>
          </div>
          <div className="nx-card p-5">
            <Database className="h-5 w-5 text-[#35E6A5]" />
            <p className="mt-3 text-xs text-[var(--nx-text-secondary)]">Database & Model</p>
            <p className="mt-1 font-mono text-lg font-bold uppercase text-[#35E6A5]">
              {health.database.dialect}
            </p>
            <p className="text-[11px] text-[var(--nx-text-muted)]">
              {health.model.name} ({health.model.device.toUpperCase()})
            </p>
          </div>

          <div className="nx-card p-5 md:col-span-2 lg:col-span-4">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-secondary)]">
              Live Runtime Telemetry
            </h3>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              {[
                ['Uptime', `${Math.round(health.runtime.uptime_seconds)}s`],
                ['Total API Requests', String(health.runtime.total_requests)],
                ['API 5xx Errors', String(health.runtime.api_errors)],
                ['Active WebSockets', String(health.runtime.active_websockets)],
                ['Active Video Jobs', String(health.runtime.active_jobs)],
                ['Redis Configured', health.redis.configured ? (health.redis.connected ? 'Connected' : 'Down') : 'Optional (Not set)'],
                ['FFmpeg H.264', health.runtime.ffmpeg_available ? 'Ready' : 'Fallback'],
                ['OpenCV / PyTorch', `${health.runtime.opencv_version} / ${health.runtime.torch_version ?? '-'}`],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between rounded-lg border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)]/55 px-3 py-2">
                  <span className="text-[var(--nx-text-secondary)]">{k}</span>
                  <span className="font-mono text-[var(--nx-text)]">{v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};
