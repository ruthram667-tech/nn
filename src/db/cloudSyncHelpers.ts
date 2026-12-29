import { formatINR } from '../domain/money';
import type { LedgerDatabase, SyncOutboxItem } from '../domain/types';
import type { LedgerRepository } from './repository';
import { SYNCABLE_COLLECTION_TABLES } from './syncMappers';
import { buildOutboxItem } from './syncOutbox';

export type AgencyIsolationAction =
  | 'safe_same_agency'
  | 'safe_empty_local'
  | 'confirm_attach_local'
  | 'confirm_switch_agency';

export function hasMeaningfulLocalData(db: LedgerDatabase): boolean {
  return (
    db.publications.length > 0 ||
    db.rateRules.length > 0 ||
    db.employees.length > 0 ||
    db.employeeSupplies.length > 0 ||
    db.employeeReturns.length > 0 ||
    db.parties.length > 0 ||
    db.purchases.length > 0 ||
    db.supplies.length > 0 ||
    db.returns.length > 0 ||
    db.payments.length > 0 ||
    db.cashEntries.length > 0 ||
    db.extras.length > 0
  );
}

/**
 * Prevent silently merging two different agencies or overwriting unsynced local data.
 */
export function evaluateAgencyIsolation(
  localDb: LedgerDatabase,
  incomingAgencyId: string
): AgencyIsolationAction {
  if (localDb.agencyId && localDb.agencyId === incomingAgencyId) {
    return 'safe_same_agency';
  }
  if (localDb.agencyId && localDb.agencyId !== incomingAgencyId) {
    return 'confirm_switch_agency';
  }
  if (!hasMeaningfulLocalData(localDb)) {
    return 'safe_empty_local';
  }
  return 'confirm_attach_local';
}

const FIELD_LABELS: Readonly<Record<string, string>> = {
  nameTa: 'Name (Tamil)',
  nameEn: 'Name',
  name: 'Name',
  shortName: 'Short Name',
  phone: 'Phone',
  area: 'Location / Area',
  address: 'Address',
  amountPaise: 'Amount',
  openingBalancePaise: 'Opening Balance',
  purchaseRatePaise: 'Purchase Rate',
  ratePaise: 'Selling Rate',
  salaryPaise: 'Salary',
  cashBookOpeningBalancePaise: 'Cash Opening',
  quantity: 'Quantity',
  suppliedOverride: 'Supplied Override',
  balanceOverride: 'Balance Override',
  commissionBps: 'Commission',
  date: 'Date',
  mode: 'Payment Mode',
  type: 'Type',
  status: 'Status',
  description: 'Description',
  note: 'Note',
  active: 'Active',
  deletedAt: 'Deleted',
  role: 'Role',
  salaryType: 'Salary Type',
  effectiveFrom: 'Effective From',
  assignedEmployeeId: 'Assigned Supplier',
  defaultQty: 'Default Papers',
};

const IGNORED_DIFF_KEYS = new Set([
  'id',
  'agencyId',
  'updatedAt',
  'version',
  'syncStatus',
  'clientMutationId',
  '_prevQuantity',
]);

export interface ConflictFieldDiff {
  field: string;
  label: string;
  localValue: string;
  serverValue: string;
}

export function formatSyncFieldValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (field.endsWith('Paise') && typeof value === 'number') {
    return formatINR(value);
  }
  if (field.endsWith('Bps') && typeof value === 'number') {
    return `${(value / 100).toFixed(2)}%`;
  }
  if (field === 'deletedAt' && typeof value === 'string') {
    return `Deleted (${value.slice(0, 10)})`;
  }
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, v]) => v !== null && v !== undefined && v !== 0
    );
    if (entries.length === 0) return 'None';
    return entries.map(([k, v]) => `${k}: ${String(v)}`).join(', ');
  }
  return String(value);
}

/** Build human-readable field diffs comparing local mutation payload vs remote server snapshot. */
export function buildConflictFieldDiffs(item: SyncOutboxItem): ConflictFieldDiff[] {
  const local = item.payload ?? {};
  const server = item.serverSnapshot;
  if (!server) {
    const keys =
      item.changedFields && item.changedFields.length > 0
        ? item.changedFields
        : Object.keys(local).filter((k) => !IGNORED_DIFF_KEYS.has(k));
    return keys
      .filter((k) => !IGNORED_DIFF_KEYS.has(k))
      .slice(0, 10)
      .map((field) => ({
        field,
        label: FIELD_LABELS[field] ?? field,
        localValue: formatSyncFieldValue(field, local[field]),
        serverValue: 'Rejected by server',
      }));
  }

  const allKeys = new Set([...Object.keys(local), ...Object.keys(server)]);
  const diffs: ConflictFieldDiff[] = [];
  for (const field of allKeys) {
    if (IGNORED_DIFF_KEYS.has(field)) continue;
    const lv = local[field];
    const sv = server[field];
    if (JSON.stringify(lv ?? null) === JSON.stringify(sv ?? null)) continue;
    diffs.push({
      field,
      label: FIELD_LABELS[field] ?? field,
      localValue: formatSyncFieldValue(field, lv),
      serverValue: formatSyncFieldValue(field, sv),
    });
  }
  return diffs;
}

