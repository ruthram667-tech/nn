import type {
  AgencySettings,
  BackupSnapshot,
  LedgerDatabase,
  LoadDatabaseResult,
  SaveResult,
  SyncCursorState,
  SyncOutboxItem,
} from '../domain/types';
import { CURRENT_SCHEMA_VERSION, createEmptyDatabase } from '../domain/seed';
import { deduplicateBackups, deduplicateDatabase } from '../domain/deduplicate';
import {
  BACKUPS_STORAGE_KEY,
  DB_STORAGE_KEY,
  MAX_LOCAL_BACKUPS,
  PRE_MIGRATION_BACKUP_KEY,
  runMigrations,
} from './storage';
import {
  SYNC_DEVICE_STATE_KEY,
  generateClientMutationId,
  sortOutboxByPriority,
} from './syncOutbox';

export const IDB_NAME = 'tn_news_agency_ledger_idb';
export const IDB_VERSION = 3;

const META_STORE = 'meta';
const BACKUPS_STORE = 'backups';
export const SYNC_OUTBOX_STORE = 'sync_outbox';
export const SYNC_STATE_STORE = 'sync_state';

const DB_META_KEY = 'db_meta';
const MIGRATION_META_KEY = 'migration_meta';
const RAW_PRE_MIGRATION_BACKUP_IDB_KEY = 'raw_pre_migration_backup';

const TABLE_NAMES = [
  'users',
  'publications',
  'rateRules',
  'employees',
  'employeeSupplies',
  'employeeReturns',
  'employeeSalesLogs',
  'attendance',
  'salaryAdvances',
  'extras',
  'parties',
  'commissionParties',
  'partySupplies',
  'partyPayments',
  'returnLogs',
  'monthlyBills',
  'skippedDeliveries',
  'purchases',
  'supplies',
  'returns',
  'payments',
  'cashHeads',
  'cashEntries',
  'auditLogs',
] as const;

type TableName = (typeof TABLE_NAMES)[number];

const DATE_INDEXED_TABLES = new Set<TableName>([
  'employeeSupplies',
  'employeeReturns',
  'employeeSalesLogs',
  'attendance',
  'salaryAdvances',
  'partySupplies',
  'partyPayments',
  'returnLogs',
  'skippedDeliveries',
  'purchases',
  'supplies',
  'returns',
  'payments',
  'cashEntries',
]);

interface StoredDbMeta {
  key: string;
  schemaVersion: number;
  agencyId?: string;
  createdAt: string;
  updatedAt: string;
  setupCompleted: boolean;
  settings: AgencySettings;
  partyNameHistory: string[];
}

interface StoredItem {
  id: string;
  date?: string;
}

export type BackupSaveResult =
  | { ok: true; snapshots: BackupSnapshot[] }
  | { ok: false; error: string; snapshots: BackupSnapshot[] };

export interface IndexedDbRepositoryOptions {
  dbName?: string;
  getIndexedDB?: () => IDBFactory | undefined;
  getLocalStorage?: () => Storage | undefined;
  /** Optional test hook called inside write transactions before putting records. */
  onBeforeWriteRecord?: (storeName: string) => void;
}

