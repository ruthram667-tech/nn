import type {
  Employee,
  LedgerDatabase,
  SyncCursorState,
  SyncOutboxItem,
  UserRole,
} from '../domain/types';
import type { LedgerRepository } from './repository';
import {
  buildOutboxItem,
  computeBackoffDelayMs,
  createDefaultSyncCursor,
  sortOutboxByPriority,
} from './syncOutbox';
import {
  DAILY_OP_TABLES,
  FINANCIAL_TABLES,
  MASTER_TABLES,
  OWNER_ONLY_SYNC_TABLES,
  SYNCABLE_COLLECTION_TABLES,
  fromRemoteRow,
  toRemoteRow,
  toRemoteTableName,
} from './syncMappers';

export const SYNC_PULL_PAGE_SIZE = 1000;

export interface TransportError {
  ok: false;
  status: number;
  code?: string;
  message: string;
  /** True when Postgres rejected a duplicate client_mutation_id on insert. */
  duplicateMutation?: boolean;
  /** True when optimistic lock version check failed. */
  versionMismatch?: boolean;
  /** Current server row snapshot on conflict/version mismatch. */
  serverRow?: Record<string, unknown> | null;
}

export type TransportFetchResult =
  | { ok: true; row: Record<string, unknown> | null }
  | TransportError;

export type TransportMutationResult =
  | { ok: true; row: Record<string, unknown> }
  | TransportError;

export type TransportPullResult =
  | {
      ok: true;
      rows: Array<Record<string, unknown> & { id: string; server_updated_at: string }>;
    }
  | TransportError;

export interface StaffEmployeeDirectoryRow {
  id: string;
  name: string;
  role: string;
  area: string;
  is_active: boolean;
}

export interface AgencyHeaderRow {
  id: string;
  name: string;
  owner_name: string;
  phone: string;
  address: string;
}

export interface SyncTransport {
  fetchRow(remoteTable: string, id: string): Promise<TransportFetchResult>;
  upsertRow(
    remoteTable: string,
    row: Record<string, unknown>,
    opts: {
      operation: 'upsert' | 'delete';
      baseVersion: number;
      clientMutationId: string;
      isFinancialInsert: boolean;
      isFinancialEdit: boolean;
      isMasterMerge?: boolean;
    }
  ): Promise<TransportMutationResult>;
  pullDelta(
    remoteTable: string,
    cursor: { lastPulledAt: string | null; lastPulledId: string | null },
    limit: number
  ): Promise<TransportPullResult>;
  fetchStaffEmployeeDirectory(): Promise<
    { ok: true; rows: StaffEmployeeDirectoryRow[] } | TransportError
  >;
  fetchAgencyHeader(): Promise<{ ok: true; row: AgencyHeaderRow | null } | TransportError>;
}

export type SyncRunStatus = 'idle' | 'synced' | 'offline' | 'error' | 'conflict';

export interface SyncRunResult {
  status: SyncRunStatus;
  pushed: number;
  pulled: number;
  deduped: number;
  conflicts: number;
  forbidden: number;
  retrying: number;
  message?: string;
}

export interface SyncEngineOptions {
  repository: LedgerRepository;
  transport: SyncTransport | null;
  agencyId: string | null;
  userRole: UserRole | undefined;
  isOnline?: () => boolean;
  now?: () => Date;
  pageSize?: number;
  /** Silent callback fired when pulled remote rows/server versions are saved to IndexedDB. */
  onRemoteDbApplied?: (nextDb: LedgerDatabase) => void;
}

/** Parent table -> child tables for FK-safe push ordering on upsert (reversed on delete). */
const FK_DEPENDENCIES: Readonly<Record<string, ReadonlyArray<string>>> = {
  rateRules: ['publications'],
  purchases: ['publications'],
  supplies: ['publications', 'parties'],
  returns: ['publications', 'parties'],
  employeeSupplies: ['publications', 'employees'],
  employeeReturns: ['publications', 'employees', 'employeeSupplies'],
  employeeSalesLogs: ['publications', 'employees'],
  partySupplies: ['commissionParties', 'publications'],
  partyPayments: ['commissionParties'],
  returnLogs: ['publications', 'employees', 'commissionParties'],
  monthlyBills: ['parties', 'employees', 'publications'],
  skippedDeliveries: ['parties', 'publications'],
  payments: ['parties', 'monthlyBills', 'employees'],
  cashEntries: ['cashHeads', 'payments'],
  attendance: ['employees'],
  salaryAdvances: ['employees'],
  parties: ['employees'],
  extras: ['parties'],
};

