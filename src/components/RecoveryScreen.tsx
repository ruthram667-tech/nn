import React, { useRef, useState } from 'react';
import { AlertTriangle, Download, History, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react';
import type { BackupSnapshot, LedgerDatabase } from '../domain/types';
import { validateBackupPayload } from '../db/storage';
import { Button, Card } from './ui';

interface RecoveryScreenProps {
  error: string;
  rawData: string | null;
  backups: BackupSnapshot[];
  onRetry: () => void | Promise<void>;
  onRestoreDb: (nextDb: LedgerDatabase, sourceLabel: string) => void | Promise<void>;
  onResetFresh: () => void | Promise<void>;
}

export const RecoveryScreen: React.FC<RecoveryScreenProps> = ({
  error,
  rawData,
  backups,
  onRetry,
  onRestoreDb,
  onResetFresh,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const runAction = async (fn: () => void | Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadRaw = () => {
    if (!rawData) return;
    const blob = new Blob([rawData], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `corrupt-ledger-raw-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoreError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result ?? ''));
        const res = validateBackupPayload(parsed);
        if (!res.ok) {
          setRestoreError(res.error);
          return;
        }
        void runAction(() => onRestoreDb(res.db, `Recovery JSON (${file.name})`));
      } catch (err) {
        setRestoreError(err instanceof Error ? err.message : 'Selected file is not valid JSON.');
      }
    };
    reader.onerror = () => setRestoreError('Could not read the selected file.');
    reader.readAsText(file);
  };

  const handleConfirmReset = () => {
    const ok = window.confirm(
      'This will erase the unreadable saved database and start completely fresh. Download the raw data first if you want a copy. Continue?'
    );
    if (ok) void runAction(onResetFresh);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-4 sm:p-6">
      <Card className="w-full max-w-2xl p-6 sm:p-8">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold text-[var(--ink-primary)]">
              Saved Data Needs Recovery
            </h1>
            <p className="mt-1.5 text-sm text-[var(--ink-secondary)]">
              Your saved ledger data could not be loaded. Nothing has been overwritten or deleted.
              Download the raw copy or restore from a backup before resetting.
            </p>
          </div>
        </div>

        <div className="mt-5 rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-4 py-3 text-sm text-[var(--accent-due)]">
          <div className="font-bold">Load error</div>
          <div className="mt-0.5 break-words">{error}</div>
        </div>

        {restoreError && (
          <div className="mt-3 rounded-lg border border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] px-4 py-2.5 text-sm text-[var(--accent-amber)]">
            {restoreError}
          </div>
        )}

        <div className="mt-6 flex flex-wrap gap-2.5">
          <Button variant="primary" disabled={busy} onClick={() => void runAction(onRetry)}>
            <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
            {busy ? 'Working...' : 'Retry Loading'}
          </Button>
          {rawData !== null && (
            <Button variant="secondary" disabled={busy} onClick={handleDownloadRaw}>
              <Download className="h-4 w-4" />
              Download Raw Data
            </Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={() => fileInputRef.current?.click()}>
            <Upload className="h-4 w-4" />
            Restore from JSON File
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        {backups.length > 0 && (
          <div className="mt-6 border-t border-[var(--border-ledger)] pt-5">
            <div className="mb-3 flex items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
              <History className="h-4 w-4 text-[var(--accent-primary)]" />
              Local Backup Snapshots ({backups.length})
            </div>
            <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
              {backups.map((snap) => (
                <div
                  key={snap.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-app)] px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[var(--ink-primary)]">
                      {snap.label}
                    </div>
                    <div className="text-xs text-[var(--ink-muted)]">
                      {new Date(snap.createdAt).toLocaleString('en-IN')} • Schema v{snap.schemaVersion}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void runAction(() => onRestoreDb(snap.data, `Local Snapshot (${snap.label})`))
                    }
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-ledger)] pt-5">
          <span className="text-xs text-[var(--ink-muted)]">
            Only use Start Fresh if you have no backup to restore and want an empty database.
          </span>
          <Button variant="danger" size="sm" disabled={busy} onClick={handleConfirmReset}>
            <Trash2 className="h-4 w-4" />
            Start Fresh (Erase Saved Data)
          </Button>
        </div>
      </Card>
    </div>
  );
};
