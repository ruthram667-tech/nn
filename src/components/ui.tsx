import React from 'react';
import { AlertTriangle, CheckCircle2, Info, Lock } from 'lucide-react';
import { pickText } from '../i18n/strings';
import { useApp } from '../state/AppContext';

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="no-print mb-5 flex flex-col gap-3 border-b border-[var(--border-ledger)] pb-4 sm:flex-row sm:items-center sm:justify-between">
    <div>
      <h1 className="text-xl font-bold tracking-tight text-[var(--ink-primary)] sm:text-2xl">
        {title}
      </h1>
      {subtitle && (
        <p className="mt-1 text-sm text-[var(--ink-secondary)]">{subtitle}</p>
      )}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div
    className={`rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(23,32,38,0.04)] ${className}`}
  >
    {children}
  </div>
);

export const StatCard: React.FC<{
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'primary' | 'ochre' | 'danger' | 'success';
  icon?: React.ReactNode;
  onClick?: () => void;
}> = ({ label, value, hint, tone = 'default', icon, onClick }) => {
  const toneClass = {
    default: 'text-[var(--ink-primary)]',
    primary: 'text-[var(--accent-primary)]',
    ochre: 'text-[var(--accent-ochre)]',
    danger: 'text-[var(--accent-danger)]',
    success: 'text-[var(--accent-success)]',
  }[tone];

  const iconBg = {
    default: 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]',
    primary: 'bg-[var(--accent-soft)] text-[var(--accent-primary)]',
    ochre: 'bg-[var(--accent-ochre-soft)] text-[var(--accent-ochre)]',
    danger: 'bg-[var(--accent-danger-soft)] text-[var(--accent-danger)]',
    success: 'bg-[var(--accent-success-soft)] text-[var(--accent-success)]',
  }[tone];

  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-4 text-left shadow-[0_1px_2px_rgba(23,32,38,0.04)] transition ${
        onClick ? 'cursor-pointer hover:border-[var(--accent-primary)] hover:shadow-sm' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--ink-secondary)]">{label}</span>
        {icon && <span className={`rounded-lg p-1.5 ${iconBg}`}>{icon}</span>}
      </div>
      <div className={`tabular-nums mt-2 text-2xl font-bold leading-tight ${toneClass}`}>
        {value}
      </div>
      {hint && <div className="mt-1 text-xs text-[var(--ink-muted)]">{hint}</div>}
    </Wrapper>
  );
};

export const Badge: React.FC<{
  children: React.ReactNode;
  tone?: 'neutral' | 'primary' | 'ochre' | 'danger' | 'success';
  className?: string;
}> = ({ children, tone = 'neutral', className = '' }) => {
  const cls = {
    neutral: 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--border-ledger)]',
    primary: 'bg-[var(--accent-soft)] text-[var(--accent-primary)] border-[#bfd8d1]',
    ochre: 'bg-[var(--accent-ochre-soft)] text-[var(--accent-ochre)] border-[#edd29b]',
    danger: 'bg-[var(--accent-danger-soft)] text-[var(--accent-danger)] border-[#f3c4c0]',
    success: 'bg-[var(--accent-success-soft)] text-[var(--accent-success)] border-[#bddcc7]',
  }[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold leading-none ${cls} ${className}`}
    >
      {children}
    </span>
  );
};

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'ochre';
    size?: 'sm' | 'md' | 'lg';
  }
> = ({ variant = 'secondary', size = 'md', className = '', type = 'button', ...rest }) => {
  const variants = {
    primary:
      'bg-[var(--accent-primary)] text-white border border-transparent hover:bg-[var(--accent-primary-hover)] disabled:opacity-50',
    secondary:
      'bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] disabled:opacity-50',
    danger:
      'bg-[var(--accent-danger)] text-white border border-transparent hover:bg-[#911c13] disabled:opacity-50',
    ochre:
      'bg-[var(--accent-ochre-soft)] text-[var(--accent-ochre)] border border-[#e6c47f] hover:bg-[#fae9c8] disabled:opacity-50',
    ghost:
      'bg-transparent text-[var(--ink-secondary)] border border-transparent hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-50',
  }[variant];

  const sizes = {
    sm: 'px-2.5 py-1.5 text-xs gap-1.5',
    md: 'px-3.5 py-2 text-sm gap-2',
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

export const DayLockBanner: React.FC = () => {
  const { isDateLocked, selectedDate, unlockedDates, relockDate, requestUnlockModal, language } = useApp();
  const isUnlockedPast = unlockedDates.includes(selectedDate);
  if (!isDateLocked && !isUnlockedPast) return null;

  if (isDateLocked) {
    return (
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#edd29b] bg-[var(--accent-ochre-soft)] px-4 py-2.5 text-sm">
        <div className="flex items-center gap-2 font-medium text-[#7e4a05]">
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            {pickText(
              language,
              `${selectedDate} பழைய நாள் பூட்டப்பட்டுள்ளது. பார்வையிடலாம்; திருத்த PIN தேவை.`,
              `${selectedDate} is a locked past day. Read-only until unlocked with PIN.`
            )}
          </span>
        </div>
        <Button size="sm" variant="ochre" onClick={() => requestUnlockModal('date')}>
          <Lock className="h-3.5 w-3.5" />
          {pickText(language, 'PIN போட்டு திறக்க', 'Unlock with PIN')}
        </Button>
      </div>
    );
  }

  return (
    <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#bddcc7] bg-[var(--accent-success-soft)] px-4 py-2 text-sm">
      <div className="flex items-center gap-2 font-medium text-[var(--accent-success)]">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>
          {pickText(
            language,
            `${selectedDate} திருத்தத்திற்கு திறக்கப்பட்டுள்ளது. முடித்ததும் பூட்டவும்.`,
            `${selectedDate} is unlocked for editing. Re-lock when done.`
          )}
        </span>
      </div>
      <Button size="sm" variant="secondary" onClick={() => relockDate(selectedDate)}>
        <Lock className="h-3.5 w-3.5" />
        {pickText(language, 'மீண்டும் பூட்டு', 'Re-lock Day')}
      </Button>
    </div>
  );
};

export const ToastStack: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;
  return (
    <div className="no-print fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2">
      {toasts.map((t) => {
        const style = {
          success: 'bg-[#0e4d45] text-white border-[#0a3b35]',
          warning: 'bg-[#925708] text-white border-[#784705]',
          danger: 'bg-[#b42318] text-white border-[#911c13]',
          info: 'bg-[#1e293b] text-white border-[#0f172a]',
        }[t.tone];
        const Icon =
          t.tone === 'success' ? CheckCircle2 : t.tone === 'info' ? Info : AlertTriangle;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => dismissToast(t.id)}
            className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-4 py-2.5 text-left text-sm font-medium shadow-lg ${style}`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{t.text}</span>
          </button>
        );
      })}
    </div>
  );
};