function defaultGetIndexedDB(): IDBFactory | undefined {
  try {
    if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis) {
      return globalThis.indexedDB;
    }
    if (typeof window !== 'undefined' && 'indexedDB' in window) {
      return window.indexedDB;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function defaultGetLocalStorage(): Storage | undefined {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return (globalThis as { localStorage?: Storage }).localStorage;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function idbErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message;
  }
  return fallback;
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

function extractMeta(db: LedgerDatabase): StoredDbMeta {
  return {
    key: DB_META_KEY,
    schemaVersion: db.schemaVersion,
    agencyId: db.agencyId,
    createdAt: db.createdAt,
    updatedAt: db.updatedAt,
    setupCompleted: db.setupCompleted,
    settings: db.settings,
    partyNameHistory: db.partyNameHistory,
  };
}

function readLocalStorageRaw(storage: Storage | undefined, key: string): { ok: true; value: string | null } | { ok: false; error: string } {
  if (!storage) return { ok: true, value: null };
  try {
    return { ok: true, value: storage.getItem(key) };
  } catch (err) {
    return {
      ok: false,
      error: idbErrorMessage(err, 'Browser localStorage could not be read.'),
    };
  }
}

function saveRawPreMigrationToLocalStorage(
  storage: Storage | undefined,
  rawJson: string,
  fromVersion: number
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(
      PRE_MIGRATION_BACKUP_KEY,
      JSON.stringify({
        savedAt: new Date().toISOString(),
        fromSchemaVersion: fromVersion,
        targetSchemaVersion: CURRENT_SCHEMA_VERSION,
        rawJson,
      })
    );
    return true;
  } catch {
    return false;
  }
}

function readLegacyBackups(storage: Storage | undefined): BackupSnapshot[] {
  const res = readLocalStorageRaw(storage, BACKUPS_STORAGE_KEY);
  if (!res.ok || !res.value) return [];
  try {
    const parsed = JSON.parse(res.value);
    if (!Array.isArray(parsed)) return [];
    return deduplicateBackups(parsed as BackupSnapshot[]).snapshots;
  } catch {
    return [];
  }
}

export interface IndexedDbLedgerAdapter {
  loadDatabaseResult(): Promise<LoadDatabaseResult>;
  saveDatabase(db: LedgerDatabase, opts?: { forceFullWrite?: boolean }): Promise<SaveResult>;
  listBackups(): Promise<BackupSnapshot[]>;
  createBackup(
    db: LedgerDatabase,
    label: string,
    reason: BackupSnapshot['reason']
  ): Promise<BackupSaveResult>;
  saveBackups(snapshots: BackupSnapshot[]): Promise<SaveResult>;
  enqueueOutboxItems(items: SyncOutboxItem[]): Promise<SaveResult>;
  listOutboxItems(statusFilter?: SyncOutboxItem['status']): Promise<SyncOutboxItem[]>;
  updateOutboxItem(item: SyncOutboxItem): Promise<SaveResult>;
  removeOutboxItems(ids: string[]): Promise<SaveResult>;
  getSyncCursor(key: string): Promise<SyncCursorState | null>;
  setSyncCursor(state: SyncCursorState): Promise<SaveResult>;
  getOrCreateDeviceId(): Promise<string>;
  clearAll(): Promise<SaveResult>;
  close(): void;
}

export function createIndexedDbAdapter(
  options: IndexedDbRepositoryOptions = {}
): IndexedDbLedgerAdapter {
  const dbName = options.dbName ?? IDB_NAME;
  const getIndexedDB = options.getIndexedDB ?? defaultGetIndexedDB;
  const getLocalStorage = options.getLocalStorage ?? defaultGetLocalStorage;
  const onBeforeWriteRecord = options.onBeforeWriteRecord;

  let cachedDb: IDBDatabase | null = null;
  let lastSavedDb: LedgerDatabase | null = null;
  let lastSavedItemMaps: Map<TableName, Map<string, StoredItem>> | null = null;

  function buildItemMaps(db: LedgerDatabase): Map<TableName, Map<string, StoredItem>> {
    const maps = new Map<TableName, Map<string, StoredItem>>();
    for (const table of TABLE_NAMES) {
      const m = new Map<string, StoredItem>();
      const rows = (db[table] as unknown as StoredItem[]) ?? [];
      for (const row of rows) {
        if (row && typeof row.id === 'string') {
          m.set(row.id, row);
        }
      }
      maps.set(table, m);
    }
    return maps;
  }

  function clearSavedBaseline(): void {
    lastSavedDb = null;
    lastSavedItemMaps = null;
  }

  function recordSavedBaseline(db: LedgerDatabase): void {
    lastSavedDb = db;
    lastSavedItemMaps = buildItemMaps(db);
  }

  function openDb(): Promise<IDBDatabase> {
    if (cachedDb) return Promise.resolve(cachedDb);

    let factory: IDBFactory | undefined;
    try {
      factory = getIndexedDB();
    } catch (err) {
      return Promise.reject(
        new Error(
          `IndexedDB is blocked or unavailable in this browser: ${idbErrorMessage(err, 'Access denied.')}`
        )
      );
    }

    if (!factory) {
      return Promise.reject(
        new Error(
          'IndexedDB is not available in this browser (it may be disabled or restricted in private mode).'
        )
      );
    }

    return new Promise((resolve, reject) => {
      let req: IDBOpenDBRequest;
      try {
        req = factory.open(dbName, IDB_VERSION);
      } catch (err) {
        reject(
          new Error(
            `IndexedDB could not be opened: ${idbErrorMessage(err, 'Storage access blocked.')}`
          )
        );
        return;
      }

      req.onupgradeneeded = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(META_STORE)) {
          idb.createObjectStore(META_STORE, { keyPath: 'key' });
        }
        if (!idb.objectStoreNames.contains(BACKUPS_STORE)) {
          idb.createObjectStore(BACKUPS_STORE, { keyPath: 'id' });
        }
        if (!idb.objectStoreNames.contains(SYNC_OUTBOX_STORE)) {
          const outboxStore = idb.createObjectStore(SYNC_OUTBOX_STORE, { keyPath: 'id' });
          outboxStore.createIndex('by_priority', 'priority', { unique: false });
          outboxStore.createIndex('by_status', 'status', { unique: false });
          outboxStore.createIndex('by_table', 'table', { unique: false });
        }
        if (!idb.objectStoreNames.contains(SYNC_STATE_STORE)) {
          idb.createObjectStore(SYNC_STATE_STORE, { keyPath: 'key' });
        }
        for (const table of TABLE_NAMES) {
          if (!idb.objectStoreNames.contains(table)) {
            const store = idb.createObjectStore(table, { keyPath: 'id' });
            if (DATE_INDEXED_TABLES.has(table)) {
              store.createIndex('by_date', 'date', { unique: false });
            }
          }
        }
      };

      req.onblocked = () => {
        reject(
          new Error(
            'IndexedDB upgrade is blocked by another open tab. Close other tabs of this app and retry.'
          )
        );
      };

      req.onerror = () => {
        reject(
          new Error(
            `IndexedDB failed to open: ${idbErrorMessage(req.error, 'Storage unavailable or blocked.')}`
          )
        );
      };

      req.onsuccess = () => {
        const idb = req.result;
        idb.onversionchange = () => {
          idb.close();
          if (cachedDb === idb) cachedDb = null;
          clearSavedBaseline();
        };
        cachedDb = idb;
        resolve(idb);
      };
    });
  }

  async function readAssembledDb(idb: IDBDatabase): Promise<{ meta: StoredDbMeta | undefined; raw: Record<string, unknown> | null }> {
    const stores = [META_STORE, ...TABLE_NAMES];
    const tx = idb.transaction(stores, 'readonly');
    const metaReq = tx.objectStore(META_STORE).get(DB_META_KEY) as IDBRequest<StoredDbMeta | undefined>;
    const tableReqs = TABLE_NAMES.map((table) => ({
      table,
      req: tx.objectStore(table).getAll() as IDBRequest<StoredItem[]>,
    }));

    const [meta, ...tableData] = await Promise.all([
      requestToPromise(metaReq),
      ...tableReqs.map((entry) => requestToPromise(entry.req)),
    ]);
    await txDone(tx);

    if (!meta) return { meta: undefined, raw: null };

    const raw: Record<string, unknown> = {
      schemaVersion: meta.schemaVersion,
      agencyId: meta.agencyId,
      createdAt: meta.createdAt,
      updatedAt: meta.updatedAt,
      setupCompleted: meta.setupCompleted,
      settings: meta.settings,
      partyNameHistory: Array.isArray(meta.partyNameHistory) ? meta.partyNameHistory : [],
    };
    TABLE_NAMES.forEach((table, idx) => {
      const rows = (tableData[idx] ?? []) as Array<StoredItem & { sortOrder?: number }>;
      if (table === 'parties' || table === 'publications') {
        rows.sort(
          (a, b) =>
            (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
            a.id.localeCompare(b.id)
        );
      }
      raw[table] = rows;
    });
    return { meta, raw };
  }

  async function writeDbInternal(
    idb: IDBDatabase,
    db: LedgerDatabase,
    forceFullWrite: boolean,
    extraMetaEntries: Array<Record<string, unknown>> = [],
    extraBackups: BackupSnapshot[] = []
  ): Promise<void> {
    const useDiff = !forceFullWrite && lastSavedDb !== null && lastSavedItemMaps !== null;
    const prevDb = lastSavedDb;
    const prevMaps = lastSavedItemMaps;

    const changedTables: TableName[] = [];
    if (useDiff && prevDb) {
      for (const table of TABLE_NAMES) {
        if (db[table] !== prevDb[table]) {
          changedTables.push(table);
        }
      }
    } else {
      changedTables.push(...TABLE_NAMES);
    }

    const txStores = new Set<string>([META_STORE, ...changedTables]);
    if (extraBackups.length > 0) txStores.add(BACKUPS_STORE);

    const tx = idb.transaction([...txStores], 'readwrite');
    const donePromise = txDone(tx);

    const metaStore = tx.objectStore(META_STORE);
    onBeforeWriteRecord?.(META_STORE);
    metaStore.put(extractMeta(db));
    for (const entry of extraMetaEntries) {
      onBeforeWriteRecord?.(META_STORE);
      metaStore.put(entry);
    }

    for (const table of changedTables) {
      const store = tx.objectStore(table);
      const nextRows = (db[table] as unknown as StoredItem[]) ?? [];

      if (useDiff && prevMaps) {
        const prevMap = prevMaps.get(table) ?? new Map<string, StoredItem>();
        const nextIds = new Set<string>();
        for (const row of nextRows) {
          if (!row || typeof row.id !== 'string') continue;
          nextIds.add(row.id);
          const prevRow = prevMap.get(row.id);
          if (prevRow !== row) {
            onBeforeWriteRecord?.(table);
            store.put(row);
          }
        }
        for (const oldId of prevMap.keys()) {
          if (!nextIds.has(oldId)) {
            onBeforeWriteRecord?.(table);
            store.delete(oldId);
          }
        }
      } else {
        onBeforeWriteRecord?.(table);
        store.clear();
        for (const row of nextRows) {
          if (!row || typeof row.id !== 'string') continue;
          onBeforeWriteRecord?.(table);
          store.put(row);
        }
      }
    }

    if (extraBackups.length > 0) {
      const backupStore = tx.objectStore(BACKUPS_STORE);
      for (const snap of extraBackups) {
        onBeforeWriteRecord?.(BACKUPS_STORE);
        backupStore.put(snap);
      }
    }

    await donePromise;
    recordSavedBaseline(db);
  }

  async function verifyWrittenDatabase(idb: IDBDatabase, expected: LedgerDatabase): Promise<void> {
    const stores = [META_STORE, ...TABLE_NAMES];
    const tx = idb.transaction(stores, 'readonly');
    const metaReq = tx.objectStore(META_STORE).get(DB_META_KEY) as IDBRequest<StoredDbMeta | undefined>;
    const countReqs = TABLE_NAMES.map((table) => ({
      table,
      expectedCount: (expected[table] as unknown[]).length,
      req: tx.objectStore(table).count(),
    }));

    const [meta, ...counts] = await Promise.all([
      requestToPromise(metaReq),
      ...countReqs.map((c) => requestToPromise(c.req)),
    ]);
    await txDone(tx);

    if (!meta) {
      throw new Error('Verification failed: database metadata missing after write.');
    }
    if (meta.schemaVersion !== expected.schemaVersion) {
      throw new Error(
        `Verification failed: expected schema v${expected.schemaVersion}, found v${meta.schemaVersion}.`
      );
    }
    for (let i = 0; i < countReqs.length; i++) {
      const actual = counts[i];
      const exp = countReqs[i].expectedCount;
      if (actual !== exp) {
        throw new Error(
          `Verification failed for "${countReqs[i].table}": expected ${exp} record(s), found ${actual}.`
        );
      }
    }
  }

  async function listBackupsInternal(idb: IDBDatabase): Promise<BackupSnapshot[]> {
    const tx = idb.transaction([BACKUPS_STORE], 'readonly');
    const all = await requestToPromise(
      tx.objectStore(BACKUPS_STORE).getAll() as IDBRequest<BackupSnapshot[]>
    );
    await txDone(tx);
    const sorted = [...(all ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return deduplicateBackups(sorted).snapshots.slice(0, MAX_LOCAL_BACKUPS);
  }

  async function replaceBackupsInternal(
    idb: IDBDatabase,
    snapshots: BackupSnapshot[]
  ): Promise<BackupSnapshot[]> {
    const clean = deduplicateBackups(
      [...snapshots].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    ).snapshots.slice(0, MAX_LOCAL_BACKUPS);

    const tx = idb.transaction([BACKUPS_STORE], 'readwrite');
    const donePromise = txDone(tx);
    const store = tx.objectStore(BACKUPS_STORE);
    onBeforeWriteRecord?.(BACKUPS_STORE);
    store.clear();
    for (const snap of clean) {
      onBeforeWriteRecord?.(BACKUPS_STORE);
      store.put(snap);
    }
    await donePromise;
    return clean;
  }

  async function loadDatabaseResult(): Promise<LoadDatabaseResult> {
    const storage = getLocalStorage();
    let idb: IDBDatabase;
    try {
      idb = await openDb();
    } catch (err) {
      // Surface raw localStorage data if readable so RecoveryScreen can still let the user download it.
      const rawRes = readLocalStorageRaw(storage, DB_STORAGE_KEY);
      return {
        ok: false,
        error: idbErrorMessage(err, 'IndexedDB is unavailable or blocked.'),
        rawData: rawRes.ok ? rawRes.value : null,
      };
    }

    try {
      const existing = await readAssembledDb(idb);
      if (existing.meta && existing.raw) {
        const rawVersion =
          typeof existing.raw.schemaVersion === 'number' ? existing.raw.schemaVersion : 0;

        if (rawVersion < CURRENT_SCHEMA_VERSION) {
          const rawJson = JSON.stringify(existing.raw);
          saveRawPreMigrationToLocalStorage(storage, rawJson, rawVersion);
          const migrated = runMigrations(existing.raw);
          const preSnap: BackupSnapshot = {
            id: `bak-premig-${Date.now()}`,
            createdAt: new Date().toISOString(),
            label: `Pre-migration Backup (v${rawVersion} -> v${CURRENT_SCHEMA_VERSION})`,
            reason: 'pre_migration',
            schemaVersion: rawVersion,
            data: existing.raw as unknown as LedgerDatabase,
          };
          await writeDbInternal(
            idb,
            migrated,
            true,
            [
              {
                key: RAW_PRE_MIGRATION_BACKUP_IDB_KEY,
                savedAt: new Date().toISOString(),
                fromSchemaVersion: rawVersion,
                targetSchemaVersion: CURRENT_SCHEMA_VERSION,
                rawJson,
              },
            ],
            [preSnap]
          );
          await verifyWrittenDatabase(idb, migrated);
          return {
            ok: true,
            db: migrated,
            migratedFromVersion: rawVersion,
            preMigrationBackupSaved: true,
          };
        }

        const loaded = runMigrations(existing.raw);
        recordSavedBaseline(loaded);
        return { ok: true, db: loaded };
      }

      // IndexedDB is empty — check localStorage for safe one-time migration.
      const rawLocalRes = readLocalStorageRaw(storage, DB_STORAGE_KEY);
      if (!rawLocalRes.ok) {
        // localStorage read failed (restricted); keep safe by surfacing the error if no IDB DB exists.
        return {
          ok: false,
          error: `Could not check existing saved data in localStorage: ${rawLocalRes.error}`,
          rawData: null,
        };
      }

      const rawLocal = rawLocalRes.value;
      if (rawLocal === null) {
        const empty = createEmptyDatabase();
        await writeDbInternal(idb, empty, true);
        await verifyWrittenDatabase(idb, empty);
        return { ok: true, db: empty };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawLocal);
      } catch (err) {
        return {
          ok: false,
          error: `Saved localStorage data is corrupted or unreadable: ${idbErrorMessage(err, 'Invalid JSON.')}`,
          rawData: rawLocal,
        };
      }

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {
          ok: false,
          error: 'Saved localStorage data is not a valid ledger database object.',
          rawData: rawLocal,
        };
      }

      const rec = parsed as Record<string, unknown>;
      const rawVersion = typeof rec.schemaVersion === 'number' ? rec.schemaVersion : 0;

      // IMPORTANT: Never delete or overwrite localStorage[DB_STORAGE_KEY] before IndexedDB write is verified!
      // Save pre-migration backup in localStorage (if space permits) AND inside IndexedDB.
      const preLocalSaved = saveRawPreMigrationToLocalStorage(storage, rawLocal, rawVersion);
      const migrated = runMigrations(parsed);
      const legacyBackups = readLegacyBackups(storage);
      const preSnap: BackupSnapshot = {
        id: `bak-premig-${Date.now()}`,
        createdAt: new Date().toISOString(),
        label: `Pre-migration Backup (localStorage v${rawVersion} -> IndexedDB v${CURRENT_SCHEMA_VERSION})`,
        reason: 'pre_migration',
        schemaVersion: rawVersion,
        data: parsed as LedgerDatabase,
      };
      const mergedBackups = deduplicateBackups([preSnap, ...legacyBackups]).snapshots.slice(
        0,
        MAX_LOCAL_BACKUPS
      );

      await writeDbInternal(
        idb,
        migrated,
        true,
        [
          {
            key: RAW_PRE_MIGRATION_BACKUP_IDB_KEY,
            savedAt: new Date().toISOString(),
            fromSchemaVersion: rawVersion,
            targetSchemaVersion: CURRENT_SCHEMA_VERSION,
            rawJson: rawLocal,
          },
          {
            key: MIGRATION_META_KEY,
            migratedFrom: 'localStorage',
            migratedAt: new Date().toISOString(),
            fromSchemaVersion: rawVersion,
            localStoragePreMigrationBackupSaved: preLocalSaved,
          },
        ],
        mergedBackups
      );

      // Verify full write in a fresh readonly transaction before treating migration as complete.
      await verifyWrittenDatabase(idb, migrated);

      // Keep localStorage[DB_STORAGE_KEY] and PRE_MIGRATION_BACKUP_KEY intact as immutable recovery copies.
      // Subsequent loads read directly from IndexedDB because DB_META_KEY is now verified and present.
      return {
        ok: true,
        db: migrated,
        migratedFromVersion: rawVersion,
        preMigrationBackupSaved: true,
      };
    } catch (err) {
      clearSavedBaseline();
      const rawRes = readLocalStorageRaw(storage, DB_STORAGE_KEY);
      return {
        ok: false,
        error: idbErrorMessage(err, 'Failed to load or migrate ledger data in IndexedDB.'),
        rawData: rawRes.ok ? rawRes.value : null,
      };
    }
  }

  async function saveDatabase(
    db: LedgerDatabase,
    opts?: { forceFullWrite?: boolean }
  ): Promise<SaveResult> {
    let idb: IDBDatabase;
    try {
      idb = await openDb();
    } catch (err) {
      clearSavedBaseline();
      return {
        ok: false,
        error: idbErrorMessage(err, 'IndexedDB is unavailable or blocked.'),
      };
    }
    try {
      await writeDbInternal(idb, db, Boolean(opts?.forceFullWrite));
      return { ok: true };
    } catch (err) {
      // Force full write on next attempt so nothing drifts out of sync after an aborted transaction.
      clearSavedBaseline();
      return {
        ok: false,
        error: idbErrorMessage(err, 'Unable to save ledger data to IndexedDB.'),
      };
    }
  }

  async function listBackups(): Promise<BackupSnapshot[]> {
    try {
      const idb = await openDb();
      return await listBackupsInternal(idb);
    } catch {
      return [];
    }
  }

  async function createBackup(
    db: LedgerDatabase,
    label: string,
    reason: BackupSnapshot['reason']
  ): Promise<BackupSaveResult> {
    let idb: IDBDatabase;
    try {
      idb = await openDb();
    } catch (err) {
      return {
        ok: false,
        error: idbErrorMessage(err, 'IndexedDB is unavailable for saving backup snapshots.'),
        snapshots: [],
      };
    }

    const existing = await listBackupsInternal(idb).catch(() => []);
    const snapshot: BackupSnapshot = {
      id: `bak-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      label,
      reason,
      schemaVersion: db.schemaVersion,
      data: deduplicateDatabase(db).db,
    };

    try {
      const next = await replaceBackupsInternal(idb, [snapshot, ...existing]);
      return { ok: true, snapshots: next };
    } catch (err) {
      return {
        ok: false,
        error: idbErrorMessage(err, 'Failed to store backup snapshot in IndexedDB.'),
        snapshots: existing,
      };
    }
  }

  async function saveBackups(snapshots: BackupSnapshot[]): Promise<SaveResult> {
    let idb: IDBDatabase;
    try {
      idb = await openDb();
    } catch (err) {
      return {
        ok: false,
        error: idbErrorMessage(err, 'IndexedDB is unavailable or blocked.'),
      };
    }
    try {
      await replaceBackupsInternal(idb, snapshots);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: idbErrorMessage(err, 'Failed to save backups to IndexedDB.'),
      };
    }
  }

  async function enqueueOutboxItems(items: SyncOutboxItem[]): Promise<SaveResult> {
    if (items.length === 0) return { ok: true };
    let idb: IDBDatabase;
    try {
      idb = await openDb();
    } catch (err) {
      return {
        ok: false,
        error: idbErrorMessage(err, 'IndexedDB is unavailable or blocked.'),
      };
    }
    try {
      const tx = idb.transaction([SYNC_OUTBOX_STORE], 'readwrite');
      const donePromise = txDone(tx);
      const store = tx.objectStore(SYNC_OUTBOX_STORE);
      for (const item of items) {
        onBeforeWriteRecord?.(SYNC_OUTBOX_STORE);
        store.put(item);
      }
      await donePromise;
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: idbErrorMessage(err, 'Failed to enqueue sync outbox items.'),
      };
    }
  }

  async function listOutboxItems(statusFilter?: SyncOutboxItem['status']): Promise<SyncOutboxItem[]> {
    try {
      const idb = await openDb();
      const tx = idb.transaction([SYNC_OUTBOX_STORE], 'readonly');
      const store = tx.objectStore(SYNC_OUTBOX_STORE);
      const req = statusFilter
        ? (store.index('by_status').getAll(statusFilter) as IDBRequest<SyncOutboxItem[]>)
        : (store.getAll() as IDBRequest<SyncOutboxItem[]>);
      const all = await requestToPromise(req);
      await txDone(tx);
      return sortOutboxByPriority(all ?? []);
    } catch {
      return [];
    }
  }

  async function updateOutboxItem(item: SyncOutboxItem): Promise<SaveResult> {
    return enqueueOutboxItems([item]);
  }

  async function removeOutboxItems(ids: string[]): Promise<SaveResult> {
    if (ids.length === 0) return { ok: true };
    let idb: IDBDatabase;
    try {
      idb = await openDb();
    } catch (err) {
      return {
        ok: false,
        error: idbErrorMessage(err, 'IndexedDB is unavailable or blocked.'),
      };
    }
    try {
      const tx = idb.transaction([SYNC_OUTBOX_STORE], 'readwrite');
      const donePromise = txDone(tx);
      const store = tx.objectStore(SYNC_OUTBOX_STORE);
      for (const id of ids) {
        onBeforeWriteRecord?.(SYNC_OUTBOX_STORE);
        store.delete(id);
      }
      await donePromise;
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: idbErrorMessage(err, 'Failed to remove sync outbox items.'),
      };
    }
  }

  async function getSyncCursor(key: string): Promise<SyncCursorState | null> {
    try {
      const idb = await openDb();
      const tx = idb.transaction([SYNC_STATE_STORE], 'readonly');
      const res = await requestToPromise(
        tx.objectStore(SYNC_STATE_STORE).get(key) as IDBRequest<SyncCursorState | undefined>
      );
      await txDone(tx);
      return res ?? null;
    } catch {
      return null;
    }
  }

  async function setSyncCursor(state: SyncCursorState): Promise<SaveResult> {
    let idb: IDBDatabase;
    try {
      idb = await openDb();
    } catch (err) {
      return {
        ok: false,
        error: idbErrorMessage(err, 'IndexedDB is unavailable or blocked.'),
      };
    }
    try {
      const tx = idb.transaction([SYNC_STATE_STORE], 'readwrite');
      const donePromise = txDone(tx);
      onBeforeWriteRecord?.(SYNC_STATE_STORE);
      tx.objectStore(SYNC_STATE_STORE).put(state);
      await donePromise;
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: idbErrorMessage(err, 'Failed to persist sync cursor state.'),
      };
    }
  }

  async function getOrCreateDeviceId(): Promise<string> {
    const existing = await getSyncCursor(SYNC_DEVICE_STATE_KEY);
    if (existing?.deviceId) return existing.deviceId;
    const deviceId = generateClientMutationId('dev');
    await setSyncCursor({
      key: SYNC_DEVICE_STATE_KEY,
      deviceId,
      lastPulledAt: null,
      lastPulledId: null,
      updatedAt: new Date().toISOString(),
    });
    return deviceId;
  }

  async function clearAll(): Promise<SaveResult> {
    let idb: IDBDatabase;
    try {
      idb = await openDb();
    } catch (err) {
      clearSavedBaseline();
      return {
        ok: false,
        error: idbErrorMessage(err, 'IndexedDB is unavailable or blocked.'),
      };
    }
    try {
      const allStores = [META_STORE, BACKUPS_STORE, SYNC_OUTBOX_STORE, SYNC_STATE_STORE, ...TABLE_NAMES];
      const tx = idb.transaction(allStores, 'readwrite');
      const donePromise = txDone(tx);
      for (const storeName of allStores) {
        onBeforeWriteRecord?.(storeName);
        tx.objectStore(storeName).clear();
      }
      await donePromise;
      clearSavedBaseline();
      return { ok: true };
    } catch (err) {
      clearSavedBaseline();
      return {
        ok: false,
        error: idbErrorMessage(err, 'Failed to clear IndexedDB storage.'),
      };
    }
  }

  function close(): void {
    if (cachedDb) {
      cachedDb.close();
      cachedDb = null;
    }
    clearSavedBaseline();
  }

  return {
    loadDatabaseResult,
    saveDatabase,
    listBackups,
    createBackup,
    saveBackups,
    enqueueOutboxItems,
    listOutboxItems,
    updateOutboxItem,
    removeOutboxItems,
    getSyncCursor,
    setSyncCursor,
    getOrCreateDeviceId,
    clearAll,
    close,
  };
}