function supplyReturnKey(payload: Record<string, unknown> | null | undefined): string | null {
  if (!payload) return null;
  const date = typeof payload.date === 'string' ? payload.date : '';
  const emp = typeof payload.employeeId === 'string' ? payload.employeeId : '';
  const pub = typeof payload.publicationId === 'string' ? payload.publicationId : '';
  if (!date || !emp || !pub) return null;
  return `${date}|${emp}|${pub}`;
}

function isSupplyDecreaseOrDelete(item: SyncOutboxItem): boolean {
  if (item.table !== 'employeeSupplies') return false;
  if (item.operation === 'delete') return true;
  const qty = Number(item.payload?.quantity ?? 0);
  if (qty === 0) return true;
  const prevQty = item.payload?._prevQuantity;
  return typeof prevQty === 'number' && qty < prevQty;
}

/**
 * Order outbox items respecting:
 *   1. Base priority (Billing & Cash Book first among independent records).
 *   2. FK dependencies (parents upsert before children; children delete before parents).
 *   3. Phase 9B cross-table trigger on employeeSupplies / employeeReturns:
 *      - Increase/insert: push employeeSupplies BEFORE employeeReturns.
 *      - Decrease/delete: push employeeReturns BEFORE employeeSupplies.
 */
export function orderOutboxForPush(items: SyncOutboxItem[]): SyncOutboxItem[] {
  const baseSorted = sortOutboxByPriority(items);
  if (baseSorted.length <= 1) return baseSorted;

  const decreasingSupplyKeys = new Set<string>();
  for (const item of baseSorted) {
    if (isSupplyDecreaseOrDelete(item)) {
      const k = supplyReturnKey(item.payload);
      if (k) decreasingSupplyKeys.add(k);
    }
  }

  // Kahn's algorithm with priority queue picking lowest base index to preserve priority order
  const n = baseSorted.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  const indeg = new Array<number>(n).fill(0);

  const addEdge = (before: number, after: number) => {
    if (before === after || adj[before].includes(after)) return;
    adj[before].push(after);
    indeg[after] += 1;
  };

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const a = baseSorted[i];
      const b = baseSorted[j];

      // Special Phase 9B trigger ordering for matching employeeSupplies / employeeReturns tuple
      if (
        a.table === 'employeeSupplies' &&
        b.table === 'employeeReturns'
      ) {
        const ka = supplyReturnKey(a.payload);
        const kb = supplyReturnKey(b.payload);
        if (ka && kb && ka === kb) {
          if (decreasingSupplyKeys.has(ka) || b.operation === 'delete') {
            // Decrease/soft-delete: return MUST go before supply
            addEdge(j, i);
          } else {
            // Increase/insert: supply MUST go before return
            addEdge(i, j);
          }
          continue;
        }
      }

      // General FK ordering (skip employeeSupplies->employeeReturns since handled above)
      if (a.table === 'employeeSupplies' && b.table === 'employeeReturns') continue;

      const depsOfB = FK_DEPENDENCIES[b.table] ?? [];
      if (depsOfB.includes(a.table)) {
        if (a.operation === 'upsert' && b.operation === 'upsert') {
          addEdge(i, j); // parent upsert before child upsert
        } else if (a.operation === 'delete' && b.operation === 'delete') {
          addEdge(j, i); // child delete before parent delete
        }
      }
    }
  }

  const result: SyncOutboxItem[] = [];
  const used = new Array<boolean>(n).fill(false);

  while (result.length < n) {
    let pick = -1;
    for (let i = 0; i < n; i++) {
      if (!used[i] && indeg[i] === 0) {
        pick = i;
        break;
      }
    }
    if (pick === -1) {
      // Break any cycle gracefully by picking the highest-priority remaining item
      for (let i = 0; i < n; i++) {
        if (!used[i]) {
          pick = i;
          break;
        }
      }
    }
    used[pick] = true;
    result.push(baseSorted[pick]);
    for (const next of adj[pick]) {
      indeg[next] -= 1;
    }
  }

  return result;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined && b === undefined) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

