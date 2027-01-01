import type { BackupSnapshot, LedgerDatabase, LoadDatabaseResult, SaveResult } from '../domain/types';
import { CURRENT_SCHEMA_VERSION, createDefaultSettings, createEmptyDatabase } from '../domain/seed';
import { deduplicateBackups, deduplicateDatabase } from '../domain/deduplicate';

// v2 key retained for seamless in-place migration to schema v4 (no silent data loss).
export const DB_STORAGE_KEY = 'tn_news_agency_db_v2';
export const BACKUPS_STORAGE_KEY = 'tn_news_agency_backups_v2';
export const PRE_MIGRATION_BACKUP_KEY = 'tn_news_agency_pre_migration_backup_v4';
export const PRE_MIGRATION_BACKUP_KEY_V5 = 'tn_news_agency_pre_migration_backup_v5';
export const PRE_MIGRATION_BACKUP_KEY_V6 = 'tn_news_agency_pre_migration_backup_v6';
const LEGACY_KEYS = ['tn_news_agency_db_v1', 'tn_news_agency_backups_v1'];
export const MAX_LOCAL_BACKUPS = 14;

/**
 * Numbered migrations mirroring SQLite schema migrations.
 * Future schema changes add key `2`, `3`, etc.
 */
const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  1: (raw) => {
    const defaults = createDefaultSettings();
    const rawSettings = (raw.settings as Record<string, unknown> | undefined) ?? {};
    return {
      ...raw,
      schemaVersion: 1,
      publications: Array.isArray(raw.publications) ? raw.publications : [],
      rateRules: Array.isArray(raw.rateRules) ? raw.rateRules : [],
      parties: Array.isArray(raw.parties) ? raw.parties : [],
      purchases: Array.isArray(raw.purchases) ? raw.purchases : [],
      supplies: Array.isArray(raw.supplies) ? raw.supplies : [],
      returns: Array.isArray(raw.returns) ? raw.returns : [],
      payments: Array.isArray(raw.payments) ? raw.payments : [],
      cashHeads: Array.isArray(raw.cashHeads) ? raw.cashHeads : [],
      cashEntries: Array.isArray(raw.cashEntries) ? raw.cashEntries : [],
      auditLogs: Array.isArray(raw.auditLogs) ? raw.auditLogs : [],
      settings: { ...defaults, ...rawSettings },
    };
  },
  2: (raw) => {
    const defaults = createDefaultSettings();
    const rawSettings = (raw.settings as Record<string, unknown> | undefined) ?? {};
    // Strip obsolete PIN/lock/language settings cleanly while keeping every agency & billing setting
    const cleanSettings: Record<string, unknown> = { ...defaults, ...rawSettings };
    delete cleanSettings.pinEnabled;
    delete cleanSettings.pinHash;
    delete cleanSettings.lockPastDays;
    delete cleanSettings.referenceDateMode;
    delete cleanSettings.defaultLanguage;

    // Preserve ALL existing parties (including old isHome entries), returns, supplies, payments, cash entries
    const parties = Array.isArray(raw.parties) ? (raw.parties as Array<Record<string, unknown>>) : [];
    const existingHistory = Array.isArray(raw.partyNameHistory)
      ? (raw.partyNameHistory as string[])
      : [];
    const nameSet = new Set<string>();
    const partyNameHistory: string[] = [];
    for (const candidate of [
      ...existingHistory,
      ...parties.flatMap((p) => [String(p.nameEn ?? ''), String(p.nameTa ?? '')]),
    ]) {
      const trimmed = candidate.trim();
      const key = trimmed.toLowerCase();
      if (trimmed && !nameSet.has(key)) {
        nameSet.add(key);
        partyNameHistory.push(trimmed);
      }
    }

    const purchases = Array.isArray(raw.purchases)
      ? (raw.purchases as Array<Record<string, unknown>>).map((p) => ({
          ...p,
          suppliedOverride: p.suppliedOverride ?? null,
          balanceOverride: p.balanceOverride ?? null,
        }))
      : [];

    // Remap legacy audit log screen tags cleanly
    const auditLogs = Array.isArray(raw.auditLogs)
      ? (raw.auditLogs as Array<Record<string, unknown>>).map((a) => ({
          ...a,
          screen: a.screen === 'settings' ? 'backup' : a.screen === 'returns' ? 'supply' : a.screen,
        }))
      : [];

    return {
      ...raw,
      schemaVersion: 2,
      partyNameHistory,
      purchases,
      auditLogs,
      settings: cleanSettings,
    };
  },
  3: (raw) => {
    const defaults = createDefaultSettings();
    const rawSettings = (raw.settings as Record<string, unknown> | undefined) ?? {};

    // Preserve existing v2 records completely without data loss!
    const existingPubs = Array.isArray(raw.publications) ? raw.publications : [];
    const existingParties = Array.isArray(raw.parties) ? raw.parties : [];
    const existingSupplies = Array.isArray(raw.supplies) ? raw.supplies : [];
    const existingPurchases = Array.isArray(raw.purchases) ? raw.purchases : [];
    const hasExistingData =
      existingPubs.length > 0 ||
      existingParties.length > 0 ||
      existingSupplies.length > 0 ||
      existingPurchases.length > 0;

    // Backfill purchaseRatePaise on existing rate rules so old rates stay untouched
    const rateRules = Array.isArray(raw.rateRules)
      ? (raw.rateRules as Array<Record<string, unknown>>).map((r) => ({
          ...r,
          purchaseRatePaise:
            typeof r.purchaseRatePaise === 'number'
              ? r.purchaseRatePaise
              : typeof r.ratePaise === 'number'
              ? r.ratePaise
              : 0,
        }))
      : [];

    return {
      ...raw,
      schemaVersion: 3,
      setupCompleted:
        typeof raw.setupCompleted === 'boolean' ? raw.setupCompleted : hasExistingData,
      users: Array.isArray(raw.users) ? raw.users : [],
      rateRules,
      employees: Array.isArray(raw.employees) ? raw.employees : [],
      attendance: Array.isArray(raw.attendance) ? raw.attendance : [],
      salaryAdvances: Array.isArray(raw.salaryAdvances) ? raw.salaryAdvances : [],
      extras: Array.isArray(raw.extras) ? raw.extras : [],
      settings: {
        ...defaults,
        ...rawSettings,
        deductAbsenceFromSalary:
          typeof rawSettings.deductAbsenceFromSalary === 'boolean'
            ? rawSettings.deductAbsenceFromSalary
            : false,
        backupReminderDays:
          typeof rawSettings.backupReminderDays === 'number'
            ? rawSettings.backupReminderDays
            : 7,
      },
    };
  },
  4: (raw) => {
    // Preserve ALL v3 customers (parties), supplies, returns, payments, balances, users, extras, rates, etc.
    return {
      ...raw,
      schemaVersion: 4,
      employeeSupplies: Array.isArray(raw.employeeSupplies) ? raw.employeeSupplies : [],
      employeeReturns: Array.isArray(raw.employeeReturns) ? raw.employeeReturns : [],
      skippedDeliveries: Array.isArray(raw.skippedDeliveries) ? raw.skippedDeliveries : [],
    };
  },
  5: (raw) => {
    // Preserve ALL v4 records intact and add optional sync metadata defaults (offline-only safe).
    const syncTables = [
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
    ] as const;

    const next: Record<string, unknown> = {
      ...raw,
      schemaVersion: 5,
    };

    for (const table of syncTables) {
      const list = Array.isArray(raw[table]) ? (raw[table] as Array<Record<string, unknown>>) : [];
      next[table] = list.map((row) => ({
        ...row,
        version: typeof row.version === 'number' && Number.isInteger(row.version) ? row.version : 1,
        deletedAt: row.deletedAt === undefined ? null : row.deletedAt,
        syncStatus:
          row.syncStatus === 'synced' || row.syncStatus === 'pending' || row.syncStatus === 'conflict'
            ? row.syncStatus
            : 'pending',
      }));
    }

    return next;
  },
  6: (raw) => {
    // Preserve ALL v5 records intact while adding v6 Customer billingType, manual Cash Book heads,
    // Parties (commission agents), standalone Return Logs, Employee daily sales, and Monthly Bills.
    const cashHeads = Array.isArray(raw.cashHeads)
      ? (raw.cashHeads as Array<Record<string, unknown>>)
      : [];
    const headNameById = new Map<string, string>();
    for (const h of cashHeads) {
      if (typeof h.id === 'string') {
        const label = String(h.nameEn ?? h.nameTa ?? '').trim();
        if (label) headNameById.set(h.id, label);
      }
    }

    const parties = Array.isArray(raw.parties)
      ? (raw.parties as Array<Record<string, unknown>>).map((p) => ({
          ...p,
          billingType:
            p.billingType === 'monthly' || p.billingType === 'weekly' || p.billingType === 'daily'
              ? p.billingType
              : 'monthly',
        }))
      : [];

    const cashEntries = Array.isArray(raw.cashEntries)
      ? (raw.cashEntries as Array<Record<string, unknown>>).map((c) => {
          const existingHeadName = typeof c.headName === 'string' ? c.headName.trim() : '';
          const resolvedHead =
            existingHeadName || headNameById.get(String(c.headId ?? '')) || String(c.headId ?? 'General');
          return {
            ...c,
            headName: resolvedHead,
            source:
              c.source === 'manual' || c.source === 'purchase_sales' || c.source === 'payment'
                ? c.source
                : 'manual',
          };
        })
      : [];

    const newTables = [
      'commissionParties',
      'partySupplies',
      'partyPayments',
      'returnLogs',
      'employeeSalesLogs',
      'monthlyBills',
    ] as const;

    const next: Record<string, unknown> = {
      ...raw,
      schemaVersion: 6,
      parties,
      cashEntries,
    };

    for (const table of newTables) {
      const list = Array.isArray(raw[table]) ? (raw[table] as Array<Record<string, unknown>>) : [];
      next[table] = list.map((row) => ({
        ...row,
        version: typeof row.version === 'number' && Number.isInteger(row.version) ? row.version : 1,
        deletedAt: row.deletedAt === undefined ? null : row.deletedAt,
        syncStatus:
          row.syncStatus === 'synced' || row.syncStatus === 'pending' || row.syncStatus === 'conflict'
            ? row.syncStatus
            : 'pending',
      }));
    }

    return next;
  },
};

