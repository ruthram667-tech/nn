import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createIndexedDbAdapter } from '../indexedDb';
import {
  BACKUPS_STORAGE_KEY,
  DB_STORAGE_KEY,
  MAX_LOCAL_BACKUPS,
  PRE_MIGRATION_BACKUP_KEY,
  validateBackupPayload,
} from '../storage';
import { createEmptyDatabase } from '../../domain/seed';
import { computePartyBill } from '../../domain/calculations';
import { TEST_LEDGER_DATE, createTestLedgerFixture } from '../../domain/__tests__/ledger-fixture';
import type { BackupSnapshot, LedgerDatabase } from '../../domain/types';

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

function makeTestDbName(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function byId<T extends { id: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.id.localeCompare(b.id));
}

describe('Phase 2: IndexedDB adapter & safe localStorage migration', () => {
  it('initializes an empty v4 database on a brand-new install and round-trips all tables', async () => {
    const idbFactory = new IDBFactory();
    const storage = createMockStorage();
    const dbName = makeTestDbName('idb-empty');

    const adapter = createIndexedDbAdapter({
      dbName,
      getIndexedDB: () => idbFactory,
      getLocalStorage: () => storage,
    });

    const firstLoad = await adapter.loadDatabaseResult();
    expect(firstLoad.ok).toBe(true);
    if (!firstLoad.ok) return;
    expect(firstLoad.migratedFromVersion).toBeUndefined();
    expect(firstLoad.db.schemaVersion).toBe(6);
    expect(firstLoad.db.parties).toEqual([]);

    const populated: LedgerDatabase = {
      ...createTestLedgerFixture(),
      schemaVersion: 6,
      setupCompleted: true,
      employeeSupplies: [
        {
          id: 'es-1',
          date: TEST_LEDGER_DATE,
          employeeId: 'emp-1',
          publicationId: 'dinakaran',
          quantity: 12,
          updatedAt: '2026-12-01T07:00:00Z',
        },
      ],
      employeeReturns: [
        {
          id: 'er-1',
          date: TEST_LEDGER_DATE,
          employeeId: 'emp-1',
          publicationId: 'dinakaran',
          quantity: 2,
          updatedAt: '2026-12-01T09:00:00Z',
        },
      ],
      skippedDeliveries: [
        {
          id: 'sk-1',
          date: '2026-12-02',
          partyId: 'neelakandan',
          note: 'Out of town',
          updatedAt: '2026-12-01T10:00:00Z',
        },
      ],
    };

    const saveRes = await adapter.saveDatabase(populated);
    expect(saveRes.ok).toBe(true);
    adapter.close();

    // Fresh adapter instance reads persisted records back from IndexedDB
    const reloadedAdapter = createIndexedDbAdapter({
      dbName,
      getIndexedDB: () => idbFactory,
      getLocalStorage: () => storage,
    });
    const secondLoad = await reloadedAdapter.loadDatabaseResult();
    expect(secondLoad.ok).toBe(true);
    if (!secondLoad.ok) return;
    expect(secondLoad.db.parties).toEqual(populated.parties);
    expect(byId(secondLoad.db.supplies)).toEqual(byId(populated.supplies));
    expect(byId(secondLoad.db.payments)).toEqual(byId(populated.payments));
    expect(byId(secondLoad.db.employeeSupplies)).toEqual(byId(populated.employeeSupplies));
    expect(byId(secondLoad.db.employeeReturns)).toEqual(byId(populated.employeeReturns));
    expect(byId(secondLoad.db.skippedDeliveries)).toEqual(byId(populated.skippedDeliveries));
    expect(secondLoad.db.settings).toEqual(populated.settings);
    reloadedAdapter.close();
  });

  it('persists incremental diff updates (add, edit, delete) accurately', async () => {
    const idbFactory = new IDBFactory();
    const storage = createMockStorage();
    const dbName = makeTestDbName('idb-diff');
    const adapter = createIndexedDbAdapter({
      dbName,
      getIndexedDB: () => idbFactory,
      getLocalStorage: () => storage,
    });

    await adapter.loadDatabaseResult();
    const base = { ...createTestLedgerFixture(), schemaVersion: 4 };
    expect((await adapter.saveDatabase(base)).ok).toBe(true);

    const updatedParty = { ...base.parties[0], area: 'Updated Main Bazaar' };
    const removedPartyId = base.parties[1].id;
    const addedParty = {
      ...base.parties[0],
      id: 'party-new-99',
      nameEn: 'New Corner Shop',
      nameTa: 'New Corner Shop',
      area: 'East Road',
    };

    const next: LedgerDatabase = {
      ...base,
      updatedAt: '2026-12-02T08:00:00Z',
      parties: [updatedParty, ...base.parties.slice(2), addedParty],
    };
    expect((await adapter.saveDatabase(next)).ok).toBe(true);
    adapter.close();

    const fresh = createIndexedDbAdapter({
      dbName,
      getIndexedDB: () => idbFactory,
      getLocalStorage: () => storage,
    });
    const loadRes = await fresh.loadDatabaseResult();
    expect(loadRes.ok).toBe(true);
    if (!loadRes.ok) return;

    expect(loadRes.db.parties.find((p) => p.id === updatedParty.id)?.area).toBe(
      'Updated Main Bazaar'
    );
    expect(loadRes.db.parties.some((p) => p.id === removedPartyId)).toBe(false);
    expect(loadRes.db.parties.some((p) => p.id === 'party-new-99')).toBe(true);
    fresh.close();
  });

  it('migrates v3 localStorage data safely once, verifies write, keeps localStorage untouched, and never re-migrates', async () => {
    const idbFactory = new IDBFactory();
    const v3Db = { ...createTestLedgerFixture(), schemaVersion: 3, setupCompleted: true };
    const rawV3 = JSON.stringify(v3Db);
    const legacyBackup: BackupSnapshot = {
      id: 'bak-legacy-1',
      createdAt: '2026-12-01T08:00:00Z',
      label: 'Legacy Snapshot',
      reason: 'manual',
      schemaVersion: 3,
      data: createEmptyDatabase(),
    };
    const storage = createMockStorage({
      [DB_STORAGE_KEY]: rawV3,
      [BACKUPS_STORAGE_KEY]: JSON.stringify([legacyBackup]),
    });
    const dbName = makeTestDbName('idb-migrate');

    const adapter = createIndexedDbAdapter({
      dbName,
      getIndexedDB: () => idbFactory,
      getLocalStorage: () => storage,
    });

    const loadRes = await adapter.loadDatabaseResult();
    expect(loadRes.ok).toBe(true);
    if (!loadRes.ok) return;

    expect(loadRes.migratedFromVersion).toBe(3);
    expect(loadRes.preMigrationBackupSaved).toBe(true);
    expect(loadRes.db.schemaVersion).toBe(6);

    // Balance matches exactly after v3 localStorage -> v4 IndexedDB migration
    const neel = loadRes.db.parties.find((p) => p.id === 'neelakandan')!;
    expect(computePartyBill(neel, TEST_LEDGER_DATE, loadRes.db).newBalancePaise).toBe(149500);

    // Original localStorage payload AND pre-migration backup remain intact!
    expect(storage.getItem(DB_STORAGE_KEY)).toBe(rawV3);
    const preLocal = storage.getItem(PRE_MIGRATION_BACKUP_KEY);
    expect(preLocal).not.toBeNull();
    expect(JSON.parse(preLocal!).rawJson).toBe(rawV3);

    // Both legacy backup and new pre_migration snapshot are present in IndexedDB
    const backups = await adapter.listBackups();
    expect(backups.some((b) => b.reason === 'pre_migration')).toBe(true);
    expect(backups.some((b) => b.id === 'bak-legacy-1')).toBe(true);

    // Save newer data into IndexedDB
    const editedDb: LedgerDatabase = {
      ...loadRes.db,
      settings: { ...loadRes.db.settings, agencyNameEn: 'IndexedDB Updated Agency' },
    };
    expect((await adapter.saveDatabase(editedDb)).ok).toBe(true);
    adapter.close();

    // Reloading must read from IndexedDB and NOT overwrite with stale localStorage data
    const secondAdapter = createIndexedDbAdapter({
      dbName,
      getIndexedDB: () => idbFactory,
      getLocalStorage: () => storage,
    });
    const secondLoad = await secondAdapter.loadDatabaseResult();
    expect(secondLoad.ok).toBe(true);
    if (!secondLoad.ok) return;
    expect(secondLoad.migratedFromVersion).toBeUndefined();
    expect(secondLoad.db.settings.agencyNameEn).toBe('IndexedDB Updated Agency');
    secondAdapter.close();
  });

  it('never deletes or overwrites localStorage if JSON is corrupt or IndexedDB fails mid-migration', async () => {
    const idbFactory = new IDBFactory();

    // Case 1: corrupt localStorage JSON
    const corruptStorage = createMockStorage({ [DB_STORAGE_KEY]: '{broken-json' });
    const corruptAdapter = createIndexedDbAdapter({
      dbName: makeTestDbName('idb-corrupt'),
      getIndexedDB: () => idbFactory,
      getLocalStorage: () => corruptStorage,
    });
    const corruptRes = await corruptAdapter.loadDatabaseResult();
    expect(corruptRes.ok).toBe(false);
    if (!corruptRes.ok) expect(corruptRes.rawData).toBe('{broken-json');
    expect(corruptStorage.getItem(DB_STORAGE_KEY)).toBe('{broken-json');
    corruptAdapter.close();

    // Case 2: IndexedDB write throws mid-migration
    const v3Raw = JSON.stringify({ ...createTestLedgerFixture(), schemaVersion: 3 });
    const storage = createMockStorage({ [DB_STORAGE_KEY]: v3Raw });
    let writes = 0;
    const failingAdapter = createIndexedDbAdapter({
      dbName: makeTestDbName('idb-fail-mig'),
      getIndexedDB: () => idbFactory,
      getLocalStorage: () => storage,
      onBeforeWriteRecord: () => {
        writes += 1;
        if (writes === 3) throw new Error('Simulated QuotaExceededError mid-migration');
      },
    });
    const failRes = await failingAdapter.loadDatabaseResult();
    expect(failRes.ok).toBe(false);
    if (!failRes.ok) {
      expect(failRes.error).toContain('QuotaExceededError');
      expect(failRes.rawData).toBe(v3Raw);
    }
    // Original localStorage copy MUST remain completely untouched!
    expect(storage.getItem(DB_STORAGE_KEY)).toBe(v3Raw);
    failingAdapter.close();
  });

  it('surfaces a clear error when IndexedDB is unavailable or blocked', async () => {
    const rawV3 = JSON.stringify({ ...createTestLedgerFixture(), schemaVersion: 3 });
    const storage = createMockStorage({ [DB_STORAGE_KEY]: rawV3 });

    const missingAdapter = createIndexedDbAdapter({
      dbName: makeTestDbName('idb-missing'),
      getIndexedDB: () => undefined,
      getLocalStorage: () => storage,
    });
    const loadMissing = await missingAdapter.loadDatabaseResult();
    expect(loadMissing.ok).toBe(false);
    if (!loadMissing.ok) {
      expect(loadMissing.error).toMatch(/IndexedDB is not available/i);
      expect(loadMissing.rawData).toBe(rawV3);
    }
    const saveMissing = await missingAdapter.saveDatabase(createEmptyDatabase());
    expect(saveMissing.ok).toBe(false);

    const blockedAdapter = createIndexedDbAdapter({
      dbName: makeTestDbName('idb-blocked'),
      getIndexedDB: () => {
        throw new Error('SecurityError: Access to IndexedDB denied');
      },
      getLocalStorage: () => storage,
    });
    const loadBlocked = await blockedAdapter.loadDatabaseResult();
    expect(loadBlocked.ok).toBe(false);
    if (!loadBlocked.ok) {
      expect(loadBlocked.error).toContain('SecurityError');
    }
  });

  it('supports Backup & Restore parity (caps snapshots, validates JSON round-trip, clears cleanly)', async () => {
    const idbFactory = new IDBFactory();
    const storage = createMockStorage();
    const adapter = createIndexedDbAdapter({
      dbName: makeTestDbName('idb-backups'),
      getIndexedDB: () => idbFactory,
      getLocalStorage: () => storage,
    });
    await adapter.loadDatabaseResult();

    // Save 16 distinct snapshots -> capped at MAX_LOCAL_BACKUPS (14), newest first
    for (let i = 1; i <= MAX_LOCAL_BACKUPS + 2; i++) {
      const snapDb = createEmptyDatabase();
      snapDb.settings.agencyNameEn = `Agency #${i}`;
      snapDb.updatedAt = `2026-12-${String(Math.min(i, 28)).padStart(2, '0')}T10:00:00Z`;
      const res = await adapter.createBackup(snapDb, `Snap ${i}`, 'manual');
      expect(res.ok).toBe(true);
    }
    const listed = await adapter.listBackups();
    expect(listed.length).toBeLessThanOrEqual(MAX_LOCAL_BACKUPS);

    // JSON export/import round-trip parity
    const fixture = { ...createTestLedgerFixture(), schemaVersion: 4 };
    const validated = validateBackupPayload(JSON.parse(JSON.stringify({ data: fixture })));
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect((await adapter.saveDatabase(validated.db, { forceFullWrite: true })).ok).toBe(true);
      const afterRestore = await adapter.loadDatabaseResult();
      expect(afterRestore.ok).toBe(true);
      if (afterRestore.ok) {
        expect(afterRestore.db.schemaVersion).toBe(6);
        expect(afterRestore.db.parties).toEqual(validated.db.parties);
        expect(byId(afterRestore.db.supplies)).toEqual(byId(validated.db.supplies));
      }
    }

    // clearAll wipes database & backups cleanly
    expect((await adapter.clearAll()).ok).toBe(true);
    expect(await adapter.listBackups()).toEqual([]);
    const postClearLoad = await adapter.loadDatabaseResult();
    expect(postClearLoad.ok).toBe(true);
    if (postClearLoad.ok) expect(postClearLoad.db.parties).toEqual([]);
    adapter.close();
  });

  it('handles 2,000 customers and 4,000 daily supply records smoothly in IndexedDB', async () => {
    const idbFactory = new IDBFactory();
    const storage = createMockStorage();
    const dbName = makeTestDbName('idb-scale');
    const adapter = createIndexedDbAdapter({
      dbName,
      getIndexedDB: () => idbFactory,
      getLocalStorage: () => storage,
    });
    await adapter.loadDatabaseResult();

    const db = createEmptyDatabase();
    db.parties = Array.from({ length: 2000 }, (_, i) => ({
      id: `cust-${i + 1}`,
      nameTa: `Customer ${i + 1}`,
      nameEn: `Customer ${i + 1}`,
      phone: `98765${String(i).padStart(5, '0')}`,
      area: `Route ${(i % 20) + 1}`,
      isHome: false,
      isIndividualHouse: true,
      commissionBps: 0,
      publicationCommissionBps: {},
      openingBalancePaise: i * 100,
      openingBalanceDate: '2026-12-01',
      defaultQty: {},
      sortOrder: i + 1,
      active: true,
    }));
    db.supplies = Array.from({ length: 4000 }, (_, i) => ({
      id: `sup-${i + 1}`,
      date: i < 2000 ? '2026-12-01' : '2026-12-02',
      partyId: `cust-${(i % 2000) + 1}`,
      publicationId: 'dinamalar',
      quantity: 1,
      updatedAt: '2026-12-02T06:00:00Z',
    }));

    expect((await adapter.saveDatabase(db)).ok).toBe(true);
    adapter.close();

    const reload = createIndexedDbAdapter({
      dbName,
      getIndexedDB: () => idbFactory,
      getLocalStorage: () => storage,
    });
    const res = await reload.loadDatabaseResult();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.db.parties).toHaveLength(2000);
    expect(res.db.supplies).toHaveLength(4000);
    expect(res.db.parties[1999].nameEn).toBe('Customer 2000');
    reload.close();
  });
});