const SYNC_META_KEYS = new Set([
  'updatedAt',
  'version',
  'syncStatus',
  'agencyId',
  'clientMutationId',
  '_prevQuantity',
]);

function mergeMasterFields(params: {
  baseSnapshot: Record<string, unknown>;
  localPayload: Record<string, unknown>;
  remoteLocal: Record<string, unknown>;
  changedFields: string[];
}): { ok: true; merged: Record<string, unknown> } | { ok: false; conflictingFields: string[] } {
  const { baseSnapshot, localPayload, remoteLocal, changedFields } = params;
  const conflictingFields: string[] = [];
  const merged: Record<string, unknown> = { ...remoteLocal };

  for (const field of changedFields) {
    if (SYNC_META_KEYS.has(field)) continue;
    const baseVal = baseSnapshot[field];
    const localVal = localPayload[field];
    const remoteVal = remoteLocal[field];

    const remoteChangedField = !valuesEqual(remoteVal, baseVal);
    if (remoteChangedField && !valuesEqual(localVal, remoteVal)) {
      conflictingFields.push(field);
    } else {
      merged[field] = localVal;
    }
  }

  if (conflictingFields.length > 0) {
    return { ok: false, conflictingFields };
  }
  return { ok: true, merged };
}

function isForbiddenError(err: TransportError): boolean {
  return err.status === 403 || err.code === '42501' || /permission denied|row-level security/i.test(err.message);
}

function isTransientError(err: TransportError): boolean {
  return err.status === 0 || err.status === 408 || err.status === 429 || err.status >= 500;
}

function isConstraintViolation(err: TransportError): boolean {
  return err.code === '23514' || err.status === 400 || err.status === 422;
}

function isDuplicateMutationError(err: TransportError): boolean {
  if (err.duplicateMutation) return true;
  return err.code === '23505' && /client_mutation_id|idempotency/i.test(err.message);
}

function stripInternalFields(payload: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (!k.startsWith('_')) clean[k] = v;
  }
  return clean;
}

/**
 * Diff two immutable LedgerDatabase snapshots and enqueue outbox mutations ONLY when
 * cloud sync is explicitly enabled and an `agencyId` is assigned.
 */
export async function enqueueChangesForSync(
  prevDb: LedgerDatabase,
  nextDb: LedgerDatabase,
  repository: LedgerRepository,
  opts: { enabled: boolean; agencyId?: string; now?: string }
): Promise<number> {
  if (!opts.enabled || !opts.agencyId) return 0;
  const now = opts.now ?? new Date().toISOString();
  const items: SyncOutboxItem[] = [];

  for (const table of SYNCABLE_COLLECTION_TABLES) {
    const prevRows = (prevDb[table] ?? []) as unknown as Array<Record<string, unknown>>;
    const nextRows = (nextDb[table] ?? []) as unknown as Array<Record<string, unknown>>;
    if (prevRows === nextRows) continue;

    const prevMap = new Map<string, Record<string, unknown>>();
    for (const r of prevRows) {
      if (typeof r.id === 'string') prevMap.set(r.id, r);
    }
    const nextMap = new Map<string, Record<string, unknown>>();
    for (const r of nextRows) {
      if (typeof r.id === 'string') nextMap.set(r.id, r);
    }

    // Added & Modified
    for (const [id, nextRow] of nextMap.entries()) {
      const prevRow = prevMap.get(id);
      if (!prevRow) {
        items.push(
          buildOutboxItem({
            table,
            recordId: id,
            operation: 'upsert',
            payload: { ...nextRow, agencyId: opts.agencyId, deletedAt: null },
            baseVersion: typeof nextRow.version === 'number' ? nextRow.version : 1,
            now,
          })
        );
        continue;
      }
      if (prevRow === nextRow) continue;

      const changedFields: string[] = [];
      const keys = new Set([...Object.keys(prevRow), ...Object.keys(nextRow)]);
      for (const k of keys) {
        if (SYNC_META_KEYS.has(k)) continue;
        if (!valuesEqual(prevRow[k], nextRow[k])) changedFields.push(k);
      }
      if (changedFields.length === 0) continue;

      const payload: Record<string, unknown> = { ...nextRow, agencyId: opts.agencyId };
      if (table === 'employeeSupplies' || table === 'employeeReturns') {
        payload._prevQuantity = Number(prevRow.quantity ?? 0);
      }

      const item = buildOutboxItem({
        table,
        recordId: id,
        operation: 'upsert',
        payload,
        changedFields,
        baseVersion: typeof prevRow.version === 'number' ? prevRow.version : 1,
        now,
      });
      if (MASTER_TABLES.has(table)) {
        item.baseSnapshot = { ...prevRow };
      }
      items.push(item);
    }

    // Soft-deleted (removed from local active array)
    for (const [id, prevRow] of prevMap.entries()) {
      if (nextMap.has(id)) continue;
      const deletePayload: Record<string, unknown> = {
        ...prevRow,
        agencyId: opts.agencyId,
        deletedAt: now,
      };
      if (table === 'employeeSupplies' || table === 'employeeReturns') {
        deletePayload._prevQuantity = Number(prevRow.quantity ?? 0);
      }
      items.push(
        buildOutboxItem({
          table,
          recordId: id,
          operation: 'delete',
          payload: deletePayload,
          baseVersion: typeof prevRow.version === 'number' ? prevRow.version : 1,
          now,
        })
      );
    }
  }

  // Settings change
  if (prevDb.settings !== nextDb.settings) {
    items.push(
      buildOutboxItem({
        table: 'settings',
        recordId: opts.agencyId,
        operation: 'upsert',
        payload: { ...(nextDb.settings as unknown as Record<string, unknown>), id: opts.agencyId },
        changedFields: Object.keys(nextDb.settings),
        now,
      })
    );
  }

  if (items.length === 0) return 0;
  await repository.enqueueOutboxItems(items);
  return items.length;
}

