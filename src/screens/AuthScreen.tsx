import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  MailCheck,
  ShieldAlert,
  ShieldCheck,
  Upload,
  WifiOff,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { Button, Card } from '../components/ui';

type CloudAuthTab = 'signin' | 'signup' | 'forgot';

export const AuthScreen: React.FC = () => {
  const {
    db,
    cloudConfigured,
    pendingAgencySwitch,
    isPasswordRecovery,
    createOwnerAccount,
    login,
    resetOwnerPasswordWithRecovery,
    signInWithCloud,
    completeCloudAgencySetup,
    signUpWithCloud,
    confirmAgencyAttachLocal,
    confirmAgencyReplaceLocal,
    cancelPendingAgencySwitch,
    requestCloudPasswordReset,
    verifyCloudRecoveryOtp,
    completeCloudPasswordReset,
    downloadEmergencyJsonBackup,
  } = useApp();

  const isFirstRun = db.users.length === 0;
  const hasExistingData =
    db.publications.length > 0 || db.parties.length > 0 || db.supplies.length > 0;

  // Toggle between Cloud Auth and Local Offline Auth when Supabase is configured
  const [useOfflineMode, setUseOfflineMode] = useState(!cloudConfigured);
  const [cloudTab, setCloudTab] = useState<CloudAuthTab>('signin');

  // Shared local/cloud state
  const [agencyName, setAgencyName] = useState(db.settings.agencyNameEn || '');
  const [ownerName, setOwnerName] = useState(db.settings.ownerName || '');
  const [phone, setPhone] = useState(db.settings.phone || '');
  const [address, setAddress] = useState(db.settings.address || '');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Offline login/signup/recovery tab state (both Login & Sign Up visible upfront!)
  const [localMode, setLocalMode] = useState<'login' | 'signup' | 'recover'>(() =>
    db.users.length === 0 ? 'signup' : 'login'
  );
  const [existingDeviceAction, setExistingDeviceAction] = useState<
    'add_user' | 'add_owner' | 'fresh_agency'
  >('add_user');
  const [existingOwnerSecret, setExistingOwnerSecret] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Cloud forgot password / OTP / cross-device confirmed setup state
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [emailNotice, setEmailNotice] = useState('');
  const [needsAgencySetup, setNeedsAgencySetup] = useState(false);

  // Status state
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // ---------- 1. Agency Isolation Guard (Never silently merge two agencies) ----------
  if (pendingAgencySwitch) {
    const { session, reason } = pendingAgencySwitch;
    const isAttachLocal = reason === 'confirm_attach_local' && session.role === 'owner';

    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-4">
        <Card className="w-full max-w-lg overflow-hidden shadow-xl">
          <div className="border-b border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] px-6 py-4 text-[var(--accent-amber)]">
            <div className="flex items-center gap-3">
              <ShieldAlert className="h-6 w-6 shrink-0" />
              <div>
                <h1 className="text-lg font-bold">
                  {isAttachLocal
                    ? 'Existing Offline Data Detected'
                    : 'Different Cloud Agency Detected'}
                </h1>
                <p className="text-xs opacity-90">
                  Confirm how to handle the records currently saved on this device.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-4 p-6">
            <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-subtle)] p-4 text-sm text-[var(--ink-secondary)]">
              <div>
                Signing in as:{' '}
                <strong className="text-[var(--ink-primary)]">{session.agentName}</strong> (
                {session.role})
              </div>
              <div className="mt-1">
                Cloud Agency:{' '}
                <strong className="text-[var(--ink-primary)]">
                  {session.agencyName || session.agencyId}
                </strong>
              </div>
              <div className="mt-2 text-xs text-[var(--ink-muted)]">
                {isAttachLocal
                  ? `This device holds ${db.parties.length} customer(s), ${db.publications.length} newspaper(s), and ${db.payments.length} payment(s) not linked to any cloud agency yet.`
                  : 'This device already holds records from another agency. Agencies are never merged automatically.'}
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3.5">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                Step 1 — Safety Backup (Recommended)
              </div>
              <Button
                variant="secondary"
                className="w-full"
                onClick={downloadEmergencyJsonBackup}
              >
                <Download className="h-4 w-4" />
                Download JSON Backup of Local Data First
              </Button>
            </div>

            <div className="space-y-2.5">
              {isAttachLocal && (
                <Button
                  variant="primary"
                  size="lg"
                  className="w-full"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await confirmAgencyAttachLocal();
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <Upload className="h-4 w-4" />
                  Upload Existing Local Data to My New Cloud Agency
                </Button>
              )}

              <Button
                variant="danger"
                size="lg"
                className="w-full"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await confirmAgencyReplaceLocal();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <AlertTriangle className="h-4 w-4" />
                Replace Local View with Cloud Agency Data
              </Button>

              <Button
                variant="ghost"
                className="w-full"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await cancelPendingAgencySwitch();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Cancel — Keep Local Data Untouched
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  // ---------- 1B. Cross-Device Confirmed Owner Profile Setup ----------
  if (cloudConfigured && needsAgencySetup) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-4">
        <Card className="w-full max-w-md p-6 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)]">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[var(--ink-primary)]">
                Complete Agency Setup
              </h1>
              <p className="text-xs text-[var(--ink-muted)]">
                Finish creating your agency profile for this verified email.
              </p>
            </div>
          </div>

          {emailNotice && (
            <div className="mt-4 rounded-lg border border-[var(--accent-in-border)] bg-[var(--accent-in-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--accent-in)]">
              {emailNotice}
            </div>
          )}
          {error && (
            <div className="mt-4 rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--accent-due)]">
              {error}
            </div>
          )}

          <form
            className="mt-4 space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setError('');
              setBusy(true);
              try {
                const res = await completeCloudAgencySetup({
                  agentName: ownerName,
                  agencyName,
                  phone,
                  address,
                });
                if (!res.ok) setError(res.error ?? 'Could not finish agency setup.');
                else setNeedsAgencySetup(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
              Agent / Owner Name *
              <input
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
              />
            </label>
            <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
              Agency Name *
              <input
                type="text"
                required
                value={agencyName}
                onChange={(e) => setAgencyName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
              />
            </label>
            <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
              Phone *
              <input
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
              />
            </label>
            <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
              Address *
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
              />
            </label>
            <div className="flex gap-2 pt-1">
              <Button
                variant="secondary"
                className="flex-1"
                disabled={busy}
                onClick={() => {
                  setNeedsAgencySetup(false);
                  setError('');
                  setEmailNotice('');
                }}
              >
                Back
              </Button>
              <Button type="submit" variant="primary" className="flex-1" disabled={busy}>
                {busy ? 'Saving...' : 'Finish Setup'}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    );
  }

  // ---------- 2. Cloud Password Recovery (Set New Password) ----------
  if (cloudConfigured && isPasswordRecovery) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-4">
        <Card className="w-full max-w-md p-6 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[var(--ink-primary)]">Set New Password</h1>
              <p className="text-xs text-[var(--ink-muted)]">Choose a strong password (6+ chars)</p>
            </div>
          </div>

          {error && (
            <div className="mt-4 rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--accent-due)]">
              {error}
            </div>
          )}

          <form
            className="mt-4 space-y-3.5"
            onSubmit={async (e) => {
              e.preventDefault();
              setError('');
              if (newPassword.length < 6) {
                return setError('Password must be at least 6 characters.');
              }
              if (newPassword !== confirmPassword) {
                return setError('Passwords do not match.');
              }
              setBusy(true);
              try {
                const res = await completeCloudPasswordReset(newPassword);
                if (!res.ok) setError(res.error ?? 'Could not update password.');
                else {
                  setNewPassword('');
                  setConfirmPassword('');
                  setCloudTab('signin');
                }
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
              New Password *
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
              />
            </label>
            <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
              Confirm Password *
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
              />
            </label>
            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
              {busy ? 'Updating...' : 'Save New Password'}
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  // ---------- 3. Offline One-Time Recovery Code Confirmation ----------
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

  // ---------- Handlers ----------
  const handleCloudSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setEmailNotice('');
    setBusy(true);
    try {
      const res = await signInWithCloud(email, password);
      if (!res.ok) {
        if (res.needsAgencySetup) {
          setNeedsAgencySetup(true);
          setEmailNotice(res.error ?? '');
        } else if (res.needsEmailConfirmation) {
          setEmailNotice(res.error ?? '');
        } else {
          setError(res.error ?? 'Could not sign in.');
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCloudSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setEmailNotice('');
    if (!ownerName.trim()) return setError('Agent / Owner Name is required.');
    if (!agencyName.trim()) return setError('Agency Name is required.');
    if (!address.trim()) return setError('Address is required.');
    if (!phone.trim()) return setError('Phone number is required.');
    if (!email.trim().includes('@')) return setError('Enter a valid email address.');
    if (password.length < 6) return setError('Password must be at least 6 characters.');
    if (password !== confirmPassword) return setError('Passwords do not match.');

    setBusy(true);
    try {
      const res = await signUpWithCloud({
        agentName: ownerName.trim(),
        agencyName: agencyName.trim(),
        address: address.trim(),
        phone: phone.trim(),
        email: email.trim(),
        password,
      });
      if (!res.ok) {
        if (res.needsEmailConfirmation) {
          setEmailNotice(
            res.error ??
              'Confirmation link sent! Verify your email, then return here to Sign In.'
          );
          setCloudTab('signin');
        } else {
          setError(res.error ?? 'Could not create cloud agency.');
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCloudResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setEmailNotice('');
    setBusy(true);
    try {
      const res = await requestCloudPasswordReset(email);
      if (!res.ok) {
        setError(res.error ?? 'Could not send reset email.');
      } else {
        setOtpSent(true);
        setEmailNotice(
          'Password reset email sent. Open the link in your inbox, or enter the 6-digit recovery code below if configured.'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await verifyCloudRecoveryOtp(email, otpCode);
      if (!res.ok) setError(res.error ?? 'Invalid or expired code.');
    } finally {
      setBusy(false);
    }
  };

  const handleLocalCreateAgency = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const creatingAgency = isFirstRun || existingDeviceAction === 'fresh_agency';
    if (creatingAgency && !agencyName.trim()) return setError('Please enter your agency name.');
    if (!ownerName.trim()) return setError('Please enter your full name.');
    if (username.trim().length < 3) return setError('Username must be at least 3 characters.');
    if (password.length < 4) return setError('Password must be at least 4 characters.');
    if (password !== confirmPassword) return setError('Passwords do not match.');
    const hasActiveOwner = db.users.some((u) => u.role === 'owner' && u.active);
    if (!isFirstRun && existingDeviceAction === 'add_owner' && hasActiveOwner && !existingOwnerSecret.trim()) {
      return setError('Enter existing Owner password or recovery code.');
    }

    if (!isFirstRun && existingDeviceAction === 'fresh_agency') {
      const ok = window.confirm(
        'Starting a fresh empty agency will replace the previous local agency data on this device. Continue?'
      );
      if (!ok) return;
    }

    setBusy(true);
    try {
      const res = await createOwnerAccount({
        agencyName: agencyName.trim() || db.settings.agencyNameEn || 'My Agency',
        ownerName: ownerName.trim(),
        phone: phone.trim(),
        address: address.trim(),
        username: username.trim(),
        password,
        existingDeviceAction,
        existingOwnerSecret: existingOwnerSecret.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? 'Could not create account.');
      } else if (res.recoveryCode) {
        setIssuedRecoveryCode(res.recoveryCode);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLocalLogin = async (e: React.FormEvent) => {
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

  const handleLocalRecovery = async (e: React.FormEvent) => {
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
        setLocalMode('login');
        setPassword('');
        setRecoveryInput('');
        setNewPassword('');
      }
    } finally {
      setBusy(false);
    }
  };

  const showingCloud = cloudConfigured && !useOfflineMode;

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-4">
      <Card className="w-full max-w-lg overflow-hidden shadow-[var(--shadow-elevated)]">
        <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-surface)] px-6 py-5 text-[var(--ink-primary)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-sm font-extrabold tracking-tight text-[var(--ink-on-accent)] shadow-sm">
                UX
              </div>
              <div>
                <h1 className="text-xl font-bold leading-tight">
                  {showingCloud
                    ? cloudTab === 'signup'
                      ? 'Create Cloud Agency'
                      : cloudTab === 'forgot'
                      ? 'Reset Password'
                      : 'UnitaryX Invoice'
                    : localMode === 'signup'
                    ? 'Create Account'
                    : localMode === 'recover'
                    ? 'Reset Owner Password'
                    : 'UnitaryX Invoice'}
                </h1>
                <p className="text-xs text-[var(--ink-secondary)]">
                  {showingCloud
                    ? 'UnitaryX Invoice • Cloud sync with offline protection'
                    : localMode === 'signup'
                    ? hasExistingData
                      ? 'Your existing records will be kept intact'
                      : 'Fresh user? Create your agency account to begin'
                    : 'Sign in to UnitaryX Invoice'}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-primary)]">
              {showingCloud ? (
                <>
                  <Cloud className="h-3 w-3 text-[var(--accent-in)]" />
                  Cloud
                </>
              ) : (
                <>
                  <WifiOff className="h-3 w-3 text-[var(--accent-in)]" />
                  Offline
                </>
              )}
            </span>
          </div>

          {cloudConfigured && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setEmailNotice('');
                  setUseOfflineMode(false);
                }}
                className={`cursor-pointer rounded-lg border px-3 py-1 text-xs font-semibold transition ${
                  !useOfflineMode
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--ink-on-accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--ink-secondary)]'
                }`}
              >
                Cloud Account (Sync)
              </button>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setEmailNotice('');
                  setUseOfflineMode(true);
                }}
                className={`cursor-pointer rounded-lg border px-3 py-1 text-xs font-semibold transition ${
                  useOfflineMode
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--ink-on-accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--ink-secondary)]'
                }`}
              >
                Offline-Only Mode
              </button>
            </div>
          )}
        </div>

        <div className="p-6">
          {emailNotice && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-[var(--accent-in-border)] bg-[var(--accent-in-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--accent-in)]">
              <MailCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{emailNotice}</span>
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--accent-due)]">
              {error}
            </div>
          )}

          {showingCloud ? (
            <div>
              <div className="mb-4 grid grid-cols-3 gap-1.5 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-subtle)] p-1">
                {(
                  [
                    ['signin', 'Login (Old User)'],
                    ['signup', 'Sign Up (Fresh User)'],
                    ['forgot', 'Forgot'],
                  ] as Array<[CloudAuthTab, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setError('');
                      setCloudTab(id);
                    }}
                    className={`cursor-pointer rounded-md py-1.5 text-xs font-bold transition ${
                      cloudTab === id
                        ? 'bg-[var(--accent-primary)] text-[var(--ink-on-accent)]'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {cloudTab === 'signin' && (
                <form onSubmit={handleCloudSignIn} className="space-y-4">
                  <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                    Email
                    <input
                      type="email"
                      required
                      autoFocus
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@agency.com"
                      className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-base font-normal text-[var(--ink-primary)]"
                    />
                  </label>
                  <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                    Password
                    <div className="relative mt-1">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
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
                    {busy ? 'Signing in...' : 'Sign In with Cloud Sync'}
                  </Button>
                </form>
              )}

              {cloudTab === 'signup' && (
                <form onSubmit={handleCloudSignUp} className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                      Agent Name *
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
                      Phone *
                      <input
                        type="text"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="Mobile number"
                        className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
                      />
                    </label>
                    <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                      Email *
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="owner@agency.com"
                        className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
                      />
                    </label>
                  </div>
                  <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                    Address *
                    <input
                      type="text"
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Agency street address"
                      className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
                    />
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                      Password *
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="6+ characters"
                        className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
                      />
                    </label>
                    <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                      Confirm Password *
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repeat password"
                        className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
                      />
                    </label>
                  </div>
                  <Button type="submit" variant="primary" size="lg" className="mt-1 w-full" disabled={busy}>
                    {busy ? 'Creating Agency...' : 'Create Owner Cloud Agency'}
                  </Button>
                </form>
              )}

              {cloudTab === 'forgot' && (
                <div className="space-y-4">
                  <form onSubmit={handleCloudResetRequest} className="space-y-3">
                    <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                      Registered Email
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="owner@agency.com"
                        className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-base font-normal text-[var(--ink-primary)]"
                      />
                    </label>
                    <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
                      {busy ? 'Sending...' : otpSent ? 'Resend Reset Email' : 'Send Reset Email'}
                    </Button>
                  </form>

                  <form
                    onSubmit={handleVerifyOtp}
                    className="space-y-3 border-t border-[var(--border-ledger)] pt-4"
                  >
                    <div className="text-xs font-semibold text-[var(--ink-muted)]">
                      Optional — Verify 6-Digit Email OTP Code
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="123456"
                        className="tabular-nums flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-base tracking-widest text-[var(--ink-primary)]"
                      />
                      <Button type="submit" variant="secondary" disabled={busy || otpCode.length !== 6}>
                        Verify OTP
                      </Button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          ) : (
            <div>
              {localMode !== 'recover' && (
                <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-subtle)] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setLocalMode('login');
                    }}
                    className={`cursor-pointer rounded-md py-2 text-sm font-bold transition ${
                      localMode === 'login'
                        ? 'bg-[var(--accent-primary)] text-[var(--ink-on-accent)] shadow-sm'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    Login (Old User)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setLocalMode('signup');
                    }}
                    className={`cursor-pointer rounded-md py-2 text-sm font-bold transition ${
                      localMode === 'signup'
                        ? 'bg-[var(--accent-primary)] text-[var(--ink-on-accent)] shadow-sm'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    Sign Up (Fresh User)
                  </button>
                </div>
              )}

              {localMode === 'signup' ? (
                <form onSubmit={handleLocalCreateAgency} className="space-y-3.5">
                  {!isFirstRun && (
                    <div className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--ink-secondary)]">
                      <div className="mb-2 font-semibold text-[var(--ink-primary)]">
                        Existing account found on this device — select account type:
                      </div>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <button
                          type="button"
                          onClick={() => setExistingDeviceAction('add_user')}
                          className={`cursor-pointer rounded-md border px-2.5 py-1.5 text-left font-semibold transition ${
                            existingDeviceAction === 'add_user'
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                              : 'border-[var(--border-ledger)] bg-[var(--bg-surface)]'
                          }`}
                        >
                          Staff User (Daily Entry)
                        </button>
                        <button
                          type="button"
                          onClick={() => setExistingDeviceAction('add_owner')}
                          className={`cursor-pointer rounded-md border px-2.5 py-1.5 text-left font-semibold transition ${
                            existingDeviceAction === 'add_owner'
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                              : 'border-[var(--border-ledger)] bg-[var(--bg-surface)]'
                          }`}
                        >
                          Owner User (Full Access)
                        </button>
                        <button
                          type="button"
                          onClick={() => setExistingDeviceAction('fresh_agency')}
                          className={`cursor-pointer rounded-md border px-2.5 py-1.5 text-left font-semibold transition ${
                            existingDeviceAction === 'fresh_agency'
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                              : 'border-[var(--border-ledger)] bg-[var(--bg-surface)]'
                          }`}
                        >
                          Fresh Empty Setup (Owner)
                        </button>
                      </div>
                      <p className="mt-2 text-[11px] leading-snug text-[var(--ink-secondary)]">
                        {existingDeviceAction === 'add_user'
                          ? 'Staff role accesses Dashboard, Purchase, Supply Sheet, Customers, Parties, Returns, Supply Bill & Cash Book (Setup Wizard, Backup, Reports & Employees are hidden).'
                          : existingDeviceAction === 'add_owner'
                          ? 'Keeps all saved data and adds an Owner account with full access (requires existing Owner password or recovery code).'
                          : 'Starts a clean empty workspace with a new Owner account (Setup Wizard & Backup unlocked).'}
                      </p>
                      {existingDeviceAction === 'add_owner' &&
                        db.users.some((u) => u.role === 'owner' && u.active) && (
                          <label className="mt-2 block text-xs font-semibold text-[var(--ink-primary)]">
                            Existing Owner Password or Recovery Code *
                            <input
                              type="password"
                              required
                              value={existingOwnerSecret}
                              onChange={(e) => setExistingOwnerSecret(e.target.value)}
                              placeholder="Enter existing Owner password or recovery code"
                              className="mt-1 w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm font-normal text-[var(--ink-primary)]"
                            />
                          </label>
                        )}
                    </div>
                  )}
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(isFirstRun || existingDeviceAction === 'fresh_agency') && (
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
                    )}
                    <label className="block text-sm font-semibold text-[var(--ink-secondary)]">
                      {isFirstRun || existingDeviceAction === 'fresh_agency'
                        ? 'Owner Name *'
                        : 'Full Name *'}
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
                        placeholder="Enter username"
                        className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-normal text-[var(--ink-primary)]"
                      />
                    </label>
                  </div>

                  {(isFirstRun || existingDeviceAction === 'fresh_agency') && (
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
                  )}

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

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    className="mt-2 w-full"
                    disabled={busy}
                  >
                    {busy
                      ? 'Creating Account...'
                      : isFirstRun || existingDeviceAction === 'fresh_agency'
                        ? 'Create Agency & Sign Up'
                        : existingDeviceAction === 'add_owner'
                          ? 'Create Owner Account'
                          : 'Create Staff Account'}
                  </Button>
                  <div className="text-center text-sm text-[var(--ink-secondary)]">
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setLocalMode('login');
                      }}
                      className="cursor-pointer font-semibold text-[var(--accent-primary)] hover:underline"
                    >
                      Login here
                    </button>
                  </div>
                </form>
              ) : localMode === 'login' ? (
                <form onSubmit={handleLocalLogin} className="space-y-4">
                  {db.users.length > 0 && (
                    <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
                      <div className="mb-1.5 font-semibold text-[var(--ink-secondary)]">
                        Saved accounts on this device (click to fill username):
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {db.users
                          .filter((u) => u.active)
                          .map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => setUsername(u.username)}
                              className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                                username.trim().toLowerCase() === u.username.toLowerCase()
                                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                                  : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--accent-primary)]'
                              }`}
                            >
                              {u.username} ({u.role === 'owner' ? 'Owner' : 'Staff'})
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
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
                    {busy ? 'Signing in...' : 'Login'}
                  </Button>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setLocalMode('recover');
                      }}
                      className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-[var(--accent-primary)] hover:underline"
                    >
                      <KeyRound className="h-4 w-4" />
                      Forgot password?
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setLocalMode('signup');
                      }}
                      className="cursor-pointer font-semibold text-[var(--accent-primary)] hover:underline"
                    >
                      Fresh user? Sign Up
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleLocalRecovery} className="space-y-4">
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
                        setLocalMode('login');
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
          )}
        </div>
      </Card>
    </div>
  );
};