export function runMigrations(raw: unknown): LedgerDatabase {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid database payload');
  }
  let current = { ...(raw as Record<string, unknown>) };
  let version = typeof current.schemaVersion === 'number' ? current.schemaVersion : 0;

  while (version < CURRENT_SCHEMA_VERSION) {
    const nextVersion = version + 1;
    const migrate = MIGRATIONS[nextVersion];
    if (!migrate) {
      throw new Error(`Missing migration for schemaVersion ${nextVersion}`);
    }
    current = migrate(current);
    version = nextVersion;
  }

  // Ensure new optional settings/tables get defaults even on matching schemaVersion
  const mergedSettings: Record<string, unknown> = {
    ...createDefaultSettings(),
    ...((current.settings as Record<string, unknown> | undefined) ?? {}),
  };
  delete mergedSettings.pinEnabled;
  delete mergedSettings.pinHash;
  delete mergedSettings.lockPastDays;
  delete mergedSettings.referenceDateMode;
  delete mergedSettings.defaultLanguage;
  current.settings = mergedSettings;
  if (!Array.isArray(current.partyNameHistory)) current.partyNameHistory = [];
  if (!Array.isArray(current.users)) current.users = [];
  if (!Array.isArray(current.employees)) current.employees = [];
  if (!Array.isArray(current.employeeSupplies)) current.employeeSupplies = [];
  if (!Array.isArray(current.employeeReturns)) current.employeeReturns = [];
  if (!Array.isArray(current.employeeSalesLogs)) current.employeeSalesLogs = [];
  if (!Array.isArray(current.attendance)) current.attendance = [];
  if (!Array.isArray(current.salaryAdvances)) current.salaryAdvances = [];
  if (!Array.isArray(current.extras)) current.extras = [];
  if (!Array.isArray(current.commissionParties)) current.commissionParties = [];
  if (!Array.isArray(current.partySupplies)) current.partySupplies = [];
  if (!Array.isArray(current.partyPayments)) current.partyPayments = [];
  if (!Array.isArray(current.returnLogs)) current.returnLogs = [];
  if (!Array.isArray(current.monthlyBills)) current.monthlyBills = [];
  if (!Array.isArray(current.skippedDeliveries)) current.skippedDeliveries = [];
  if (typeof current.setupCompleted !== 'boolean') current.setupCompleted = false;

  // Automatically strip any duplicate rows across all tables and remap references
  return deduplicateDatabase(current as unknown as LedgerDatabase).db;
}

