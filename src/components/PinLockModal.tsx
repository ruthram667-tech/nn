import React, { useState } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import { DEFAULT_DEMO_PIN, hashPinSync } from '../domain/seed';
import { pickText } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { Button } from './ui';

export const PinModal: React.FC = () => {
  const {
    isAppLocked,
    pinModalMode,
    closePinModal,
    unlockAppWithPin,
    unlockDateWithPin,
    selectedDate,
    language,
    db,
  } = useApp();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const visible = isAppLocked || pinModalMode !== null;
  if (!visible) return null;

  const isDefaultPinActive = db.settings.pinHash === hashPinSync(DEFAULT_DEMO_PIN);
  const mode = isAppLocked ? 'app' : pinModalMode;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ok =
      mode === 'app'
        ? unlockAppWithPin(pin)
        : unlockDateWithPin(selectedDate, pin);
    if (!ok) {
      setError(
        pickText(
          language,
          'தவறான PIN. மீண்டும் முயற்சிக்கவும்.',
          'Incorrect PIN. Please try again.'
        )
      );
      setPin('');
    } else {
      setError('');
      setPin('');
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#172026]/55 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-6 shadow-2xl">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)]">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[var(--ink-primary)]">
                {mode === 'app'
                  ? pickText(language, 'உள்ளூர் PIN நுழைவு', 'Local PIN Login')
                  : pickText(language, 'பழைய நாளை திறக்க', 'Unlock Past Day')}
              </h2>
              <p className="text-xs text-[var(--ink-secondary)]">
                {mode === 'app'
                  ? pickText(language, db.settings.agencyNameTa, db.settings.agencyNameEn)
                  : selectedDate}
              </p>
            </div>
          </div>
          {!isAppLocked && (
            <button
              type="button"
              onClick={closePinModal}
              className="rounded-lg p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-[var(--ink-primary)]">
              {pickText(language, 'PIN எண்ணை உள்ளிடவும்', 'Enter PIN')}
            </label>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={8}
              value={pin}
              onChange={(e) => {
                setPin(e.target.value.replace(/\D/g, ''));
                setError('');
              }}
              placeholder="••••"
              className="tabular-nums w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 py-3 text-center text-2xl font-bold tracking-[0.4em]"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-[#f3c4c0] bg-[var(--accent-danger-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent-danger)]">
              {error}
            </div>
          )}

          {isDefaultPinActive && (
            <div className="flex items-start gap-2 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--ink-secondary)]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
              <span>
                {pickText(
                  language,
                  'மாதிரி PIN: 1234 (அமைப்புகள் பக்கத்தில் எப்போது வேண்டுமானாலும் மாற்றலாம்).',
                  'Demo PIN: 1234 (you can change it anytime in Settings).'
                )}
              </span>
            </div>
          )}

          <div className="flex gap-2">
            {!isAppLocked && (
              <Button variant="secondary" className="flex-1" onClick={closePinModal}>
                {pickText(language, 'ரத்து', 'Cancel')}
              </Button>
            )}
            <Button type="submit" variant="primary" className="flex-1" size="lg">
              {pickText(language, 'திறக்க', 'Unlock')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
