import type {
  SyncCursorState,
  SyncOperation,
  SyncOutboxItem,
  SyncPriority,
} from '../domain/types';

/**
 * Sync push priority order (1 = pushed first, 4 = pushed last):
 *   1: Billing & Cash Book (parties, skippedDeliveries, extras, payments, cashHeads, cashEntries)
 *   2: Daily Operations (purchases, employeeSupplies, employeeReturns, attendance)
 *   3: Masters / Admin (publications, rateRules, employees, salaryAdvances, settings, users, legacy supplies/returns)
 *   4: Deferred append-only logs (auditLogs)
 */
const TABLE_PRIORITY: Readonly<Record<string, SyncPriority>> = {
  parties: 1,
  monthlyBills: 1,
  skippedDeliveries: 1,
  extras: 1,
  payments: 1,
  partyPayments: 1,
  cashHeads: 1,
  cashEntries: 1,

  purchases: 2,
  employeeSupplies: 2,
  employeeReturns: 2,
  employeeSalesLogs: 2,
  partySupplies: 2,
  returnLogs: 2,
  attendance: 2,

  publications: 3,
  rateRules: 3,
  employees: 3,
  commissionParties: 3,
  salaryAdvances: 3,
  settings: 3,
  users: 3,
  supplies: 3,
  returns: 3,

  auditLogs: 4,
};

export const SYNC_DEVICE_STATE_KEY = '__device__';

/** Exponential retry backoff schedule in milliseconds (5s -> 15s -> 60s -> 5m cap). */
export const SYNC_BACKOFF_SCHEDULE_MS = [5_000, 15_000, 60_000, 300_000] as const;

export function getSyncPriority(table: string): SyncPriority {
  return TABLE_PRIORITY[table] ?? 3;
}

export function generateClientMutationId(prefix = 'mut'): string {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.randomUUID) {
      return `${prefix}-${globalThis.crypto.randomUUID()}`;
    }
  } catch {
    // Fall through to timestamp + random suffix
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function buildOutboxItem(params: {
  table: string;
  recordId: string;
  operation: SyncOperation;
  payload: Record<string, unknown> | null;
  changedFields?: string[];
  baseVersion?: number;
  clientMutationId?: string;
  now?: string;
}): SyncOutboxItem {
  const now = params.now ?? new Date().toISOString();
  const clientMutationId = params.clientMutationId ?? generateClientMutationId('mut');
  return {
    id: generateClientMutationId('out'),
    table: params.table,
    recordId: params.recordId,
    operation: params.operation,
    priority: getSyncPriority(params.table),
    payload: params.payload,
    changedFields: params.changedFields,
    baseVersion:
      typeof params.baseVersion === 'number' && Number.isInteger(params.baseVersion)
        ? params.baseVersion
        : 1,
    clientMutationId,
    status: 'pending',
    retryCount: 0,
    lastError: null,
    createdAt: now,
    nextRetryAt: null,
  };
}

/** Sort outbox entries by priority ascending (Billing/Cash first), then FIFO by createdAt & id. */
export function sortOutboxByPriority(items: SyncOutboxItem[]): SyncOutboxItem[] {
  return [...items].sort(
    (a, b) =>
      a.priority - b.priority ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id)
  );
}

export function computeBackoffDelayMs(retryCount: number): number {
  const idx = Math.max(0, Math.min(Math.trunc(retryCount), SYNC_BACKOFF_SCHEDULE_MS.length - 1));
  return SYNC_BACKOFF_SCHEDULE_MS[idx];
}

export function createDefaultSyncCursor(
  table: string,
  now = new Date().toISOString()
): SyncCursorState {
  return {
    key: table,
    lastPulledAt: null,
    lastPulledId: null,
    updatedAt: now,
  };
}
