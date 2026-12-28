import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { KeyRound, Mail } from 'lucide-react';
import { NexusLogo } from '../components/brand/NexusLogo';
import { api } from '../lib/api';
import { useToast } from '../context/ToastContext';

export const ForgotPasswordPage: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.forgotPassword(email.trim());
      setMessage(res.message);
      if (res.dev_reset_token) {
        setToken(res.dev_reset_token);
        setStep('reset');
        toast.info('Dev Reset Token Generated', 'Reset token prefilled for local development.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.resetPassword(token.trim(), newPassword);
      toast.success('Password Updated', res.message);
      navigate('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--nx-bg)] px-4 py-12 nx-grid-bg">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md"
      >
        <div className="mb-8 flex flex-col items-center text-center">
          <Link to="/">
            <NexusLogo size={40} />
          </Link>
          <h1
            className="mt-5 text-2xl font-bold text-[var(--nx-text)]"
            style={{ fontFamily: "'Space Grotesk', sans-serif" }}
          >
            {step === 'request' ? 'Reset your password' : 'Set a new password'}
          </h1>
          <p className="mt-1.5 text-xs text-[var(--nx-text-secondary)]">
            Single-use expiring reset tokens stored securely as SHA-256 hashes.
          </p>
        </div>

        {step === 'request' ? (
          <form onSubmit={handleRequest} className="nx-glow-border space-y-4 p-6 sm:p-8">
            {message && (
              <div className="rounded-xl border border-[#35E6A5]/35 bg-[#35E6A5]/10 px-4 py-3 text-xs text-[#35E6A5]">
                {message}
              </div>
            )}
            {error && (
              <div className="rounded-xl border border-[#FF5D73]/40 bg-[#FF5D73]/12 px-4 py-3 text-xs text-[#ffb0bb]">
                {error}
              </div>
            )}
            <div>
              <label htmlFor="fp-email" className="mb-1.5 block text-xs font-medium text-[var(--nx-text-secondary)]">
                Account Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nx-text-muted)]" />
                <input
                  id="fp-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] py-2.5 pl-10 pr-3 text-sm text-[var(--nx-text)] focus:border-[#00D9FF]/60 focus:outline-none"
                />
              </div>
            </div>
            <button type="submit" disabled={busy} className="nx-btn-primary w-full py-2.5 text-sm">
              {busy ? 'Submitting...' : 'Request Reset Token'}
            </button>
            <button
              type="button"
              onClick={() => setStep('reset')}
              className="w-full text-center text-xs text-[var(--nx-text-secondary)] hover:text-[#00D9FF]"
            >
              Already have a reset token? Enter it here
            </button>
          </form>
        ) : (
          <form onSubmit={handleReset} className="nx-glow-border space-y-4 p-6 sm:p-8">
            {error && (
              <div className="rounded-xl border border-[#FF5D73]/40 bg-[#FF5D73]/12 px-4 py-3 text-xs text-[#ffb0bb]">
                {error}
              </div>
            )}
            <div>
              <label htmlFor="rp-token" className="mb-1.5 block text-xs font-medium text-[var(--nx-text-secondary)]">
                Reset Token
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nx-text-muted)]" />
                <input
                  id="rp-token"
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] py-2.5 pl-10 pr-3 font-mono text-xs text-[var(--nx-text)] focus:border-[#00D9FF]/60 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label htmlFor="rp-pass" className="mb-1.5 block text-xs font-medium text-[var(--nx-text-secondary)]">
                New Password
              </label>
              <input
                id="rp-pass"
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="8+ chars, letters & numbers"
                className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)] px-3 py-2.5 text-sm text-[var(--nx-text)] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>
            <button type="submit" disabled={busy} className="nx-btn-primary w-full py-2.5 text-sm">
              {busy ? 'Resetting...' : 'Update Password'}
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-xs text-[var(--nx-text-secondary)]">
          <Link to="/login" className="text-[#00D9FF] hover:underline">
            ← Back to sign in
          </Link>
        </p>
      </motion.div>
    </div>
  );
};
