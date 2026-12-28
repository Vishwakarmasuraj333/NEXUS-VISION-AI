import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
  Camera,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FileBarChart,
  Film,
  History,
  Home,
  ImageIcon,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import { NexusLogo } from '../brand/NexusLogo';
import { useTheme } from '../../context/ThemeContext';
import { useSystem } from '../../context/SystemContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

export const DashboardLayout: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const { health, connected } = useSystem();
  const { user, logout, isAdmin, hasPermission } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true, show: true },
    { to: '/app/live', label: 'Live Detection', icon: Camera, end: false, show: hasPermission('detection:run') },
    { to: '/app/image', label: 'Image Studio', icon: ImageIcon, end: false, show: hasPermission('detection:run') },
    { to: '/app/video', label: 'Video Studio', icon: Film, end: false, show: hasPermission('detection:run') },
    { to: '/app/history', label: 'Detection History', icon: History, end: false, show: true },
    { to: '/app/analytics', label: 'Analytics', icon: BarChart3, end: false, show: true },
    { to: '/app/reports', label: 'Reports', icon: FileBarChart, end: false, show: true },
    { to: '/app/admin', label: 'Admin Console', icon: Shield, end: false, show: isAdmin },
    { to: '/app/settings', label: 'Settings', icon: Settings, end: false, show: true },
  ].filter((n) => n.show);

  const handleLogout = async () => {
    await logout();
    toast.info('Signed out', 'Your session has been revoked safely.');
    navigate('/login');
  };

  const modelBadge = !connected
    ? { label: 'Backend Offline', color: '#FF5D73' }
    : health?.model_loaded
    ? { label: `${health.model_name} · ${health.device.toUpperCase()}`, color: '#35E6A5' }
    : { label: 'Initializing...', color: '#FFBE55' };

  const renderNavLinks = (isCollapsed: boolean, onClick?: () => void) => (
    <nav className="flex flex-col gap-1 px-3" aria-label="Dashboard Navigation">
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onClick}
            title={isCollapsed ? item.label : undefined}
            className={({ isActive }) =>
              `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                isActive
                  ? 'bg-gradient-to-r from-[#00D9FF]/18 via-[#287BFF]/12 to-transparent text-[#00D9FF] ring-1 ring-[#00D9FF]/30'
                  : 'text-[var(--nx-text-secondary)] hover:bg-white/5 hover:text-[var(--nx-text)]'
              } ${isCollapsed ? 'justify-center px-2' : ''}`
            }
          >
            <Icon className="h-[18px] w-[18px] shrink-0" />
            {!isCollapsed && <span className="truncate">{item.label}</span>}
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-[var(--nx-bg)] text-[var(--nx-text)]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-[var(--nx-border)] bg-[var(--nx-sidebar)] transition-all duration-200 lg:flex ${
          collapsed ? 'w-[76px]' : 'w-64'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[var(--nx-border)] px-4">
          <Link to="/" className="overflow-hidden">
            <NexusLogo size={32} showWordmark={!collapsed} />
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden h-7 w-7 items-center justify-center rounded-lg border border-[var(--nx-border)] text-[var(--nx-text-muted)] transition hover:border-[#00D9FF]/40 hover:text-[#00D9FF] lg:flex"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-4">{renderNavLinks(collapsed)}</div>

        <div className="space-y-1 border-t border-[var(--nx-border)] p-3">
          {!collapsed && user && (
            <div className="mb-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)]/70 p-2.5">
              <p className="truncate text-xs font-semibold text-[var(--nx-text)]">{user.full_name}</p>
              <p className="truncate font-mono text-[10px] text-[#00D9FF]">
                {user.roles.join(', ')}
              </p>
            </div>
          )}
          <Link
            to="/"
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--nx-text-secondary)] hover:bg-white/5 hover:text-[#00D9FF] ${
              collapsed ? 'justify-center px-2' : ''
            }`}
          >
            <Home className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Homepage</span>}
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--nx-text-secondary)] hover:bg-[#FF5D73]/12 hover:text-[#FF5D73] ${
              collapsed ? 'justify-center px-2' : ''
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-[#030811]/75 backdrop-blur-sm lg:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="flex h-full w-68 max-w-[82vw] flex-col border-r border-[var(--nx-border)] bg-[var(--nx-sidebar)]"
            >
              <div className="flex h-16 items-center justify-between border-b border-[var(--nx-border)] px-4">
                <Link to="/" onClick={() => setMobileOpen(false)}>
                  <NexusLogo size={32} />
                </Link>
                <button
                  type="button"
                  aria-label="Close navigation"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg p-1.5 text-[var(--nx-text-secondary)] hover:bg-white/10"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto py-4">
                {renderNavLinks(false, () => setMobileOpen(false))}
              </div>
              <div className="space-y-2 border-t border-[var(--nx-border)] p-4">
                {user && (
                  <div>
                    <p className="truncate text-xs font-semibold">{user.full_name}</p>
                    <p className="font-mono text-[10px] text-[#00D9FF]">{user.roles.join(', ')}</p>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-[#FF5D73] hover:bg-[#FF5D73]/10"
                >
                  <LogOut className="h-4 w-4" /> Sign Out
                </button>
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[var(--nx-border)] bg-[var(--nx-bg)]/85 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--nx-border)] text-[var(--nx-text-secondary)] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="lg:hidden">
              <NexusLogo size={26} />
            </div>
            <div className="hidden items-center gap-2 md:flex">
              <StatusPill
                color={connected ? '#35E6A5' : '#FF5D73'}
                label={connected ? 'System Online' : 'Offline'}
                pulse={connected}
              />
              <StatusPill
                color={modelBadge.color}
                label={modelBadge.label}
                icon={<Cpu className="h-3 w-3" />}
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--nx-border)] text-[var(--nx-text-secondary)] transition hover:border-[#00D9FF]/45 hover:text-[#00D9FF]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {hasPermission('detection:run') && (
              <Link to="/app/live" className="nx-btn-primary hidden px-3.5 py-2 text-xs sm:inline-flex">
                <Camera className="h-3.5 w-3.5" /> Live Scan
              </Link>
            )}
          </div>
        </header>

        {!connected && (
          <div className="border-b border-[#FF5D73]/30 bg-[#FF5D73]/10 px-4 py-2 text-center text-xs text-[#ffb0bb]">
            Unable to reach the FastAPI YOLOv8 backend.
          </div>
        )}

        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl min-w-0">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};

const StatusPill: React.FC<{
  color: string;
  label: string;
  pulse?: boolean;
  icon?: React.ReactNode;
}> = ({ color, label, pulse, icon }) => (
  <span
    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-medium"
    style={{ borderColor: `${color}40`, backgroundColor: `${color}14`, color }}
  >
    {icon ?? (
      <span className="relative flex h-2 w-2">
        {pulse && (
          <span
            style={{ backgroundColor: color }}
            className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60"
          />
        )}
        <span style={{ backgroundColor: color }} className="relative inline-flex h-2 w-2 rounded-full" />
      </span>
    )}
    <span className="max-w-[180px] truncate">{label}</span>
  </span>
);
