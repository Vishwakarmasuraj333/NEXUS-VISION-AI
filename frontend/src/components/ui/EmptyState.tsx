import React from 'react';
import { Link } from 'react-router-dom';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  actionTo?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  actionTo,
  onAction,
}) => {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-bg-secondary)]/40 px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#00D9FF]/10 text-[#00D9FF] ring-1 ring-[#00D9FF]/25">
        {icon}
      </div>
      <h3 className="mt-4 text-sm font-semibold text-[var(--nx-text)]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--nx-text-secondary)]">
        {description}
      </p>
      {actionLabel && actionTo && (
        <Link to={actionTo} className="nx-btn-primary mt-5 px-4 py-2 text-xs">
          {actionLabel}
        </Link>
      )}
      {actionLabel && !actionTo && onAction && (
        <button type="button" onClick={onAction} className="nx-btn-primary mt-5 px-4 py-2 text-xs">
          {actionLabel}
        </button>
      )}
    </div>
  );
};