/** Disallow blindly retrying forbidden RLS denials or 23514 tally/constraint violations. */
export function canRetryConflictWithLocalValue(item: SyncOutboxItem): boolean {
  if (item.status !== 'conflict') return false;
  const err = item.lastError ?? '';
  if (/23514|violates check constraint|chk_purchases|cannot exceed supplied|cannot be less than return/i.test(err)) {
    return false;
  }
  return true;
}

/**
 * Resolve conflict by accepting the server's snapshot (or deleting locally if server tombstoned)
 * and clearing the outbox entry without re-enqueueing.
 */
export async function resolveConflictKeepServer(
  item: SyncOutboxItem,
  currentDb: LedgerDatabase,
  repository: LedgerRepository
): Promise<LedgerDatabase> {
  await repository.removeOutboxItems([item.id]);
  if (item.table === 'settings') {
    if (item.serverSnapshot) {
      return {
        ...currentDb,
        settings: {
          ...currentDb.settings,
          ...(item.serverSnapshot as Partial<LedgerDatabase['settings']>),
        },
      };
    }
    return currentDb;
  }

  const key = item.table as (typeof SYNCABLE_COLLECTION_TABLES)[number];
  const arr = (currentDb[key] ?? []) as unknown as Array<Record<string, unknown>>;
  if (item.serverSnapshot) {
    const snapDeleted =
      item.serverSnapshot.deletedAt !== null && item.serverSnapshot.deletedAt !== undefined;
    const nextArr = snapDeleted
      ? arr.filter((r) => r.id !== item.recordId)
      : arr.some((r) => r.id === item.recordId)
      ? arr.map((r) => (r.id === item.recordId ? { ...item.serverSnapshot } : r))
      : [...arr, { ...item.serverSnapshot }];
    return { ...currentDb, [key]: nextArr } as LedgerDatabase;
  }
  return currentDb;
}

/**
 * Re-queue a conflict entry using the latest server `version` as `baseVersion`
 * so optimistic locking can apply the user's intended local value on next sync.
 */
export async function resolveConflictRetryLocal(
  item: SyncOutboxItem,
  repository: LedgerRepository
): Promise<{ ok: boolean; error?: string }> {
  if (!canRetryConflictWithLocalValue(item)) {
    return {
      ok: false,
      error: 'This entry cannot be retried as-is. Fix the invalid value or dismiss it.',
    };
  }
  const serverVersion =
    item.serverSnapshot && typeof item.serverSnapshot.version === 'number'
      ? item.serverSnapshot.version
      : item.baseVersion;
  const updated: SyncOutboxItem = {
    ...item,
    status: 'pending',
    baseVersion: serverVersion,
    baseSnapshot: item.serverSnapshot ? { ...item.serverSnapshot } : item.baseSnapshot,
    retryCount: 0,
    nextRetryAt: null,
    lastError: null,
    payload: item.payload
      ? { ...item.payload, version: serverVersion }
      : item.payload,
  };
  return repository.updateOutboxItem(updated);
}

/**
 * Attach existing local offline data to a brand-new Owner cloud agency and enqueue
 * every local record for initial upload in FK-safe order.
 */
export async function queueAllLocalDataForCloudUpload(
  db: LedgerDatabase,
  agencyId: string,
  repository: LedgerRepository,
  now = new Date().toISOString()
): Promise<{ db: LedgerDatabase; queuedCount: number }> {
  const items: SyncOutboxItem[] = [];
  for (const table of SYNCABLE_COLLECTION_TABLES) {
    const rows = (db[table] ?? []) as unknown as Array<Record<string, unknown>>;
    for (const row of rows) {
      if (typeof row.id !== 'string') continue;
      items.push(
        buildOutboxItem({
          table,
          recordId: row.id,
          operation: 'upsert',
          payload: { ...row, agencyId, deletedAt: null },
          baseVersion: typeof row.version === 'number' ? row.version : 1,
          now,
        })
      );
    }
  }
  items.push(
    buildOutboxItem({
      table: 'settings',
      recordId: agencyId,
      operation: 'upsert',
      payload: { ...(db.settings as unknown as Record<string, unknown>), id: agencyId },
      changedFields: Object.keys(db.settings),
      now,
    })
  );

  if (items.length > 0) {
    await repository.enqueueOutboxItems(items);
  }
  const taggedDb: LedgerDatabase = { ...db, agencyId, updatedAt: now };
  return { db: taggedDb, queuedCount: items.length };
}
