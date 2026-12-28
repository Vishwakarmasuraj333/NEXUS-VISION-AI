import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Lock, Mail, ShieldCheck } from 'lucide-react';
import { NexusLogo } from '../components/brand/NexusLogo';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || '/app';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }
    setSubmitting(true);
    try {
      const user = await login(email.trim(), password);
      toast.success('Welcome back', `Signed in as ${user.full_name} (${user.roles.join(', ')})`);
      navigate(from, { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--nx-bg)] px-4 py-12 nx-grid-bg">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed left-1/2 top-1/4 h-[420px] w-[700px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(0,217,255,0.14),rgba(128,107,255,0.08)_50%,transparent_75%)] blur-3xl"
      />
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="relative w-full max-w-md"
      >
        <div className="mb-8 flex flex-col items-center text-center">
          <Link to="/">
            <NexusLogo size={42} animated />
          </Link>
          <h1
            className="mt-5 text-2xl font-bold tracking-tight text-[var(--nx-text)]"
            style={{ fontFamily: "'Space Grotesk', sans-serif" }}
          >
            Sign in to NEXUS Command Center
          </h1>
          <p className="mt-1.5 text-sm text-[var(--nx-text-secondary)]">
            Protected computer vision platform with RBAC & audit logging.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="nx-glow-border space-y-5 p-6 sm:p-8" noValidate>
          {error && (
            <div role="alert" className="rounded-xl border border-[#FF5D73]/40 bg-[#FF5D73]/12 px-4 py-3 text-xs text-[#ffb0bb]">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="login-email" className="mb-1.5 block text-xs font-medium text-[var(--nx-text-secondary)]">
              Work Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nx-text-muted)]" />
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@company.com"
                className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] py-2.5 pl-10 pr-3 text-sm text-[var(--nx-text)] placeholder:text-[var(--nx-text-muted)] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="login-password" className="text-xs font-medium text-[var(--nx-text-secondary)]">
                Password
              </label>
              <Link to="/forgot-password" className="text-xs text-[#00D9FF] hover:underline">
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nx-text-muted)]" />
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] py-2.5 pl-10 pr-3 text-sm text-[var(--nx-text)] placeholder:text-[var(--nx-text-muted)] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>
          </div>

          <button type="submit" disabled={submitting} className="nx-btn-primary w-full py-2.5 text-sm">
            {submitting ? 'Authenticating...' : 'Sign In'}
            <ArrowRight className="h-4 w-4" />
          </button>

          <div className="flex items-center justify-center gap-1.5 text-xs text-[var(--nx-text-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#35E6A5]" />
            Argon2id hashing · HttpOnly session cookies
          </div>
        </form>

        <p className="mt-6 text-center text-xs text-[var(--nx-text-secondary)]">
          New to NEXUS VISION AI?{' '}
          <Link to="/register" className="font-semibold text-[#00D9FF] hover:underline">
            Create an account
          </Link>
        </p>
      </motion.div>
    </div>
  );
};
