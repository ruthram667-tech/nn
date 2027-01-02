import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Cloud,
  DatabaseBackup,
  Download,
  History,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  UserCog,
} from 'lucide-react';
import { getTodayISO, validateBackupPayload } from '../db/storage';
import { deduplicateBackups, deduplicateDatabase } from '../domain/deduplicate';
import { formatINR, rupeesToPaise } from '../domain/money';
import type {
  BillingCycle,
  CommissionScope,
  ExtraFrequency,
  ExtraTarget,
  ExtraType,
  PrinterMode,
  ReturnCreditBasis,
  ReturnMode,
} from '../domain/types';
import { STRINGS } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { downloadSnapshotJson } from '../utils/export';
import { Badge, Button, Card, PageHeader } from '../components/ui';
import { CloudSyncPanel } from '../components/CloudSyncPanel';

type SetupTab = 'backup' | 'sync' | 'extras' | 'users' | 'rules' | 'audit' | 'guide';

export const SettingsScreen: React.FC = () => {
  const {
    db,
    backups,
    updateSettings,
    upsertExtra,
    deleteExtra,
    createStaffUser,
    toggleUserActive,
    deleteUser,
    createManualBackup,
    restoreFromDatabase,
    removeDuplicateData,
    clearAllData,
    setActiveScreen,
    notify,
    conflictOutboxItems,
  } = useApp();

  const [tab, setTab] = useState<SetupTab>('backup');
  const [backupBusy, setBackupBusy] = useState(false);
  const [cashOpening, setCashOpening] = useState(
    String(db.settings.cashBookOpeningBalancePaise / 100)
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Extras state
  const [exName, setExName] = useState('');
  const [exAmount, setExAmount] = useState('');
  const [exType, setExType] = useState<ExtraType>('expense');
  const [exTarget, setExTarget] = useState<ExtraTarget>('cashbook');
  const [exFreq, setExFreq] = useState<ExtraFrequency>('monthly');
  const [exDate, setExDate] = useState(() => getTodayISO());
  const [exPartyId, setExPartyId] = useState('');

  // Staff user form state
  const [staffName, setStaffName] = useState('');
  const [staffUsername, setStaffUsername] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffError, setStaffError] = useState('');

  const duplicateCount =
    deduplicateDatabase(db).totalRemoved + deduplicateBackups(backups).removed;

  const runBackupAction = async (fn: () => Promise<unknown>) => {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      await fn();
    } finally {
      setBackupBusy(false);
    }
  };

  const handleFileRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const result = validateBackupPayload(json);
      if (!result.ok) {
        notify(result.error, 'danger');
        return;
      }
      if (!window.confirm(`Restore data from "${file.name}"? Current data will be saved as a safety snapshot first.`)) {
        return;
      }
      await runBackupAction(() => restoreFromDatabase(result.db, file.name));
    } catch {
      notify('Invalid JSON backup file.', 'danger');
    }
  };

  return (
    <div>
      <PageHeader
        title="Setup & Backup"
        subtitle="Manage backups, extras, staff accounts, agency settings, and audit log."
        actions={
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => setActiveScreen('setup')}>
              Open Setup Wizard
            </Button>
            {(
              [
                ['backup', DatabaseBackup, 'Backup'],
                ['sync', Cloud, conflictOutboxItems.length > 0 ? `Cloud Sync (${conflictOutboxItems.length})` : 'Cloud Sync'],
                ['extras', Sparkles, 'Extras'],
                ['users', UserCog, 'Staff Users'],
                ['rules', SlidersHorizontal, 'Preferences'],
                ['audit', History, 'Audit Log'],
                ['guide', BookOpen, 'Guide'],
              ] as Array<[SetupTab, typeof DatabaseBackup, string]>
            ).map(([id, Icon, label]) => (
              <Button
                key={id}
                size="sm"
                variant={tab === id ? 'primary' : 'secondary'}
                onClick={() => setTab(id)}
              >
                <Icon className="h-4 w-4" />
                {label}
              </Button>
            ))}
          </div>
        }
      />

      {tab === 'backup' && (
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="mb-2 text-lg font-bold">Backup & Restore (Offline JSON)</h2>
            <p className="mb-4 text-sm text-[var(--ink-secondary)]">
              Last manual backup:{' '}
              <strong>
                {db.settings.lastManualBackupDate
                  ? new Date(db.settings.lastManualBackupDate).toLocaleString('en-IN')
                  : 'Never'}
              </strong>
            </p>
            <div className="flex flex-wrap gap-2.5">
              <Button
                variant="primary"
                disabled={backupBusy}
                onClick={() => void runBackupAction(() => createManualBackup(true))}
              >
                <Download className="h-4 w-4" />
                Download Backup (JSON)
              </Button>
              <Button
                variant="secondary"
                disabled={backupBusy}
                onClick={() => void runBackupAction(() => createManualBackup(false))}
              >
                <DatabaseBackup className="h-4 w-4" />
                Save Local Snapshot
              </Button>
              <Button
                variant="secondary"
                disabled={backupBusy}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-4 w-4" />
                Restore from JSON
              </Button>
              <Button
                variant="secondary"
                disabled={backupBusy}
                onClick={() => void runBackupAction(removeDuplicateData)}
              >
                <Trash2 className="h-4 w-4" />
                Remove Duplicates ({duplicateCount})
              </Button>
              <Button
                variant="danger"
                disabled={backupBusy}
                onClick={() => {
                  if (
                    window.confirm(
                      'Permanently clear ALL ledger entries, newspapers, parties, employees, and backups? (Your owner login stays intact.)'
                    )
                  ) {
                    void runBackupAction(clearAllData);
                  }
                }}
              >
                <RotateCcw className="h-4 w-4" />
                Clear All Ledger Data
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleFileRestore}
              />
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3 text-sm font-bold">
              Local Snapshot History ({backups.length})
            </div>
            <div className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
              {backups.map((snap) => (
                <div key={snap.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <div>
                    <div className="font-semibold">{snap.label}</div>
                    <div className="text-xs text-[var(--ink-muted)]">
                      {new Date(snap.createdAt).toLocaleString('en-IN')} • {snap.reason}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => downloadSnapshotJson(snap)}>
                      <Download className="h-3.5 w-3.5" />
                      JSON
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={backupBusy}
                      onClick={() => {
                        if (window.confirm(`Restore snapshot "${snap.label}"?`)) {
                          void runBackupAction(() => restoreFromDatabase(snap.data, snap.label));
                        }
                      }}
                    >
                      Restore
                    </Button>
                  </div>
                </div>
              ))}
              {backups.length === 0 && (
                <div className="px-4 py-8 text-center text-sm text-[var(--ink-muted)]">
                  {STRINGS.noData}
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {tab === 'sync' && <CloudSyncPanel showStaffCreateForm={true} />}

      {tab === 'extras' && (
        <div className="space-y-4">
          <Card className="p-4">
            <h2 className="mb-3 text-base font-bold">Add Extra Charge or Expense</h2>
            <form
              className="grid gap-3 sm:grid-cols-12"
              onSubmit={(e) => {
                e.preventDefault();
                const paise = rupeesToPaise(exAmount);
                if (!exName.trim() || paise <= 0) return;
                upsertExtra({
                  id: `ext-${Date.now()}`,
                  name: exName.trim(),
                  amountPaise: paise,
                  type: exType,
                  target: exTarget,
                  frequency: exFreq,
                  date: exDate,
                  partyId: exTarget === 'bill' && exPartyId ? exPartyId : undefined,
                  active: true,
                });
                setExName('');
                setExAmount('');
                notify('Extra saved', 'success');
              }}
            >
              <input
                type="text"
                placeholder="Name (delivery charge, rent, fuel...)"
                value={exName}
                onChange={(e) => setExName(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-4"
              />
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Amount ₹"
                value={exAmount}
                onChange={(e) => setExAmount(e.target.value)}
                className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base font-bold sm:col-span-2"
              />
              <select
                value={exType}
                onChange={(e) => setExType(e.target.value as ExtraType)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-2"
              >
                <option value="income">Income</option>
                <option value="expense">Expense</option>
              </select>
              <select
                value={exTarget}
                onChange={(e) => setExTarget(e.target.value as ExtraTarget)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-2"
              >
                <option value="bill">On Bill</option>
                <option value="cashbook">Cash Book</option>
              </select>
              <select
                value={exFreq}
                onChange={(e) => setExFreq(e.target.value as ExtraFrequency)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-2"
              >
                <option value="one_time">One-time</option>
                <option value="monthly">Monthly</option>
              </select>
              <input
                type="date"
                value={exDate}
                onChange={(e) => setExDate(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-3"
              />
              {exTarget === 'bill' && (
                <select
                  value={exPartyId}
                  onChange={(e) => setExPartyId(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-4"
                >
                  <option value="">All Billable Customers</option>
                  {db.parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nameEn}
                    </option>
                  ))}
                </select>
              )}
              <Button type="submit" variant="primary" className="sm:col-span-3">
                <Plus className="h-4 w-4" />
                Add Extra
              </Button>
            </form>
          </Card>

          <Card className="overflow-hidden">
            {db.extras.length === 0 ? (
              <div className="p-8 text-center text-sm text-[var(--ink-muted)]">No extras added yet.</div>
            ) : (
              <div className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                {db.extras.map((ex) => (
                  <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{ex.name}</span>
                      <Badge tone={ex.type === 'income' ? 'in' : 'due'}>{ex.type}</Badge>
                      <Badge tone="neutral">{ex.target}</Badge>
                      <Badge tone="primary">{ex.frequency}</Badge>
                      <span className="text-xs text-[var(--ink-muted)]">{ex.date}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums font-bold">{formatINR(ex.amountPaise)}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          if (window.confirm(`Delete "${ex.name}"?`)) deleteExtra(ex.id);
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="mb-1 text-base font-bold">Add Staff User</h2>
            <p className="mb-4 text-xs text-[var(--ink-secondary)]">
              Staff accounts can access Daily Entry, Billing, and Cash Book only. Rates, Employees, Reports, and Setup/Backup stay Owner-only.
            </p>
            {staffError && (
              <div className="mb-3 rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-3 py-2 text-sm text-[var(--accent-due)]">
                {staffError}
              </div>
            )}
            <form
              className="grid gap-3 sm:grid-cols-12"
              onSubmit={async (e) => {
                e.preventDefault();
                setStaffError('');
                const res = await createStaffUser({
                  username: staffUsername,
                  displayName: staffName,
                  password: staffPassword,
                  phone: staffPhone,
                  role: 'staff',
                });
                if (!res.ok) setStaffError(res.error ?? 'Failed to add staff user.');
                else {
                  setStaffName('');
                  setStaffUsername('');
                  setStaffPhone('');
                  setStaffPassword('');
                }
              }}
            >
              <input
                type="text"
                placeholder="Full name"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-3"
              />
              <input
                type="text"
                placeholder="Username *"
                value={staffUsername}
                onChange={(e) => setStaffUsername(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-3"
              />
              <input
                type="text"
                placeholder="Phone"
                value={staffPhone}
                onChange={(e) => setStaffPhone(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-2"
              />
              <input
                type="password"
                placeholder="Password *"
                value={staffPassword}
                onChange={(e) => setStaffPassword(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-2"
              />
              <Button type="submit" variant="primary" className="sm:col-span-2">
                Add Staff
              </Button>
            </form>
          </Card>

          <Card className="divide-y divide-[var(--border-ledger)] overflow-hidden bg-[var(--bg-surface)]">
            {db.users.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-bold">{u.displayName}</span>
                  <span className="text-xs text-[var(--ink-muted)]">@{u.username}</span>
                  <Badge tone={u.role === 'owner' ? 'primary' : 'neutral'}>{u.role}</Badge>
                  {!u.active && <Badge tone="due">Disabled</Badge>}
                </div>
                {u.role !== 'owner' && (
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => toggleUserActive(u.id)}>
                      {u.active ? 'Disable' : 'Enable'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (window.confirm(`Delete staff user "${u.username}"?`)) deleteUser(u.id);
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </Card>
        </div>
      )}

      {tab === 'rules' && (
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="mb-4 text-lg font-bold">Agency Profile</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold text-[var(--ink-secondary)]">
                Agency Name
                <input
                  type="text"
                  value={db.settings.agencyNameEn}
                  onChange={(e) => updateSettings({ agencyNameEn: e.target.value, agencyNameTa: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-medium text-[var(--ink-primary)]"
                />
              </label>
              <label className="text-sm font-semibold text-[var(--ink-secondary)]">
                Owner Name
                <input
                  type="text"
                  value={db.settings.ownerName}
                  onChange={(e) => updateSettings({ ownerName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-medium text-[var(--ink-primary)]"
                />
              </label>
              <label className="text-sm font-semibold text-[var(--ink-secondary)]">
                Phone
                <input
                  type="text"
                  value={db.settings.phone}
                  onChange={(e) => updateSettings({ phone: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-medium text-[var(--ink-primary)]"
                />
              </label>
              <label className="text-sm font-semibold text-[var(--ink-secondary)]">
                Address
                <input
                  type="text"
                  value={db.settings.address}
                  onChange={(e) => updateSettings({ address: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-medium text-[var(--ink-primary)]"
                />
              </label>
            </div>
          </Card>

          <Card className="divide-y divide-[var(--border-ledger)] overflow-hidden">
            <SettingRow title="Billing Cycle" desc="Default billing cycle for statements and reports.">
              <select
                value={db.settings.billingCycle}
                onChange={(e) => updateSettings({ billingCycle: e.target.value as BillingCycle })}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-sm font-semibold"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </SettingRow>
            <SettingRow title="Returns Accounting" desc="Choose how unsold returns affect stock and party bills.">
              <div className="flex flex-wrap gap-2">
                <select
                  value={db.settings.returnMode}
                  onChange={(e) => updateSettings({ returnMode: e.target.value as ReturnMode })}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-sm font-semibold"
                >
                  <option value="credit_and_restock">Credit & Restock</option>
                  <option value="credit_only">Credit Bill Only</option>
                  <option value="restock_only">Restock Only</option>
                </select>
                <select
                  value={db.settings.returnCreditBasis}
                  onChange={(e) => updateSettings({ returnCreditBasis: e.target.value as ReturnCreditBasis })}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-sm"
                >
                  <option value="net_after_commission">Net After Commission</option>
                  <option value="gross_rate">Gross Rate</option>
                </select>
              </div>
            </SettingRow>
            <SettingRow title="Commission Scope" desc="Same commission per party or override per newspaper.">
              <select
                value={db.settings.commissionScope}
                onChange={(e) => updateSettings({ commissionScope: e.target.value as CommissionScope })}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-sm font-semibold"
              >
                <option value="per_party">Per Party</option>
                <option value="per_party_publication">Per Party x Newspaper</option>
              </select>
            </SettingRow>
            <SettingRow title="Salary Absence Deduction" desc="Deduct absent days proportionally from monthly employee salaries.">
              <input
                type="checkbox"
                checked={db.settings.deductAbsenceFromSalary}
                onChange={(e) => updateSettings({ deductAbsenceFromSalary: e.target.checked })}
                className="h-5 w-5 accent-[var(--accent-primary)]"
              />
            </SettingRow>
            <SettingRow title="Backup Reminder Interval" desc="Remind the owner to download a backup after this many days.">
              <input
                type="number"
                min={1}
                max={90}
                value={db.settings.backupReminderDays}
                onChange={(e) => updateSettings({ backupReminderDays: Math.max(1, parseInt(e.target.value, 10) || 7) })}
                className="tabular-nums w-20 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-right text-sm font-bold"
              />
            </SettingRow>
            <SettingRow title="Default Printer Mode" desc="Default print format for bills and reports.">
              <select
                value={db.settings.printerMode}
                onChange={(e) => updateSettings({ printerMode: e.target.value as PrinterMode })}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-sm font-semibold"
              >
                <option value="a4">A4 Laser / Inkjet</option>
                <option value="thermal80">80mm Thermal Receipt</option>
              </select>
            </SettingRow>
            <SettingRow title="Cash Book Opening Cash" desc="Starting cash balance for Cash Book totals.">
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={cashOpening}
                  onChange={(e) => setCashOpening(e.target.value)}
                  className="tabular-nums w-28 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-right text-sm font-bold"
                />
                <Button size="sm" variant="secondary" onClick={() => updateSettings({ cashBookOpeningBalancePaise: rupeesToPaise(cashOpening) })}>
                  Save ({formatINR(db.settings.cashBookOpeningBalancePaise)})
                </Button>
              </div>
            </SettingRow>
          </Card>
        </div>
      )}

      {tab === 'audit' && (
        <Card className="overflow-hidden">
          <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3 text-sm font-bold">
            Audit Log ({db.auditLogs.length})
          </div>
          <div className="max-h-[68vh] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-[var(--bg-app)] font-bold text-[var(--ink-secondary)]">
                <tr>
                  <th className="px-4 py-2.5 text-left">Timestamp</th>
                  <th className="px-3 py-2.5 text-left">User</th>
                  <th className="px-3 py-2.5 text-left">Screen</th>
                  <th className="px-3 py-2.5 text-left">Action</th>
                  <th className="px-4 py-2.5 text-left">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                {db.auditLogs.slice(0, 150).map((log) => (
                  <tr key={log.id}>
                    <td className="tabular-nums px-4 py-2 whitespace-nowrap text-xs text-[var(--ink-muted)]">
                      {new Date(log.timestamp).toLocaleString('en-IN')}
                    </td>
                    <td className="px-3 py-2 text-xs font-medium">{log.actor ?? '—'}</td>
                    <td className="px-3 py-2"><Badge tone="neutral">{log.screen}</Badge></td>
                    <td className="px-3 py-2">
                      <Badge tone={log.action === 'delete' ? 'due' : log.action === 'create' ? 'in' : 'primary'}>
                        {log.action}
                      </Badge>
                    </td>
                    <td className="px-4 py-2">{log.summary}</td>
                  </tr>
                ))}
                {db.auditLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[var(--ink-muted)]">
                      No activity logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'guide' && (
        <Card className="space-y-4 p-6 text-base leading-relaxed">
          <h2 className="text-xl font-bold text-[var(--accent-primary)]">Quick Guide</h2>
          <p className="text-sm text-[var(--ink-secondary)]">
            Every record stays offline in your browser with salted PBKDF2-SHA256 login hashes and integer-paise math. Download regular JSON backups from the Backup tab.
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-[var(--ink-primary)]">
            <li><strong>Owner role:</strong> full access to Dashboard, Purchase, Employees (Staff List with Supply/Monthly/Sales &amp; Payments, Pending Amount, Attendance, Advances, Salary Sheet), Customers, Parties, Returns, Supply Bill, Cash Book, Reports (all 14 reports), Setup Wizard (Newspapers &amp; Rates), and Backup &amp; Users.</li>
            <li><strong>Staff role:</strong> Dashboard, Purchase (no adding newspapers or editing rates), Customers (view, add, edit — no delete), Parties, Returns, Supply Bill, and Cash Book only.</li>
            <li><strong>Dated rates:</strong> changing rates from a new date never modifies past bills or profit history.</li>
            <li><strong>Monthly salary:</strong> automatically calculates base salary minus advances (with optional absence deduction).</li>
            <li><strong>Profit report:</strong> (Purchase Direct Sales + Customer Monthly Billed) − Purchases − Salaries − Expenses + Extra Income.</li>
          </ul>
        </Card>
      )}
    </div>
  );
};

const SettingRow: React.FC<{ title: string; desc: string; children: React.ReactNode }> = ({
  title,
  desc,
  children,
}) => (
  <div className="flex flex-col gap-3 bg-[var(--bg-surface)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
    <div className="max-w-lg">
      <div className="text-base font-bold text-[var(--ink-primary)]">{title}</div>
      <p className="mt-0.5 text-sm text-[var(--ink-secondary)]">{desc}</p>
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);
