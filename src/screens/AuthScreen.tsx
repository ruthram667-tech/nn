import React, { useState } from 'react';
import { Copy, Check, Eye, EyeOff, KeyRound, ShieldCheck, WifiOff } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { Button, Card } from '../components/ui';

export const AuthScreen: React.FC = () => {
  const { db, createOwnerAccount, login, resetOwnerPasswordWithRecovery } = useApp();
  const isFirstRun = db.users.length === 0;
  const hasExistingData =
    db.publications.length > 0 || db.parties.length > 0 || db.supplies.length > 0;

  // Create Agency state
  const [agencyName, setAgencyName] = useState(db.settings.agencyNameEn || '');
  const [ownerName, setOwnerName] = useState(db.settings.ownerName || '');
  const [phone, setPhone] = useState(db.settings.phone || '');
  const [address, setAddress] = useState(db.settings.address || '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Recovery flow state
  const [mode, setMode] = useState<'login' | 'recover'>('login');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Status state
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleCreateAgency = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!agencyName.trim()) return setError('Please enter your agency name.');
    if (!ownerName.trim()) return setError('Please enter the owner name.');
    if (username.trim().length < 3) return setError('Username must be at least 3 characters.');
    if (password.length < 4) return setError('Password must be at least 4 characters.');
    if (password !== confirmPassword) return setError('Passwords do not match.');

    setBusy(true);
    try {
      const res = await createOwnerAccount({
        agencyName: agencyName.trim(),
        ownerName: ownerName.trim(),
        phone: phone.trim(),
        address: address.trim(),
        username: username.trim(),
        password,
      });
      if (!res.ok) {
        setError(res.error ?? 'Could not create agency account.');
      } else if (res.recoveryCode) {
        setIssuedRecoveryCode(res.recoveryCode);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Enter both username and password.');
      return;
    }
    setBusy(true);
    try {
      const res = await login(username.trim(), password);
      if (!res.ok) {
        setError(res.error ?? 'Invalid username or password.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !recoveryInput.trim() || newPassword.length < 4) {
      setError('Enter username, recovery code, and a new password (4+ characters).');
      return;
    }
    setBusy(true);
    try {
      const res = await resetOwnerPasswordWithRecovery(
        username.trim(),
        recoveryInput.trim(),
        newPassword
      );
      if (!res.ok) {
        setError(res.error ?? 'Invalid recovery code.');
      } else {
        setMode('login');
        setPassword('');
        setRecoveryInput('');
        setNewPassword('');
      }
    } finally {
      setBusy(false);
    }
  };

  // One-time recovery code confirmation screen (shown right after Create Agency)
  if (issuedRecoveryCode) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-4">
        <Card className="w-full max-w-md p-6 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--accent-in-soft)] text-[var(--accent-in)]">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[var(--ink-primary)]">
                Save Your Recovery Code
              </h1>
              <p className="text-xs text-[var(--ink-muted)]">Shown once only — store safely offline</p>
            </div>
          </div>

          <p className="mt-4 text-sm text-[var(--ink-secondary)]">
            If you ever forget the owner password, use this code to reset it offline without losing any agency records.
          </p>

          <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-4 py-3.5">
            <span className="tabular-nums font-mono text-lg font-bold tracking-wider text-[var(--accent-primary)]">
              {issuedRecoveryCode}
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(issuedRecoveryCode).catch(() => undefined);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--accent-border)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-soft)]"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          <Button
            variant="primary"
            size="lg"
            className="mt-5 w-full"
            onClick={() => setIssuedRecoveryCode(null)}
          >
            I Saved This Code — Continue
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-4">
      <Card className="w-full max-w-lg overflow-hidden shadow-xl">
        <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-6 py-5 text-[var(--ink-primary)]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-lg font-extrabold text-[var(--ink-on-accent)]">
                N
              </div>
              <div>
                <h1 className="text-xl font-bold leading-tight">
                  {isFirstRun
                    ? 'Create your agency'
                    : mode === 'recover'
                    ? 'Reset Owner Password'
                    : db.settings.agencyNameEn || 'Newspaper Ledger'}
                </h1>
                <p className="text-xs text-[var(--ink-secondary)]">
                  {isFirstRun
                    ? hasExistingData
                      ? 'Your existing records will be kept intact'
                      : 'Offline Newspaper Agency Billing & Inventory'
                    : 'Sign in offline to continue'}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-primary)]">
              <WifiOff className="h-3 w-3 text-[var(--accent-in)]" />
              Offline
            </span>
          </div>
        </div>

        <div className="p-6">
          {error && (
            <div className="mb-4 rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--accent-due)]">
              {error}
            </div>
          )}

          {isFirstRun ? (
            <form onSubmit={handleCreateAgency} className="space-y-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                  Agency Name *
                  <input
                    type="text"
                    required
                    value={agencyName}
                    onChange={(e) => setAgencyName(e.target.value)}
                    placeholder="e.g. City News Agency"
                    className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
                  />
                </label>
                <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                  Owner Name *
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Your full name"
                    className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
                  />
                </label>
                <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                  Phone
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Phone number"
                    className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
                  />
                </label>
                <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                  Username *
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. owner"
                    className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
                  />
                </label>
              </div>

              <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                Address
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Shop address (optional)"
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                  Password *
                  <div className="relative mt-1">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="4+ characters"
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] py-2 pl-3 pr-10 text-base font-normal text-[var(--ink-primary)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="cursor-pointer absolute right-2 top-2.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    >
                      {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </div>
                </label>
                <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                  Confirm Password *
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
                  />
                </label>
              </div>

              <Button type="submit" variant="primary" size="lg" className="mt-2 w-full" disabled={busy}>
                {busy ? 'Creating Account...' : 'Create Agency & Owner Account'}
              </Button>
            </form>
          ) : mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                Username
                <input
                  type="text"
                  autoFocus
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username"
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-base font-normal text-[var(--ink-primary)]"
                />
              </label>

              <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                Password
                <div className="relative mt-1">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] py-2.5 pl-3.5 pr-11 text-base font-normal text-[var(--ink-primary)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="cursor-pointer absolute right-2.5 top-3 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </label>

              <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
                {busy ? 'Signing in...' : 'Sign In'}
              </Button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('recover');
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-[var(--accent-primary)] hover:underline"
                >
                  <KeyRound className="h-4 w-4" />
                  Forgot password? Use recovery code
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleRecovery} className="space-y-4">
              <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                Owner Username
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="owner"
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal"
                />
              </label>
              <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                One-Time Recovery Code
                <input
                  type="text"
                  value={recoveryInput}
                  onChange={(e) => setRecoveryInput(e.target.value)}
                  placeholder="XXXX-XXXX-XXXX-XXXX"
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-base uppercase"
                />
              </label>
              <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                New Password
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="4+ characters"
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base"
                />
              </label>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  className="flex-1"
                  onClick={() => {
                    setError('');
                    setMode('login');
                  }}
                >
                  Back
                </Button>
                <Button type="submit" variant="primary" className="flex-1" disabled={busy}>
                  {busy ? 'Resetting...' : 'Reset Password'}
                </Button>
              </div>
            </form>
          )}
        </div>
      </Card>
    </div>
  );
};
