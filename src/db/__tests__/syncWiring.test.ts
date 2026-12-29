import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createIndexedDbAdapter } from '../indexedDb';
import {
  buildConflictFieldDiffs,
  canRetryConflictWithLocalValue,
  evaluateAgencyIsolation,
  queueAllLocalDataForCloudUpload,
  resolveConflictKeepServer,
  resolveConflictRetryLocal,
} from '../cloudSyncHelpers';
import {
  cloudSessionToAuthUser,
  cloudSignOut,
  readCachedCloudSession,
  writeCachedCloudSession,
  type CachedCloudSession,
} from '../supabaseAuth';
import { createSyncEngine, enqueueChangesForSync, type SyncTransport } from '../syncEngine';
import { toRemoteRow } from '../syncMappers';
import { getSupabaseClient, isCloudSyncConfigured } from '../supabaseClient';
import { buildOutboxItem } from '../syncOutbox';
import { createEmptyDatabase } from '../../domain/seed';
import type { LedgerDatabase, Party, SyncOutboxItem } from '../../domain/types';

const AGENCY_A = '11111111-1111-4111-8111-111111111111';
const AGENCY_B = '22222222-2222-4222-8222-222222222222';

function createMockStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
  };
}

async function setupAdapter() {
  const adapter = createIndexedDbAdapter({
    dbName: `sync-wiring-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    getIndexedDB: () => new IDBFactory(),
    getLocalStorage: () => createMockStorage(),
  });
  await adapter.loadDatabaseResult();
  return adapter;
}

function makeParty(overrides: Partial<Party> = {}): Party {
  return {
    id: overrides.id ?? 'cust-1',
    nameTa: overrides.nameTa ?? 'Kumar Shop',
    nameEn: overrides.nameEn ?? 'Kumar Shop',
    phone: overrides.phone ?? '9876543210',
    area: overrides.area ?? 'Market',
    isHome: false,
    isIndividualHouse: false,
    commissionBps: 500,
    publicationCommissionBps: {},
    openingBalancePaise: 25000,
    openingBalanceDate: '2026-12-01',
    defaultQty: { 'pub-1': 2 },
    sortOrder: 1,
    active: true,
    updatedAt: '2026-12-01T06:00:00.000Z',
    version: 1,
    deletedAt: null,
    syncStatus: 'synced',
    ...overrides,
  };
}

describe('Phase 9D: Sync Wiring, Auth Cache, Agency Guard & Conflict Review', () => {
  it('prevents pull-to-outbox echo loop when remote updates are applied via silent callback', async () => {
    const adapter = await setupAdapter();
    const initialDb = createEmptyDatabase();
    initialDb.agencyId = AGENCY_A;
    await adapter.saveDatabase(initialDb);

    let lastAppliedDb: LedgerDatabase | null = null;
    const silentSet = new WeakSet<LedgerDatabase>();

    const remoteParty = makeParty({ id: 'cust-remote-1', nameEn: 'Remote Added Shop', version: 2 });
    const transport: SyncTransport = {
      fetchRow: async () => ({ ok: true, row: null }),
      upsertRow: async (_t, row) => ({ ok: true, row }),
      pullDelta: async (remoteTable) => {
        if (remoteTable === 'parties') {
          return {
            ok: true,
            rows: [
              {
                ...toRemoteRow('parties', remoteParty as unknown as Record<string, unknown>, AGENCY_A),
                id: remoteParty.id,
                server_updated_at: '2026-12-01T10:00:00.000Z',
              },
            ],
          };
        }
        return { ok: true, rows: [] };
      },
      fetchStaffEmployeeDirectory: async () => ({ ok: true, rows: [] }),
      fetchAgencyHeader: async () => ({ ok: true, row: null }),
    };

    const engine = createSyncEngine({
      repository: adapter,
      transport,
      agencyId: AGENCY_A,
      userRole: 'owner',
      onRemoteDbApplied: (nextDb) => {
        silentSet.add(nextDb);
        lastAppliedDb = nextDb;
      },
    });

    const res = await engine.syncNow();
    expect(res.status).toBe('synced');
    expect(res.pulled).toBe(1);
    expect(lastAppliedDb).not.toBeNull();
    expect(silentSet.has(lastAppliedDb!)).toBe(true);

    // Simulating AppContext flushPendingSaves guard: silent remote DBs MUST NOT re-enqueue
    const echoed = silentSet.has(lastAppliedDb!)
      ? 0
      : await enqueueChangesForSync(initialDb, lastAppliedDb!, adapter, {
          enabled: true,
          agencyId: AGENCY_A,
        });
    expect(echoed).toBe(0);
    expect(await adapter.listOutboxItems()).toHaveLength(0);
    adapter.close();
  });

  it('captures _prevQuantity on employeeSupplies & employeeReturns edits and soft-deletes', async () => {
    const adapter = await setupAdapter();
    const prevDb: LedgerDatabase = {
      ...createEmptyDatabase(),
      agencyId: AGENCY_A,
      employeeSupplies: [
        {
          id: 'es-1',
          date: '2026-12-01',
          employeeId: 'emp-1',
          publicationId: 'pub-1',
          quantity: 25,
          updatedAt: '2026-12-01T06:00:00.000Z',
          version: 1,
        },
        {
          id: 'es-2',
          date: '2026-12-01',
          employeeId: 'emp-2',
          publicationId: 'pub-1',
          quantity: 12,
          updatedAt: '2026-12-01T06:00:00.000Z',
          version: 1,
        },
      ],
      employeeReturns: [
        {
          id: 'er-1',
          date: '2026-12-01',
          employeeId: 'emp-1',
          publicationId: 'pub-1',
          quantity: 6,
          updatedAt: '2026-12-01T06:00:00.000Z',
          version: 1,
        },
        {
          id: 'er-2',
          date: '2026-12-01',
          employeeId: 'emp-2',
          publicationId: 'pub-1',
          quantity: 4,
          updatedAt: '2026-12-01T06:00:00.000Z',
          version: 1,
        },
      ],
    };

    const nextDb: LedgerDatabase = {
      ...prevDb,
      // Edit es-1 (25 -> 10), delete es-2 (12 -> removed)
      employeeSupplies: [{ ...prevDb.employeeSupplies[0], quantity: 10 }],
      // Edit er-1 (6 -> 2), delete er-2 (4 -> removed)
      employeeReturns: [{ ...prevDb.employeeReturns[0], quantity: 2 }],
    };

    const queued = await enqueueChangesForSync(prevDb, nextDb, adapter, {
      enabled: true,
      agencyId: AGENCY_A,
      now: '2026-12-01T09:00:00.000Z',
    });
    expect(queued).toBe(4);

    const outbox = await adapter.listOutboxItems();
    const es1 = outbox.find((i) => i.recordId === 'es-1')!;
    const es2 = outbox.find((i) => i.recordId === 'es-2')!;
    const er1 = outbox.find((i) => i.recordId === 'er-1')!;
    const er2 = outbox.find((i) => i.recordId === 'er-2')!;

    expect(es1.payload?._prevQuantity).toBe(25);
    expect(es2.operation).toBe('delete');
    expect(es2.payload?._prevQuantity).toBe(12);
    expect(es2.payload?.deletedAt).toBe('2026-12-01T09:00:00.000Z');

    expect(er1.payload?._prevQuantity).toBe(6);
    expect(er2.operation).toBe('delete');
    expect(er2.payload?._prevQuantity).toBe(4);
    expect(er2.payload?.deletedAt).toBe('2026-12-01T09:00:00.000Z');
    adapter.close();
  });

  it('pushes employeeReturns (8->4) before employeeSupplies decrease (10->5) even when supply was queued first', async () => {
    const adapter = await setupAdapter();
    const pushOrder: Array<{ table: string; qty: number; hasPrevQtyHint: boolean }> = [];

    const transport: SyncTransport = {
      fetchRow: async () => ({ ok: true, row: null }),
      upsertRow: async (remoteTable, row) => {
        pushOrder.push({
          table: remoteTable,
          qty: Number(row.quantity),
          hasPrevQtyHint: '_prevQuantity' in row,
        });
        return { ok: true, row: { ...row, server_updated_at: '2026-12-01T10:00:00.000Z' } };
      },
      pullDelta: async () => ({ ok: true, rows: [] }),
      fetchStaffEmployeeDirectory: async () => ({ ok: true, rows: [] }),
      fetchAgencyHeader: async () => ({ ok: true, row: null }),
    };

    const supplyDb: LedgerDatabase = {
      ...createEmptyDatabase(),
      agencyId: AGENCY_A,
      employeeSupplies: [
        {
          id: 'es-10-5',
          date: '2026-12-01',
          employeeId: 'emp-1',
          publicationId: 'pub-1',
          quantity: 10,
          updatedAt: '2026-12-01T06:00:00.000Z',
          version: 1,
        },
      ],
      employeeReturns: [
        {
          id: 'er-8-4',
          date: '2026-12-01',
          employeeId: 'emp-1',
          publicationId: 'pub-1',
          quantity: 8,
          updatedAt: '2026-12-01T06:00:00.000Z',
          version: 1,
        },
      ],
    };
    const supplyAfter: LedgerDatabase = {
      ...supplyDb,
      employeeSupplies: [{ ...supplyDb.employeeSupplies[0], quantity: 5 }],
    };
    const returnAfter: LedgerDatabase = {
      ...supplyAfter,
      employeeReturns: [{ ...supplyAfter.employeeReturns[0], quantity: 4 }],
    };
    await adapter.saveDatabase(returnAfter);

    // Enqueue supply decrease FIRST (earlier timestamp) and return decrease SECOND
    await enqueueChangesForSync(supplyDb, supplyAfter, adapter, {
      enabled: true,
      agencyId: AGENCY_A,
      now: '2026-12-01T07:00:00.000Z',
    });
    await enqueueChangesForSync(supplyAfter, returnAfter, adapter, {
      enabled: true,
      agencyId: AGENCY_A,
      now: '2026-12-01T07:01:00.000Z',
    });

    const engine = createSyncEngine({
      repository: adapter,
      transport,
      agencyId: AGENCY_A,
      userRole: 'owner',
    });
    const res = await engine.syncNow();
    expect(res.status).toBe('synced');
    expect(pushOrder).toEqual([
      { table: 'employee_returns', qty: 4, hasPrevQtyHint: false },
      { table: 'employee_supplies', qty: 5, hasPrevQtyHint: false },
    ]);
    adapter.close();
  });

  it('guards against cross-agency merge and allows Owner attach-local queueing', async () => {
    const adapter = await setupAdapter();

    // Empty unlinked local DB -> safe
    const empty = createEmptyDatabase();
    expect(evaluateAgencyIsolation(empty, AGENCY_A)).toBe('safe_empty_local');

    // Same agency -> safe
    expect(evaluateAgencyIsolation({ ...empty, agencyId: AGENCY_A }, AGENCY_A)).toBe('safe_same_agency');

    // Unlinked local DB with meaningful data -> prompt attach/replace
    const localWithData: LedgerDatabase = {
      ...empty,
      parties: [makeParty({ id: 'p-local-1' })],
    };
    expect(evaluateAgencyIsolation(localWithData, AGENCY_A)).toBe('confirm_attach_local');

    // Different existing agencyId -> strictly block silent merge!
    const agencyADb: LedgerDatabase = { ...localWithData, agencyId: AGENCY_A };
    expect(evaluateAgencyIsolation(agencyADb, AGENCY_B)).toBe('confirm_switch_agency');

    // Attaching unlinked local data tags agencyId and enqueues parties + settings
    const { db: taggedDb, queuedCount } = await queueAllLocalDataForCloudUpload(
      localWithData,
      AGENCY_A,
      adapter,
      '2026-12-01T10:00:00.000Z'
    );
    expect(taggedDb.agencyId).toBe(AGENCY_A);
    expect(queuedCount).toBe(2); // 1 party + settings
    adapter.close();
  });

  it('supports Conflict Review formatting, Keep Server, Retry with latest baseVersion, and blocks forbidden/23514 retries', async () => {
    const adapter = await setupAdapter();
    const localParty = makeParty({ id: 'cust-c1', phone: '2222222222', openingBalancePaise: 50000, version: 1 });
    const serverParty = makeParty({ id: 'cust-c1', phone: '9999999999', openingBalancePaise: 75000, version: 4 });

    const conflictItem: SyncOutboxItem = {
      ...buildOutboxItem({
        table: 'parties',
        recordId: 'cust-c1',
        operation: 'upsert',
        payload: localParty as unknown as Record<string, unknown>,
        changedFields: ['phone', 'openingBalancePaise'],
        baseVersion: 1,
      }),
      status: 'conflict',
      serverSnapshot: serverParty as unknown as Record<string, unknown>,
      lastError: 'Conflict on field(s): phone',
    };

    // Human-readable paise formatting (₹, never raw integer paise or JSON)
    const diffs = buildConflictFieldDiffs(conflictItem);
    const balDiff = diffs.find((d) => d.field === 'openingBalancePaise');
    expect(balDiff?.localValue).toContain('₹500');
    expect(balDiff?.serverValue).toContain('₹750');
    expect(canRetryConflictWithLocalValue(conflictItem)).toBe(true);

    // Retry with My Value updates baseVersion to server version 4
    await adapter.enqueueOutboxItems([conflictItem]);
    const retryRes = await resolveConflictRetryLocal(conflictItem, adapter);
    expect(retryRes.ok).toBe(true);
    const requeued = (await adapter.listOutboxItems('pending')).find((i) => i.id === conflictItem.id)!;
    expect(requeued.baseVersion).toBe(4);
    expect(requeued.retryCount).toBe(0);

    // Keep Server removes outbox item and applies server snapshot locally
    const curDb = { ...createEmptyDatabase(), parties: [localParty] };
    const afterKeep = await resolveConflictKeepServer(requeued, curDb, adapter);
    expect(afterKeep.parties[0].phone).toBe('9999999999');
    expect(afterKeep.parties[0].openingBalancePaise).toBe(75000);
    expect(await adapter.listOutboxItems()).toHaveLength(0);

    // Forbidden (403) and 23514 constraint errors MUST block Retry with My Value
    const forbiddenItem: SyncOutboxItem = {
      ...conflictItem,
      id: 'out-forb-1',
      status: 'forbidden',
      lastError: 'Forbidden (RLS denied): row-level security policy',
    };
    const tallyItem: SyncOutboxItem = {
      ...conflictItem,
      id: 'out-tally-1',
      status: 'conflict',
      lastError: 'new row violates check constraint "chk_purchases_tally_override" (23514)',
    };
    expect(canRetryConflictWithLocalValue(forbiddenItem)).toBe(false);
    expect(canRetryConflictWithLocalValue(tallyItem)).toBe(false);
    expect((await resolveConflictRetryLocal(forbiddenItem, adapter)).ok).toBe(false);
    adapter.close();
  });

  it('caches minimal offline session without dropping role/agencyId and preserves IndexedDB on sign out', async () => {
    const storage = createMockStorage();
    const session: CachedCloudSession = {
      userId: 'user-staff-1',
      email: 'staff@agency.com',
      agentName: 'Karthik',
      agencyId: AGENCY_A,
      agencyName: 'City News Agency',
      role: 'staff',
      lastVerifiedAt: '2026-12-01T08:00:00.000Z',
    };

    writeCachedCloudSession(session, storage);
    const restored = readCachedCloudSession(storage);
    expect(restored).toEqual(session);
    expect(restored?.role).toBe('staff');
    expect(restored?.agencyId).toBe(AGENCY_A);

    const uiUser = cloudSessionToAuthUser(restored!);
    expect(uiUser.role).toBe('staff');
    expect(uiUser.displayName).toBe('Karthik');

    // Simulate pending outbox items surviving Sign Out untouched
    const adapter = await setupAdapter();
    await adapter.enqueueOutboxItems([
      buildOutboxItem({
        table: 'payments',
        recordId: 'pay-pending-1',
        operation: 'upsert',
        payload: { id: 'pay-pending-1', amountPaise: 30000 },
      }),
    ]);
    await cloudSignOut(); // Must NOT touch IndexedDB!
    const remainingOutbox = await adapter.listOutboxItems('pending');
    expect(remainingOutbox).toHaveLength(1);
    expect(remainingOutbox[0].recordId).toBe('pay-pending-1');
    adapter.close();
  });

  it('keeps pure offline-only behavior when Supabase env vars are unset', () => {
    expect(isCloudSyncConfigured()).toBe(false);
    expect(getSupabaseClient()).toBeNull();
  });
});
