import React from 'react';
import { AlertTriangle, CheckCircle2, Info, RotateCcw } from 'lucide-react';
import { useApp } from '../state/AppContext';

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="no-print mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)]">{title}</h1>
      {subtitle && <p className="mt-1 text-base text-[var(--ink-secondary)]">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div
    className={`rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)] ${className}`}
  >
    {children}
  </div>
);

export const StatCard: React.FC<{
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'primary' | 'in' | 'due';
  icon?: React.ReactNode;
}> = ({ label, value, hint, tone = 'default', icon }) => {
  const valueColor = {
    default: 'text-[var(--ink-primary)]',
    primary: 'text-[var(--accent-primary)]',
    in: 'text-[var(--accent-in)]',
    due: 'text-[var(--accent-due)]',
  }[tone];

  const iconBg = {
    default: 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]',
    primary: 'bg-[var(--accent-soft)] text-[var(--accent-primary)]',
    in: 'bg-[var(--accent-in-soft)] text-[var(--accent-in)]',
    due: 'bg-[var(--accent-due-soft)] text-[var(--accent-due)]',
  }[tone];

  return (
    <div className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)]">
      <div className="flex items-start justify-between gap-3">
        <span className="text-sm font-semibold text-[var(--ink-secondary)]">{label}</span>
        {icon && <span className={`rounded-lg p-2 ${iconBg}`}>{icon}</span>}
      </div>
      <div className={`tabular-nums mt-3 text-right text-3xl font-bold leading-none ${valueColor}`}>
        {value}
      </div>
      {hint && <div className="mt-2 text-right text-xs text-[var(--ink-muted)]">{hint}</div>}
    </div>
  );
};

export const Badge: React.FC<{
  children: React.ReactNode;
  tone?: 'neutral' | 'primary' | 'in' | 'due' | 'amber';
  className?: string;
}> = ({ children, tone = 'neutral', className = '' }) => {
  const cls = {
    neutral: 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--border-ledger)]',
    primary: 'bg-[var(--accent-soft)] text-[var(--accent-primary)] border-[var(--accent-border)]',
    in: 'bg-[var(--accent-in-soft)] text-[var(--accent-in)] border-[var(--accent-in-border)]',
    due: 'bg-[var(--accent-due-soft)] text-[var(--accent-due)] border-[var(--accent-due-border)]',
    amber: 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)] border-[var(--accent-amber-border)]',
  }[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold leading-none ${cls} ${className}`}
    >
      {children}
    </span>
  );
};

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'in';
    size?: 'sm' | 'md' | 'lg';
  }
> = ({ variant = 'secondary', size = 'md', className = '', type = 'button', ...rest }) => {
  const variants = {
    primary:
      'bg-[var(--accent-primary)] text-[var(--ink-on-accent)] border border-transparent hover:bg-[var(--accent-primary-hover)] disabled:opacity-45',
    secondary:
      'bg-[var(--bg-elevated)] text-[var(--ink-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] disabled:opacity-45',
    danger:
      'bg-[var(--accent-due-soft)] text-[var(--accent-due)] border border-[var(--accent-due-border)] hover:bg-[#FBD5D5] disabled:opacity-45',
    in: 'bg-[var(--accent-in-soft)] text-[var(--accent-in)] border border-[var(--accent-in-border)] hover:bg-[#D1F0D6] disabled:opacity-45',
    ghost:
      'bg-transparent text-[var(--ink-secondary)] border border-transparent hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-45',
  }[variant];

  const sizes = {
    sm: 'px-2.5 py-1.5 text-sm gap-1.5',
    md: 'px-4 py-2 text-base gap-2',
    lg: 'px-5 py-2.5 text-base gap-2',
  }[size];

  return (
    <button
      type={type}
      className={`inline-flex cursor-pointer items-center justify-center rounded-lg font-semibold transition disabled:cursor-not-allowed ${variants} ${sizes} ${className}`}
      {...rest}
    />
  );
};

export const EmptyState: React.FC<{
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
    <div className="text-base font-semibold text-[var(--ink-primary)]">{title}</div>
    {description && (
      <p className="mt-1 max-w-md text-sm text-[var(--ink-muted)]">{description}</p>
    )}
    {actionLabel && onAction && (
      <Button variant="primary" size="md" className="mt-4" onClick={onAction}>
        {actionLabel}
      </Button>
    )}
  </div>
);

export const ToastStack: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;
  return (
    <div className="no-print fixed bottom-20 right-4 z-50 flex max-w-sm flex-col gap-2 lg:bottom-5">
      {toasts.map((t) => {
        const style = {
          success: 'bg-[var(--accent-in-soft)] text-[var(--accent-in)] border-[var(--accent-in-border)]',
          warning: 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)] border-[var(--accent-amber-border)]',
          danger: 'bg-[var(--accent-due-soft)] text-[var(--accent-due)] border-[var(--accent-due-border)]',
          info: 'bg-[var(--bg-elevated)] text-[var(--ink-primary)] border-[var(--border-strong)]',
        }[t.tone];
        const Icon =
          t.tone === 'success' ? CheckCircle2 : t.tone === 'info' ? Info : AlertTriangle;
        return (
          <div
            key={t.id}
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-[var(--shadow-elevated)] ${style}`}
          >
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="flex cursor-pointer items-center gap-2 text-left"
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{t.text}</span>
            </button>
            {t.onUndo && (
              <button
                type="button"
                onClick={() => {
                  t.onUndo?.();
                  dismissToast(t.id);
                }}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-current/25 bg-white/70 px-2.5 py-1 text-xs font-bold hover:bg-white/95"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Undo
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
};