export function validateBackupPayload(payload: unknown): { ok: true; db: LedgerDatabase } | { ok: false; error: string } {
  try {
    const obj = payload as Record<string, unknown>;
    const candidate = obj && typeof obj === 'object' && 'data' in obj ? obj.data : payload;
    if (!candidate || typeof candidate !== 'object') {
      return { ok: false, error: 'File does not contain a valid ledger JSON object.' };
    }
    const rec = candidate as Record<string, unknown>;
    const requiredArrays = ['publications', 'rateRules', 'parties', 'purchases', 'supplies'];
    for (const key of requiredArrays) {
      if (!Array.isArray(rec[key])) {
        return { ok: false, error: `Missing or invalid "${key}" table in backup file.` };
      }
    }
    const migrated = runMigrations(rec);
    return { ok: true, db: migrated };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unknown backup format error.' };
  }
}

function saveRawPreMigrationBackup(rawJson: string, fromVersion: number): boolean {
  try {
    const payload = JSON.stringify({
      savedAt: new Date().toISOString(),
      fromSchemaVersion: fromVersion,
      targetSchemaVersion: CURRENT_SCHEMA_VERSION,
      rawJson,
    });
    window.localStorage.setItem(PRE_MIGRATION_BACKUP_KEY, payload);
    return true;
  } catch {
    return false;
  }
}

