import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  LogOut,
  RefreshCw,
  ShieldAlert,
  UserPlus,
  X,
} from 'lucide-react';
import {
  buildConflictFieldDiffs,
  canRetryConflictWithLocalValue,
} from '../db/cloudSyncHelpers';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card } from './ui';

const TABLE_LABELS: Readonly<Record<string, string>> = {
  parties: 'Customer',
  publications: 'Newspaper',
  rateRules: 'Rate Rule',
  employees: 'Employee',
  employeeSupplies: 'Employee Supply',
  employeeReturns: 'Employee Return',
  attendance: 'Attendance',
  salaryAdvances: 'Salary Advance',
  extras: 'Extra Charge',
  skippedDeliveries: 'Skipped Delivery',
  purchases: 'Purchase Entry',
  supplies: 'Legacy Supply',
  returns: 'Legacy Return',
  payments: 'Payment',
  cashHeads: 'Cash Head',
  cashEntries: 'Cash Entry',
  settings: 'Settings',
};

export const CloudSyncPanel: React.FC<{
  showStaffCreateForm?: boolean;
}> = ({ showStaffCreateForm = false }) => {
  const {
    cloudConfigured,
    cloudSession,
    isOwner,
    headerSyncState,
    pendingOutboxCount,
    conflictOutboxItems,
    lastSyncedAt,
    lastSyncError,
    syncNow,
    logout,
    keepServerForConflict,
    retryLocalForConflict,
    dismissForbiddenItem,
    createCloudStaffAccount,
  } = useApp();

  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffError, setStaffError] = useState('');
  const [staffSuccess, setStaffSuccess] = useState('');
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const handleSignOut = () => {
    if (pendingOutboxCount > 0) {
      const ok = window.confirm(
        `You have ${pendingOutboxCount} unsynced change(s) stored safely on this device. Signing out will NOT erase local data, but pending changes will wait until you sign back in. Sign out now?`
      );
      if (!ok) return;
    }
    logout();
  };

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--accent-primary)]">
              {cloudSession ? <Cloud className="h-5 w-5" /> : <CloudOff className="h-5 w-5" />}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-[var(--ink-primary)]">
                  {cloudSession ? 'Cloud Connected' : 'Offline-Only'}
                </h2>
                <Badge tone={cloudSession ? 'in' : 'neutral'}>
                  {cloudSession ? 'Supabase Sync' : cloudConfigured ? 'Not Signed In' : 'Offline Mode'}
                </Badge>
                {cloudSession && (
                  <Badge tone={cloudSession.role === 'owner' ? 'primary' : 'neutral'}>
                    {cloudSession.role === 'owner' ? 'Owner' : 'Staff'}
                  </Badge>
                )}
              </div>
              {cloudSession ? (
                <div className="mt-1 space-y-0.5 text-sm text-[var(--ink-secondary)]">
                  <div>
                    Account: <strong className="text-[var(--ink-primary)]">{cloudSession.email}</strong>
                  </div>
                  <div>
                    Agency:{' '}
                    <strong className="text-[var(--ink-primary)]">
                      {cloudSession.agencyName || cloudSession.agencyId}
                    </strong>
                  </div>
                  <div className="text-xs text-[var(--ink-muted)]">
                    Last synced:{' '}
                    {lastSyncedAt
                      ? new Date(lastSyncedAt).toLocaleString('en-IN')
                      : 'Not synced yet this session'}
                    {' • '}Pending queue: {pendingOutboxCount}
                  </div>
                </div>
              ) : (
                <p className="mt-1 text-sm text-[var(--ink-secondary)]">
                  {cloudConfigured
                    ? 'Sign in with your Cloud account to sync across devices. All local records stay safe offline.'
                    : 'Cloud sync environment variables are not configured. This app runs 100% offline with local IndexedDB storage.'}
                </p>
              )}
            </div>
          </div>

          {cloudSession && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                disabled={headerSyncState === 'syncing'}
                onClick={() => void syncNow({ ignoreBackoff: true })}
              >
                <RefreshCw
                  className={`h-4 w-4 ${headerSyncState === 'syncing' ? 'animate-spin' : ''}`}
                />
                {headerSyncState === 'syncing' ? 'Syncing...' : 'Sync Now'}
              </Button>
              <Button variant="secondary" size="sm" onClick={handleSignOut}>
                <LogOut className="h-4 w-4" />
                Sign Out
              </Button>
            </div>
          )}
        </div>

        {cloudSession && lastSyncError && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-3.5 py-2.5 text-sm text-[var(--accent-due)]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{lastSyncError}</span>
          </div>
        )}
      </Card>

      {/* Conflict & Forbidden Review Panel */}
      {conflictOutboxItems.length > 0 && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] px-4 py-3 text-sm font-bold text-[var(--accent-amber)]">
            <span className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4" />
              Conflict &amp; Blocked Review ({conflictOutboxItems.length})
            </span>
          </div>
          <div className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
            {conflictOutboxItems.map((item) => {
              const isForbidden = item.status === 'forbidden';
              const canRetry = canRetryConflictWithLocalValue(item);
              const diffs = buildConflictFieldDiffs(item);
              const busy = actionBusyId === item.id;
              return (
                <div key={item.id} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[var(--ink-primary)]">
                        {TABLE_LABELS[item.table] ?? item.table}
                      </span>
                      <span className="font-mono text-xs text-[var(--ink-muted)]">
                        {item.recordId}
                      </span>
                      <Badge tone={isForbidden ? 'due' : 'amber'}>
                        {isForbidden ? 'Blocked (403)' : 'Conflict'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {!isForbidden && item.serverSnapshot && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={async () => {
                            setActionBusyId(item.id);
                            try {
                              await keepServerForConflict(item);
                            } finally {
                              setActionBusyId(null);
                            }
                          }}
                        >
                          Keep Server
                        </Button>
                      )}
                      {canRetry && (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busy}
                          onClick={async () => {
                            setActionBusyId(item.id);
                            try {
                              await retryLocalForConflict(item);
                            } finally {
                              setActionBusyId(null);
                            }
                          }}
                        >
                          Retry with My Value
                        </Button>
                      )}
                      {isForbidden && (
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busy}
                          onClick={async () => {
                            setActionBusyId(item.id);
                            try {
                              await dismissForbiddenItem(item.id);
                            } finally {
                              setActionBusyId(null);
                            }
                          }}
                        >
                          Dismiss
                        </Button>
                      )}
                    </div>
                  </div>

                  {item.lastError && (
                    <div className="text-xs text-[var(--ink-secondary)]">{item.lastError}</div>
                  )}

                  {diffs.length > 0 && (
                    <div className="overflow-x-auto rounded-lg border border-[var(--border-ledger)]">
                      <table className="w-full text-xs">
                        <thead className="bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                          <tr>
                            <th className="px-3 py-1.5 text-left font-semibold">Field</th>
                            <th className="px-3 py-1.5 text-left font-semibold">Local Value</th>
                            <th className="px-3 py-1.5 text-left font-semibold">Server Value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-app)]">
                          {diffs.map((d) => (
                            <tr key={d.field}>
                              <td className="px-3 py-1.5 font-semibold text-[var(--ink-primary)]">
                                {d.label}
                              </td>
                              <td className="px-3 py-1.5 text-[var(--accent-amber)]">
                                {d.localValue}
                              </td>
                              <td className="px-3 py-1.5 text-[var(--accent-in)]">
                                {d.serverValue}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {cloudSession && conflictOutboxItems.length === 0 && (
        <Card className="flex items-center gap-2.5 p-4 text-sm text-[var(--accent-in)]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>No sync conflicts or blocked entries.</span>
        </Card>
      )}

      {/* Owner-Only Cloud Staff Creation Form (strictly hidden for Staff) */}
      {showStaffCreateForm && isOwner && cloudSession && (
        <Card className="p-5">
          <div className="mb-1 flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-[var(--accent-primary)]" />
            <h3 className="text-base font-bold text-[var(--ink-primary)]">
              Create Cloud Staff Account
            </h3>
          </div>
          <p className="mb-4 text-xs text-[var(--ink-secondary)]">
            Creates a Supabase login scoped strictly to your agency with Staff permissions (no Employees, Reports, Setup, Backup, or Customer Delete).
          </p>

          {staffError && (
            <div className="mb-3 rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-3 py-2 text-sm text-[var(--accent-due)]">
              {staffError}
            </div>
          )}
          {staffSuccess && (
            <div className="mb-3 rounded-lg border border-[var(--accent-in-border)] bg-[var(--accent-in-soft)] px-3 py-2 text-sm text-[var(--accent-in)]">
              {staffSuccess}
            </div>
          )}

          <form
            className="grid gap-3 sm:grid-cols-12"
            onSubmit={async (e) => {
              e.preventDefault();
              setStaffError('');
              setStaffSuccess('');
              setStaffBusy(true);
              try {
                const res = await createCloudStaffAccount({
                  displayName: staffName,
                  email: staffEmail,
                  phone: staffPhone,
                  password: staffPassword,
                });
                if (!res.ok) {
                  setStaffError(res.error ?? 'Failed to create cloud Staff account.');
                } else {
                  setStaffSuccess(`Created Staff account: ${res.email}`);
                  setStaffName('');
                  setStaffEmail('');
                  setStaffPhone('');
                  setStaffPassword('');
                }
              } finally {
                setStaffBusy(false);
              }
            }}
          >
            <input
              type="text"
              required
              placeholder="Staff name *"
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-primary)] sm:col-span-3"
            />
            <input
              type="email"
              required
              placeholder="Email *"
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-primary)] sm:col-span-3"
            />
            <input
              type="text"
              placeholder="Phone (optional)"
              value={staffPhone}
              onChange={(e) => setStaffPhone(e.target.value)}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-primary)] sm:col-span-2"
            />
            <input
              type="password"
              required
              minLength={6}
              placeholder="Password (6+)*"
              value={staffPassword}
              onChange={(e) => setStaffPassword(e.target.value)}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-primary)] sm:col-span-2"
            />
            <Button type="submit" variant="primary" size="sm" disabled={staffBusy} className="sm:col-span-2">
              {staffBusy ? 'Creating...' : 'Create Staff'}
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
};

export const CloudSyncModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-[#0F172A]/40" onClick={onClose} />
      <div className="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--border-ledger)] bg-[var(--bg-app)] p-5 shadow-[var(--shadow-elevated)]">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-[var(--ink-primary)]">Cloud Sync &amp; Conflicts</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sync panel"
            className="cursor-pointer rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <CloudSyncPanel showStaffCreateForm={false} />
      </div>
    </div>
  );
};
