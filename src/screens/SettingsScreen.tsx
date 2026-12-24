import React, { useRef, useState } from 'react';
import {
  BookOpen,
  DatabaseBackup,
  Download,
  History,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { validateBackupPayload } from '../db/storage';
import { deduplicateBackups, deduplicateDatabase } from '../domain/deduplicate';
import { formatINR, rupeesToPaise } from '../domain/money';
import type {
  BillingCycle,
  CommissionScope,
  PrinterMode,
  ReturnCreditBasis,
  ReturnMode,
} from '../domain/types';
import { STRINGS } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { downloadSnapshotJson } from '../utils/export';
import { Badge, Button, Card, PageHeader } from '../components/ui';

type BackupTab = 'rules' | 'backup' | 'audit' | 'guide';

export const SettingsScreen: React.FC = () => {
  const {
    db,
    backups,
    updateSettings,
    createManualBackup,
    restoreFromDatabase,
    removeDuplicateData,
    clearAllData,
    notify,
  } = useApp();

  const [tab, setTab] = useState<BackupTab>('backup');
  const [cashOpening, setCashOpening] = useState(
    String(db.settings.cashBookOpeningBalancePaise / 100)
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const duplicateCount =
    deduplicateDatabase(db).totalRemoved + deduplicateBackups(backups).removed;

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
      if (
        !window.confirm(
          `Restore data from "${file.name}"? Current data will be saved as a pre-restore snapshot first.`
        )
      ) {
        return;
      }
      restoreFromDatabase(result.db, file.name);
    } catch {
      notify('Invalid JSON backup file.', 'danger');
    }
  };

  return (
    <div>
      <PageHeader
        title={STRINGS.backup.title}
        actions={
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['backup', DatabaseBackup, STRINGS.backup.backupTab],
                ['rules', SlidersHorizontal, STRINGS.backup.rulesTab],
                ['audit', History, STRINGS.backup.auditTab],
                ['guide', BookOpen, STRINGS.backup.guideTab],
              ] as Array<[BackupTab, typeof DatabaseBackup, string]>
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
            <h2 className="mb-2 text-lg font-bold text-[var(--ink-primary)]">
              Backup & Restore (USB / Offline JSON)
            </h2>
            <p className="mb-4 text-sm text-[var(--ink-secondary)]">
              Download a full JSON backup to copy to a USB drive, or restore from any previous backup file offline.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <Button variant="primary" onClick={() => createManualBackup(true)}>
                <Download className="h-4 w-4" />
                Download Backup (JSON)
              </Button>
              <Button variant="secondary" onClick={() => createManualBackup(false)}>
                <DatabaseBackup className="h-4 w-4" />
                Save Local Snapshot
              </Button>
              <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>
                <Upload className="h-4 w-4" />
                Restore from JSON
              </Button>
              <Button variant="secondary" onClick={removeDuplicateData}>
                <Trash2 className="h-4 w-4" />
                Remove Duplicates ({duplicateCount})
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  if (
                    window.confirm(
                      'Permanently clear ALL ledger entries, parties, bills, cash book entries, audit logs, and local snapshots?'
                    )
                  ) {
                    clearAllData();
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
            <div className="divide-y divide-[var(--border-ledger)] bg-white">
              {backups.map((snap) => (
                <div
                  key={snap.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                >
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
                      onClick={() => {
                        if (window.confirm(`Restore snapshot "${snap.label}"?`)) {
                          restoreFromDatabase(snap.data, snap.label);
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

      {tab === 'rules' && (
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="mb-4 text-lg font-bold text-[var(--ink-primary)]">Agency Profile</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold text-[var(--ink-secondary)]">
                Agency Name
                <input
                  type="text"
                  value={db.settings.agencyNameEn}
                  onChange={(e) =>
                    updateSettings({
                      agencyNameEn: e.target.value,
                      agencyNameTa: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-base font-medium text-[var(--ink-primary)]"
                />
              </label>
              <label className="text-sm font-semibold text-[var(--ink-secondary)]">
                Phone Number
                <input
                  type="text"
                  value={db.settings.phone}
                  onChange={(e) => updateSettings({ phone: e.target.value })}
                  placeholder="Phone number"
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-base font-medium text-[var(--ink-primary)]"
                />
              </label>
              <label className="text-sm font-semibold text-[var(--ink-secondary)] sm:col-span-2">
                Address
                <input
                  type="text"
                  value={db.settings.address}
                  onChange={(e) => updateSettings({ address: e.target.value })}
                  placeholder="Shop address"
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-base font-medium text-[var(--ink-primary)]"
                />
              </label>
            </div>
          </Card>

          <Card className="divide-y divide-[var(--border-ledger)] overflow-hidden">
            <div className="bg-[var(--bg-subtle)] px-5 py-3 text-sm font-bold text-[var(--ink-primary)]">
              Billing & Stock Preferences
            </div>

            <SettingRow
              title="Billing Cycle"
              desc="Default billing cycle preference for reports and statements."
            >
              <select
                value={db.settings.billingCycle}
                onChange={(e) => updateSettings({ billingCycle: e.target.value as BillingCycle })}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm font-semibold"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </SettingRow>

            <SettingRow
              title="Returns Accounting"
              desc="Choose how unsold returns affect stock balance and party bills."
            >
              <div className="flex flex-wrap gap-2">
                <select
                  value={db.settings.returnMode}
                  onChange={(e) => updateSettings({ returnMode: e.target.value as ReturnMode })}
                  className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-sm font-semibold"
                >
                  <option value="credit_and_restock">Credit & Restock</option>
                  <option value="credit_only">Credit Bill Only</option>
                  <option value="restock_only">Restock Only</option>
                </select>
                <select
                  value={db.settings.returnCreditBasis}
                  onChange={(e) =>
                    updateSettings({ returnCreditBasis: e.target.value as ReturnCreditBasis })
                  }
                  className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="net_after_commission">Net After Commission</option>
                  <option value="gross_rate">Gross Cover Rate</option>
                </select>
              </div>
            </SettingRow>

            <SettingRow
              title="Commission Scope"
              desc="Apply commission per party across all newspapers, or per party and newspaper."
            >
              <select
                value={db.settings.commissionScope}
                onChange={(e) =>
                  updateSettings({ commissionScope: e.target.value as CommissionScope })
                }
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm font-semibold"
              >
                <option value="per_party">Per Party</option>
                <option value="per_party_publication">Per Party x Newspaper</option>
              </select>
            </SettingRow>

            <SettingRow
              title="Default Printer Mode"
              desc="Default layout for printing bills and reports."
            >
              <select
                value={db.settings.printerMode}
                onChange={(e) => updateSettings({ printerMode: e.target.value as PrinterMode })}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm font-semibold"
              >
                <option value="a4">A4 Laser / Inkjet</option>
                <option value="thermal80">80mm Thermal Receipt</option>
              </select>
            </SettingRow>

            <SettingRow
              title="Cash Book Opening Balance"
              desc="Starting cash balance carried into Cash Book totals."
            >
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={cashOpening}
                  onChange={(e) => setCashOpening(e.target.value)}
                  className="tabular-nums w-28 rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-right text-sm font-bold"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    updateSettings({ cashBookOpeningBalancePaise: rupeesToPaise(cashOpening) })
                  }
                >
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
                  <th className="px-3 py-2.5 text-left">Screen</th>
                  <th className="px-3 py-2.5 text-left">Action</th>
                  <th className="px-4 py-2.5 text-left">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)] bg-white">
                {db.auditLogs.slice(0, 150).map((log) => (
                  <tr key={log.id}>
                    <td className="tabular-nums px-4 py-2 whitespace-nowrap text-xs text-[var(--ink-muted)]">
                      {new Date(log.timestamp).toLocaleString('en-IN')}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone="neutral">{log.screen}</Badge>
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        tone={
                          log.action === 'delete'
                            ? 'due'
                            : log.action === 'create'
                            ? 'in'
                            : 'primary'
                        }
                      >
                        {log.action}
                      </Badge>
                    </td>
                    <td className="px-4 py-2">{log.summary}</td>
                  </tr>
                ))}
                {db.auditLogs.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-[var(--ink-muted)]">
                      No edits logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'guide' && (
        <Card className="space-y-5 p-6 text-base leading-relaxed text-[var(--ink-primary)]">
          <div>
            <h2 className="text-xl font-bold text-[var(--accent-primary)]">Quick User Guide</h2>
            <p className="mt-1 text-sm text-[var(--ink-secondary)]">
              This application runs 100% offline in your browser. All money is stored as integer paise for exact calculations.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <GuideStep
              n="1"
              title="Date Selector"
              body="Use the previous/next arrows at the top of every screen. Editing any older date automatically updates later dates' Opening and Closing Balances."
            />
            <GuideStep
              n="2"
              title="Purchase"
              body="Enter Received copies and Rate once per newspaper. Supplied and Balance default automatically, or type over them (marked edited) and reset anytime."
            />
            <GuideStep
              n="3"
              title="Supply Sheet"
              body="Add parties via '+ Add name' with autocomplete from previous names. Each party has Supplied and Return rows below it; returns cannot exceed supplied copies."
            />
            <GuideStep
              n="4"
              title="Supply Bill"
              body="Click '+ Add' to pick a customer, tick newspapers, enter quantities, and generate the bill instantly. Record payments and print A4 or 80mm thermal receipts."
            />
            <GuideStep
              n="5"
              title="Keyboard Entry"
              body="Inside Purchase and Supply Sheet grids, use Arrow keys, Enter (move down), Tab (move right), and Escape to blur. All changes auto-save immediately."
            />
            <GuideStep
              n="6"
              title="Backup & Undo"
              body="Deleting any record prompts for confirmation and shows an Undo button. Download JSON backups regularly to keep safe copies on a USB drive."
            />
          </div>
        </Card>
      )}
    </div>
  );
};

const SettingRow: React.FC<{
  title: string;
  desc: string;
  children: React.ReactNode;
}> = ({ title, desc, children }) => (
  <div className="flex flex-col gap-3 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
    <div className="max-w-lg">
      <div className="text-base font-bold text-[var(--ink-primary)]">{title}</div>
      <p className="mt-0.5 text-sm text-[var(--ink-secondary)]">{desc}</p>
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

const GuideStep: React.FC<{ n: string; title: string; body: string }> = ({ n, title, body }) => (
  <div className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-app)] p-4">
    <div className="flex items-center gap-2 font-bold text-[var(--ink-primary)]">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent-primary)] text-xs text-white">
        {n}
      </span>
      {title}
    </div>
    <p className="mt-1.5 text-sm text-[var(--ink-secondary)]">{body}</p>
  </div>
);
