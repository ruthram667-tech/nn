import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createIndexedDbAdapter, IDB_VERSION, SYNC_OUTBOX_STORE, SYNC_STATE_STORE } from '../indexedDb';
import {
  buildOutboxItem,
  computeBackoffDelayMs,
  createDefaultSyncCursor,
  getSyncPriority,
  sortOutboxByPriority,
} from '../syncOutbox';
import { DB_STORAGE_KEY, runMigrations } from '../storage';
import { createEmptyDatabase } from '../../domain/seed';
import { TEST_LEDGER_DATE, createTestLedgerFixture } from '../../domain/__tests__/ledger-fixture';
import { computePartyBill } from '../../domain/calculations';

function createMockStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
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

describe('Phase 9A: Schema v5 & Local Sync Outbox (zero network calls)', () => {
  it('assigns correct push priorities (Billing & Cash Book first) and sorts FIFO within priority', () => {
    expect(getSyncPriority('parties')).toBe(1);
    expect(getSyncPriority('skippedDeliveries')).toBe(1);
    expect(getSyncPriority('extras')).toBe(1);
    expect(getSyncPriority('payments')).toBe(1);
    expect(getSyncPriority('cashHeads')).toBe(1);
    expect(getSyncPriority('cashEntries')).toBe(1);

    expect(getSyncPriority('purchases')).toBe(2);
    expect(getSyncPriority('employeeSupplies')).toBe(2);
    expect(getSyncPriority('employeeReturns')).toBe(2);
    expect(getSyncPriority('attendance')).toBe(2);

    expect(getSyncPriority('publications')).toBe(3);
    expect(getSyncPriority('rateRules')).toBe(3);
    expect(getSyncPriority('employees')).toBe(3);
    expect(getSyncPriority('settings')).toBe(3);

    expect(getSyncPriority('auditLogs')).toBe(4);

    const a = buildOutboxItem({
      table: 'auditLogs',
      recordId: 'aud-1',
      operation: 'upsert',
      payload: { id: 'aud-1' },
      now: '2026-12-01T01:00:00Z',
    });
    const b = buildOutboxItem({
      table: 'publications',
      recordId: 'pub-1',
      operation: 'upsert',
      payload: { id: 'pub-1' },
      now: '2026-12-01T02:00:00Z',
    });
    const c = buildOutboxItem({
      table: 'purchases',
      recordId: 'pur-1',
      operation: 'upsert',
      payload: { id: 'pur-1' },
      now: '2026-12-01T03:00:00Z',
    });
    const d1 = buildOutboxItem({
      table: 'payments',
      recordId: 'pay-1',
      operation: 'upsert',
      payload: { id: 'pay-1' },
      now: '2026-12-01T05:00:00Z',
    });
    const d2 = buildOutboxItem({
      table: 'cashEntries',
      recordId: 'cb-1',
      operation: 'upsert',
      payload: { id: 'cb-1' },
      now: '2026-12-01T04:00:00Z',
    });

    const sorted = sortOutboxByPriority([a, b, c, d1, d2]);
    expect(sorted.map((x) => x.recordId)).toEqual(['cb-1', 'pay-1', 'pur-1', 'pub-1', 'aud-1']);
    expect(d1.clientMutationId).not.toBe(d2.clientMutationId);
    expect(d1.baseVersion).toBe(1);
    expect(d1.status).toBe('pending');
  });

  it('computes exponential retry backoff schedule capped at 5 minutes', () => {
    expect(computeBackoffDelayMs(0)).toBe(5_000);
    expect(computeBackoffDelayMs(1)).toBe(15_000);
    expect(computeBackoffDelayMs(2)).toBe(60_000);
    expect(computeBackoffDelayMs(3)).toBe(300_000);
    expect(computeBackoffDelayMs(10)).toBe(300_000);
  });

  it('migrates schema v4 -> v5 preserving all records and backfilling sync metadata', () => {
    const v4 = { ...createTestLedgerFixture(), schemaVersion: 4, setupCompleted: true };
    const migrated = runMigrations(v4);
    expect(migrated.schemaVersion).toBe(5);
    expect(migrated.parties.length).toBe(v4.parties.length);
    expect(migrated.parties[0].version).toBe(1);
    expect(migrated.parties[0].deletedAt).toBeNull();
    expect(migrated.parties[0].syncStatus).toBe('pending');
    expect(migrated.payments[0].version).toBe(1);
    expect(migrated.payments[0].deletedAt).toBeNull();

    const neel = migrated.parties.find((p) => p.id === 'neelakandan')!;
    expect(computePartyBill(neel, TEST_LEDGER_DATE, migrated).newBalancePaise).toBe(149500);
  });

  it('upgrades an existing IndexedDB v1 database to v2 with zero loss and persists outbox/cursor state', async () => {
    expect(IDB_VERSION).toBe(2);
    const idbFactory = new IDBFactory();
    const dbName = `idb-v1-to-v2-${Date.now()}`;

    // Simulate an existing v1 IndexedDB with v4 ledger data
    await new Promise<void>((resolve, reject) => {
      const req = idbFactory.open(dbName, 1);
      req.onupgradeneeded = () => {
        const idb = req.result;
        idb.createObjectStore('meta', { keyPath: 'key' });
        idb.createObjectStore('backups', { keyPath: 'id' });
        for (const t of [
          'users',
          'publications',
          'rateRules',
          'employees',
          'employeeSupplies',
          'employeeReturns',
          'attendance',
          'salaryAdvances',
          'extras',
          'parties',
          'skippedDeliveries',
          'purchases',
          'supplies',
          'returns',
          'payments',
          'cashHeads',
          'cashEntries',
          'auditLogs',
        ]) {
          idb.createObjectStore(t, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const idb = req.result;
        const v4 = { ...createTestLedgerFixture(), schemaVersion: 4, setupCompleted: true };
        const tx = idb.transaction(['meta', 'parties', 'payments', 'supplies'], 'readwrite');
        tx.objectStore('meta').put({
          key: 'db_meta',
          schemaVersion: 4,
          createdAt: v4.createdAt,
          updatedAt: v4.updatedAt,
          setupCompleted: true,
          settings: v4.settings,
          partyNameHistory: v4.partyNameHistory,
        });
        for (const p of v4.parties) tx.objectStore('parties').put(p);
        for (const p of v4.payments) tx.objectStore('payments').put(p);
        for (const s of v4.supplies) tx.objectStore('supplies').put(s);
        tx.oncomplete = () => {
          idb.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const storage = createMockStorage();
    const adapter = createIndexedDbAdapter({
      dbName,
      getIndexedDB: () => idbFactory,
      getLocalStorage: () => storage,
    });

    const loadRes = await adapter.loadDatabaseResult();
    expect(loadRes.ok).toBe(true);
    if (!loadRes.ok) return;
    expect(loadRes.migratedFromVersion).toBe(4);
    expect(loadRes.preMigrationBackupSaved).toBe(true);
    expect(loadRes.db.schemaVersion).toBe(5);
    expect(loadRes.db.parties.length).toBeGreaterThan(0);
    expect(loadRes.db.payments.length).toBeGreaterThan(0);

    // Pre-migration backup snapshot saved in IndexedDB
    const backups = await adapter.listBackups();
    expect(backups.some((b) => b.reason === 'pre_migration' && b.schemaVersion === 4)).toBe(true);

    // Verify new object stores exist in upgraded IndexedDB
    await new Promise<void>((resolve, reject) => {
      const checkReq = idbFactory.open(dbName, 2);
      checkReq.onsuccess = () => {
        const names = checkReq.result.objectStoreNames;
        expect(names.contains(SYNC_OUTBOX_STORE)).toBe(true);
        expect(names.contains(SYNC_STATE_STORE)).toBe(true);
        checkReq.result.close();
        resolve();
      };
      checkReq.onerror = () => reject(checkReq.error);
    });

    // Outbox CRUD + priority ordering + status filter
    const itemAudit = buildOutboxItem({
      table: 'auditLogs',
      recordId: 'a1',
      operation: 'upsert',
      payload: { id: 'a1' },
    });
    const itemPayment = buildOutboxItem({
      table: 'payments',
      recordId: 'p1',
      operation: 'upsert',
      payload: { id: 'p1', amountPaise: 50000 },
      changedFields: ['amountPaise'],
    });
    expect((await adapter.enqueueOutboxItems([itemAudit, itemPayment])).ok).toBe(true);

    const allPending = await adapter.listOutboxItems('pending');
    expect(allPending.map((x) => x.recordId)).toEqual(['p1', 'a1']);

    expect(
      (
        await adapter.updateOutboxItem({
          ...itemPayment,
          status: 'conflict',
          retryCount: 1,
          lastError: 'Version mismatch',
        })
      ).ok
    ).toBe(true);
    expect((await adapter.listOutboxItems('conflict')).map((x) => x.recordId)).toEqual(['p1']);

    expect((await adapter.removeOutboxItems([itemAudit.id])).ok).toBe(true);
    expect(await adapter.listOutboxItems()).toHaveLength(1);

    // Cursor state + stable deviceId
    const cursor = {
      ...createDefaultSyncCursor('parties'),
      lastPulledAt: '2026-12-01T10:00:00Z',
      lastPulledId: 'cust-9',
    };
    expect((await adapter.setSyncCursor(cursor)).ok).toBe(true);
    expect(await adapter.getSyncCursor('parties')).toEqual(cursor);

    const dev1 = await adapter.getOrCreateDeviceId();
    const dev2 = await adapter.getOrCreateDeviceId();
    expect(dev1).toBe(dev2);
    expect(dev1.startsWith('dev-')).toBe(true);

    // clearAll wipes outbox and sync state cleanly too
    expect((await adapter.clearAll()).ok).toBe(true);
    expect(await adapter.listOutboxItems()).toEqual([]);
    expect(await adapter.getSyncCursor('parties')).toBeNull();
    adapter.close();
  });

  it('migrates legacy v4 localStorage payload to IndexedDB v5 cleanly while leaving localStorage untouched', async () => {
    const v4Raw = JSON.stringify({ ...createEmptyDatabase(), schemaVersion: 4, setupCompleted: true });
    const storage = createMockStorage({ [DB_STORAGE_KEY]: v4Raw });
    const adapter = createIndexedDbAdapter({
      dbName: `idb-ls-v4-v5-${Date.now()}`,
      getIndexedDB: () => new IDBFactory(),
      getLocalStorage: () => storage,
    });
    const res = await adapter.loadDatabaseResult();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.migratedFromVersion).toBe(4);
    expect(res.db.schemaVersion).toBe(5);
    expect(storage.getItem(DB_STORAGE_KEY)).toBe(v4Raw);
    adapter.close();
  });
});