/**
 * Safe database loader:
 * - If no saved key exists, initializes a fresh empty database.
 * - If saved data exists and is unreadable/corrupt, NEVER overwrites it — returns ok: false + rawData.
 * - If saved data uses an older schemaVersion, saves a pre-migration backup snapshot BEFORE migrating.
 */
export function loadDatabaseResultFromStorage(): LoadDatabaseResult {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(DB_STORAGE_KEY);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Browser storage could not be accessed.',
      rawData: null,
    };
  }

  if (raw === null) {
    const empty = createEmptyDatabase();
    const saveRes = saveDatabaseResultToStorage(empty);
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error, rawData: null };
    }
    return { ok: true, db: empty };
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        error: 'Saved data is not a valid ledger database object.',
        rawData: raw,
      };
    }
    const rec = parsed as Record<string, unknown>;
    const rawVersion = typeof rec.schemaVersion === 'number' ? rec.schemaVersion : 0;

    let preMigrationBackupSaved = false;
    if (rawVersion < CURRENT_SCHEMA_VERSION) {
      preMigrationBackupSaved = saveRawPreMigrationBackup(raw, rawVersion);
    }

    const migrated = runMigrations(parsed);

    if (rawVersion < CURRENT_SCHEMA_VERSION) {
      saveBackupSnapshot(
        parsed as unknown as LedgerDatabase,
        `Pre-migration Backup (v${rawVersion} -> v${CURRENT_SCHEMA_VERSION})`,
        'pre_migration'
      );
      const saveRes = saveDatabaseResultToStorage(migrated);
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error, rawData: raw };
      }
      return {
        ok: true,
        db: migrated,
        migratedFromVersion: rawVersion,
        preMigrationBackupSaved,
      };
    }

    return { ok: true, db: migrated };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Saved ledger data is corrupted or unreadable.',
      rawData: raw,
    };
  }
}

export function loadDatabaseFromStorage(): LedgerDatabase {
  const res = loadDatabaseResultFromStorage();
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.db;
}

export function clearAllStorage(): void {
  try {
    for (const key of LEGACY_KEYS) {
      window.localStorage.removeItem(key);
    }
    window.localStorage.removeItem(DB_STORAGE_KEY);
    window.localStorage.removeItem(BACKUPS_STORAGE_KEY);
  } catch {
    // Ignore storage errors cleanly
  }
}

export function saveDatabaseResultToStorage(db: LedgerDatabase): SaveResult {
  try {
    window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Unable to save data to browser storage (quota exceeded or storage blocked).';
    return { ok: false, error: message };
  }
}

export function saveDatabaseToStorage(db: LedgerDatabase): boolean {
  return saveDatabaseResultToStorage(db).ok;
}

export function loadBackupsFromStorage(): BackupSnapshot[] {
  try {
    const raw = window.localStorage.getItem(BACKUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return deduplicateBackups(parsed as BackupSnapshot[]).snapshots;
  } catch {
    return [];
  }
}

export function saveBackupSnapshot(
  db: LedgerDatabase,
  label: string,
  reason: BackupSnapshot['reason']
): BackupSnapshot[] {
  const existing = loadBackupsFromStorage();
  const snapshot: BackupSnapshot = {
    id: `bak-${Date.now()}`,
    createdAt: new Date().toISOString(),
    label,
    reason,
    schemaVersion: db.schemaVersion,
    data: db,
  };
  const next = deduplicateBackups([snapshot, ...existing]).snapshots.slice(0, MAX_LOCAL_BACKUPS);
  try {
    window.localStorage.setItem(BACKUPS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // If quota is tight, retain fewer snapshots cleanly.
    try {
      const trimmed = next.slice(0, 4);
      window.localStorage.setItem(BACKUPS_STORAGE_KEY, JSON.stringify(trimmed));
      return trimmed;
    } catch {
      return existing;
    }
  }
  return next;
}

export function saveBackupsToStorage(snapshots: BackupSnapshot[]): void {
  try {
    window.localStorage.setItem(
      BACKUPS_STORAGE_KEY,
      JSON.stringify(deduplicateBackups(snapshots).snapshots.slice(0, MAX_LOCAL_BACKUPS))
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function getTodayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
