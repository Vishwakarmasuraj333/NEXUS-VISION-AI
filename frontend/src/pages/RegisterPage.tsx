import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Lock, Mail, User } from 'lucide-react';
import { NexusLogo } from '../components/brand/NexusLogo';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export const RegisterPage: React.FC = () => {
  const { register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (!email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      setError('Password must be at least 8 characters with letters and numbers.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await register(email.trim(), fullName.trim(), password);
      toast.success('Account Created', 'Welcome to NEXUS VISION AI!');
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--nx-bg)] px-4 py-12 nx-grid-bg">
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="w-full max-w-md"
      >
        <div className="mb-8 flex flex-col items-center text-center">
          <Link to="/">
            <NexusLogo size={42} animated />
          </Link>
          <h1
            className="mt-5 text-2xl font-bold tracking-tight text-[var(--nx-text)]"
            style={{ fontFamily: "'Space Grotesk', sans-serif" }}
          >
            Create your operator account
          </h1>
          <p className="mt-1.5 text-sm text-[var(--nx-text-secondary)]">
            Run real-time YOLOv8 detection, process videos, and export reports.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="nx-glow-border space-y-4 p-6 sm:p-8" noValidate>
          {error && (
            <div role="alert" className="rounded-xl border border-[#FF5D73]/40 bg-[#FF5D73]/12 px-4 py-3 text-xs text-[#ffb0bb]">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="reg-name" className="mb-1.5 block text-xs font-medium text-[var(--nx-text-secondary)]">
              Full Name
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nx-text-muted)]" />
              <input
                id="reg-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Alex Rivera"
                className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] py-2.5 pl-10 pr-3 text-sm text-[var(--nx-text)] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-email" className="mb-1.5 block text-xs font-medium text-[var(--nx-text-secondary)]">
              Email Address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nx-text-muted)]" />
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="alex@company.com"
                className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] py-2.5 pl-10 pr-3 text-sm text-[var(--nx-text)] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-password" className="mb-1.5 block text-xs font-medium text-[var(--nx-text-secondary)]">
              Password (8+ chars, letters & numbers)
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nx-text-muted)]" />
              <input
                id="reg-password"
                type="password"
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create strong password"
                className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] py-2.5 pl-10 pr-3 text-sm text-[var(--nx-text)] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-confirm" className="mb-1.5 block text-xs font-medium text-[var(--nx-text-secondary)]">
              Confirm Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nx-text-muted)]" />
              <input
                id="reg-confirm"
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Repeat password"
                className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] py-2.5 pl-10 pr-3 text-sm text-[var(--nx-text)] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>
          </div>

          <button type="submit" disabled={submitting} className="nx-btn-primary w-full py-2.5 text-sm">
            {submitting ? 'Creating Account...' : 'Create Account'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-[var(--nx-text-secondary)]">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[#00D9FF] hover:underline">
            Sign in
          </Link>
        </p>
      </motion.div>
    </div>
  );
};
