import type { BackupSnapshot, LedgerDatabase } from '../domain/types';
import { CURRENT_SCHEMA_VERSION, createDefaultSettings, createEmptyDatabase } from '../domain/seed';
import { deduplicateBackups, deduplicateDatabase } from '../domain/deduplicate';

// v2 starts completely clean (zero seeded/sample ledger data) and purges legacy v1 keys.
export const DB_STORAGE_KEY = 'tn_news_agency_db_v2';
export const BACKUPS_STORAGE_KEY = 'tn_news_agency_backups_v2';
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
  if (!Array.isArray(current.attendance)) current.attendance = [];
  if (!Array.isArray(current.salaryAdvances)) current.salaryAdvances = [];
  if (!Array.isArray(current.extras)) current.extras = [];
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

export function loadDatabaseFromStorage(): LedgerDatabase {
  try {
    for (const key of LEGACY_KEYS) {
      window.localStorage.removeItem(key);
    }
    const raw = window.localStorage.getItem(DB_STORAGE_KEY);
    if (!raw) {
      const empty = createEmptyDatabase();
      saveDatabaseToStorage(empty);
      return empty;
    }
    const parsed = JSON.parse(raw);
    return runMigrations(parsed);
  } catch {
    return createEmptyDatabase();
  }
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

export function saveDatabaseToStorage(db: LedgerDatabase): boolean {
  try {
    window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
    return true;
  } catch {
    return false;
  }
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