export interface SyncEngine {
  syncNow(opts?: { ignoreBackoff?: boolean }): Promise<SyncRunResult>;
  isRunning(): boolean;
}

/**
 * Create a testable, offline-first Sync Engine operating strictly through `LedgerRepository`
 * and an injected `SyncTransport`. When `transport` or `agencyId` is missing, stays idle
 * with zero network calls.
 */
export function createSyncEngine(options: SyncEngineOptions): SyncEngine {
  const {
    repository,
    transport,
    agencyId,
    userRole,
    isOnline = () =>
      typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
        ? navigator.onLine
        : true,
    now = () => new Date(),
    pageSize = SYNC_PULL_PAGE_SIZE,
    onRemoteDbApplied,
  } = options;

  let running = false;

  async function syncNow(runOpts?: { ignoreBackoff?: boolean }): Promise<SyncRunResult> {
    const result: SyncRunResult = {
      status: 'idle',
      pushed: 0,
      pulled: 0,
      deduped: 0,
      conflicts: 0,
      forbidden: 0,
      retrying: 0,
    };

    if (!transport || !agencyId) {
      return result;
    }

    if (!isOnline()) {
      result.status = 'offline';
      return result;
    }

    if (running) {
      result.status = 'idle';
      result.message = 'Sync already in progress.';
      return result;
    }

    running = true;
    try {
      const nowDate = now();
      const nowMs = nowDate.getTime();
      const nowISO = nowDate.toISOString();

      // ---------------- 1. PUSH OUTBOX ----------------
      const rawOutbox = await repository.listOutboxItems();
      const eligible = rawOutbox.filter((item) => {
        if (item.status !== 'pending' && item.status !== 'error') return false;
        if (runOpts?.ignoreBackoff) return true;
        if (!item.nextRetryAt) return true;
        return new Date(item.nextRetryAt).getTime() <= nowMs;
      });

      const ordered = orderOutboxForPush(eligible);

      // Load current DB once for syncing server versions back locally
      const loadRes = await repository.loadDatabaseResult();
      if (!loadRes.ok) {
        return { ...result, status: 'error', message: loadRes.error };
      }
      let localDb: LedgerDatabase = loadRes.db;
      let dbMutated = false;

      const applySyncedLocalRow = (table: string, localRow: Record<string, unknown>) => {
        if (table === 'settings') return;
        const arr = (localDb[table as keyof LedgerDatabase] as unknown as Array<Record<string, unknown>>) ?? [];
        const idx = arr.findIndex((r) => r.id === localRow.id);
        const nextArr =
          idx >= 0 ? arr.map((r, i) => (i === idx ? localRow : r)) : [...arr, localRow];
        localDb = { ...localDb, [table]: nextArr } as LedgerDatabase;
        dbMutated = true;
      };

      for (const item of ordered) {
        const remoteTable = toRemoteTableName(item.table);
        const rawPayload = stripInternalFields(item.payload ?? { id: item.recordId });
        const payloadForWrite: Record<string, unknown> =
          item.operation === 'delete'
            ? { ...rawPayload, deletedAt: rawPayload.deletedAt ?? nowISO }
            : rawPayload;

        const isFinancial = FINANCIAL_TABLES.has(item.table);
        const isFinancialInsert =
          isFinancial && item.operation === 'upsert' && (!item.changedFields || item.changedFields.length === 0);
        const isFinancialEdit = isFinancial && !isFinancialInsert;
        const isMaster = MASTER_TABLES.has(item.table);

        let remotePayload = toRemoteRow(
          item.table,
          payloadForWrite,
          agencyId,
          item.clientMutationId
        );
        let effectiveBaseVersion = item.baseVersion;

        // Master field-level merge check before pushing edits
        if (isMaster && item.operation === 'upsert' && item.changedFields && item.changedFields.length > 0) {
          const remoteCheck = await transport.fetchRow(remoteTable, item.recordId);
          if (!remoteCheck.ok) {
            if (isForbiddenError(remoteCheck)) {
              result.forbidden += 1;
              await repository.updateOutboxItem({
                ...item,
                status: 'forbidden',
                lastError: `Forbidden (RLS denied): ${remoteCheck.message}`,
              });
              continue;
            }
            if (isTransientError(remoteCheck)) {
              const retryCount = item.retryCount + 1;
              result.retrying += 1;
              await repository.updateOutboxItem({
                ...item,
                status: 'pending',
                retryCount,
                lastError: remoteCheck.message,
                nextRetryAt: new Date(nowMs + computeBackoffDelayMs(retryCount - 1)).toISOString(),
              });
              continue;
            }
          } else if (remoteCheck.row) {
            const remoteVersion = Number(remoteCheck.row.version ?? 1);
            if (remoteVersion > item.baseVersion) {
              if (!item.baseSnapshot) {
                result.conflicts += 1;
                await repository.updateOutboxItem({
                  ...item,
                  status: 'conflict',
                  serverSnapshot: fromRemoteRow(item.table, remoteCheck.row),
                  lastError: 'Remote record was modified on another device (missing base snapshot).',
                });
                continue;
              }
              const remoteLocal = fromRemoteRow(item.table, remoteCheck.row);
              const mergedRes = mergeMasterFields({
                baseSnapshot: item.baseSnapshot,
                localPayload: payloadForWrite,
                remoteLocal,
                changedFields: item.changedFields,
              });
              if (!mergedRes.ok) {
                result.conflicts += 1;
                await repository.updateOutboxItem({
                  ...item,
                  status: 'conflict',
                  serverSnapshot: remoteLocal,
                  lastError: `Conflict on field(s): ${mergedRes.conflictingFields.join(', ')}`,
                });
                continue;
              }
              // Disjoint edits merged cleanly! Push merged record against remote version.
              effectiveBaseVersion = remoteVersion;
              remotePayload = toRemoteRow(
                item.table,
                { ...mergedRes.merged, version: remoteVersion },
                agencyId,
                item.clientMutationId
              );
            }
          }
        }

        const pushRes = await transport.upsertRow(remoteTable, remotePayload, {
          operation: item.operation,
          baseVersion: effectiveBaseVersion,
          clientMutationId: item.clientMutationId,
          isFinancialInsert,
          isFinancialEdit,
          isMasterMerge: isMaster,
        });

        if (pushRes.ok) {
          result.pushed += 1;
          await repository.removeOutboxItems([item.id]);
          if (item.operation === 'upsert') {
            applySyncedLocalRow(item.table, fromRemoteRow(item.table, pushRes.row));
          }
          continue;
        }

        // Idempotency: duplicate client_mutation_id on financial insert means already committed!
        if (isFinancialInsert && isDuplicateMutationError(pushRes)) {
          result.deduped += 1;
          await repository.removeOutboxItems([item.id]);
          continue;
        }

        // Non-retryable RLS / 403 error
        if (isForbiddenError(pushRes)) {
          result.forbidden += 1;
          await repository.updateOutboxItem({
            ...item,
            status: 'forbidden',
            lastError: `Forbidden (RLS denied): ${pushRes.message}`,
          });
          continue;
        }

        // Financial optimistic lock mismatch or master version mismatch
        if (pushRes.versionMismatch || pushRes.status === 409) {
          result.conflicts += 1;
          const serverSnap = pushRes.serverRow
            ? fromRemoteRow(item.table, pushRes.serverRow)
            : null;
          await repository.updateOutboxItem({
            ...item,
            status: 'conflict',
            serverSnapshot: serverSnap,
            lastError: pushRes.message || 'Version conflict: record was updated on another device.',
          });
          continue;
        }

        // Daily op CHECK / cross-table trigger rejection -> conflict, keep syncing remaining items!
        if (DAILY_OP_TABLES.has(item.table) || isConstraintViolation(pushRes)) {
          result.conflicts += 1;
          await repository.updateOutboxItem({
            ...item,
            status: 'conflict',
            lastError: pushRes.message,
          });
          continue;
        }

        // Transient network / 5xx error -> exponential backoff
        if (isTransientError(pushRes)) {
          const retryCount = item.retryCount + 1;
          result.retrying += 1;
          await repository.updateOutboxItem({
            ...item,
            status: 'pending',
            retryCount,
            lastError: pushRes.message,
            nextRetryAt: new Date(nowMs + computeBackoffDelayMs(retryCount - 1)).toISOString(),
          });
          continue;
        }

        // Fallback non-transient failure
        result.conflicts += 1;
        await repository.updateOutboxItem({
          ...item,
          status: 'error',
          lastError: pushRes.message,
        });
      }

      // ---------------- 2. DELTA CURSOR PULL ----------------
      const remainingOutbox = await repository.listOutboxItems();
      const protectedKeys = new Set<string>();
      for (const item of remainingOutbox) {
        if (
          item.status === 'pending' ||
          item.status === 'syncing' ||
          item.status === 'conflict' ||
          item.status === 'forbidden'
        ) {
          protectedKeys.add(`${item.table}|${item.recordId}`);
        }
      }

      const isStaff = userRole === 'staff';
      const tablesToPull = SYNCABLE_COLLECTION_TABLES.filter((table) => {
        if (isStaff && (table === 'employees' || OWNER_ONLY_SYNC_TABLES.has(table))) {
          return false;
        }
        return true;
      });

      for (const table of tablesToPull) {
        const remoteTable = toRemoteTableName(table);
        let cursor: SyncCursorState =
          (await repository.getSyncCursor(table)) ?? createDefaultSyncCursor(table, nowISO);

        while (true) {
          const pageRes = await transport.pullDelta(
            remoteTable,
            { lastPulledAt: cursor.lastPulledAt, lastPulledId: cursor.lastPulledId },
            pageSize
          );
          if (!pageRes.ok) {
            if (isForbiddenError(pageRes)) {
              // Do not turn expected Staff RLS blocks into infinite retries
              result.forbidden += 1;
              break;
            }
            if (isTransientError(pageRes)) {
              result.status = 'error';
              result.message = pageRes.message;
              break;
            }
            result.status = 'error';
            result.message = pageRes.message;
            break;
          }

          if (pageRes.rows.length > 0) {
            const currentArr =
              (localDb[table] as unknown as Array<Record<string, unknown>>) ?? [];
            const rowMap = new Map<string, Record<string, unknown>>();
            for (const row of currentArr) {
              if (typeof row.id === 'string') rowMap.set(row.id, row);
            }

            for (const remoteRow of pageRes.rows) {
              const id = String(remoteRow.id);
              const protectKey = `${table}|${id}`;
              // Never clobber unsynced pending/conflict local edits
              if (protectedKeys.has(protectKey)) continue;

              if (remoteRow.deleted_at !== null && remoteRow.deleted_at !== undefined) {
                rowMap.delete(id);
              } else {
                rowMap.set(id, fromRemoteRow(table, remoteRow));
              }
              result.pulled += 1;
            }

            localDb = { ...localDb, [table]: [...rowMap.values()] } as LedgerDatabase;
            dbMutated = true;

            const last = pageRes.rows[pageRes.rows.length - 1];
            cursor = {
              key: table,
              lastPulledAt: last.server_updated_at,
              lastPulledId: last.id,
              updatedAt: nowISO,
            };
            await repository.setSyncCursor(cursor);
          }

          if (pageRes.rows.length < pageSize) break;
        }
      }

      // Role-aware Staff sync: safe employee directory RPC + agency header (no raw employees/settings!)
      if (isStaff) {
        const dirRes = await transport.fetchStaffEmployeeDirectory();
        if (dirRes.ok) {
          const existingMap = new Map<string, Employee>(
            localDb.employees.map((e) => [e.id, e])
          );
          const mergedEmps: Employee[] = dirRes.rows.map((row) => {
            const prev = existingMap.get(row.id);
            return {
              id: row.id,
              name: row.name,
              phone: prev?.phone ?? '',
              role: (row.role as Employee['role']) ?? prev?.role ?? 'delivery',
              area: row.area,
              salaryType: prev?.salaryType ?? 'monthly',
              salaryPaise: prev?.salaryPaise ?? 0,
              joiningDate: prev?.joiningDate ?? nowISO.slice(0, 10),
              active: row.is_active,
              syncStatus: 'synced',
            };
          });
          localDb = { ...localDb, employees: mergedEmps };
          dbMutated = true;
        }

        const headerRes = await transport.fetchAgencyHeader();
        if (headerRes.ok && headerRes.row) {
          localDb = {
            ...localDb,
            settings: {
              ...localDb.settings,
              agencyNameEn: headerRes.row.name || localDb.settings.agencyNameEn,
              agencyNameTa: headerRes.row.name || localDb.settings.agencyNameTa,
              ownerName: headerRes.row.owner_name || localDb.settings.ownerName,
              phone: headerRes.row.phone || localDb.settings.phone,
              address: headerRes.row.address || localDb.settings.address,
            },
          };
          dbMutated = true;
        }
      } else {
        // Owner pulls settings delta as well
        const settingsCursor =
          (await repository.getSyncCursor('settings')) ?? createDefaultSyncCursor('settings', nowISO);
        const settingsRes = await transport.pullDelta(
          'settings',
          {
            lastPulledAt: settingsCursor.lastPulledAt,
            lastPulledId: settingsCursor.lastPulledId,
          },
          10
        );
        if (settingsRes.ok && settingsRes.rows.length > 0) {
          const latest = settingsRes.rows[settingsRes.rows.length - 1];
          if (!protectedKeys.has(`settings|${agencyId}`)) {
            localDb = {
              ...localDb,
              settings: fromRemoteRow('settings', latest) as unknown as LedgerDatabase['settings'],
            };
            dbMutated = true;
            result.pulled += 1;
          }
          await repository.setSyncCursor({
            key: 'settings',
            lastPulledAt: latest.server_updated_at,
            lastPulledId: latest.id,
            updatedAt: nowISO,
          });
        }
      }

      if (dbMutated) {
        localDb = { ...localDb, agencyId };
        const saveRes = await repository.saveDatabase(localDb);
        if (!saveRes.ok) {
          return { ...result, status: 'error', message: saveRes.error };
        }
        onRemoteDbApplied?.(localDb);
      }

      if (result.status === 'error') {
        return result;
      }
      if (result.conflicts > 0 || result.forbidden > 0) {
        result.status = 'conflict';
      } else if (result.retrying > 0) {
        result.status = 'error';
      } else {
        result.status = 'synced';
      }
      return result;
    } finally {
      running = false;
    }
  }

  return {
    syncNow,
    isRunning: () => running,
  };
}

/** Attach online / visibilitychange listeners to trigger sync automatically on reconnect. */
export function createSyncLifecycleController(engine: SyncEngine): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const triggerReconnectSync = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void engine.syncNow({ ignoreBackoff: true });
  };

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      triggerReconnectSync();
    }
  };

  window.addEventListener('online', triggerReconnectSync);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  return () => {
    window.removeEventListener('online', triggerReconnectSync);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  };
}
