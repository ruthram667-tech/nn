import type { BackupSnapshot, LedgerDatabase, LoadDatabaseResult, SaveResult } from '../domain/types';
import { createIndexedDbAdapter, type BackupSaveResult } from './indexedDb';

/**
 * Async storage adapter boundary backed by IndexedDB (handles 2,000+ customers
 * and years of daily records offline, with safe one-time migration from localStorage).
 */
export interface LedgerRepository {
  loadDatabaseResult(): Promise<LoadDatabaseResult>;
  saveDatabase(db: LedgerDatabase, opts?: { forceFullWrite?: boolean }): Promise<SaveResult>;
  listBackups(): Promise<BackupSnapshot[]>;
  createBackup(
    db: LedgerDatabase,
    label: string,
    reason: BackupSnapshot['reason']
  ): Promise<BackupSaveResult>;
  saveBackups(snapshots: BackupSnapshot[]): Promise<SaveResult>;
  clearAll(): Promise<SaveResult>;
}

const indexedDbAdapter = createIndexedDbAdapter();

export const localLedgerRepository: LedgerRepository = {
  loadDatabaseResult: indexedDbAdapter.loadDatabaseResult,
  saveDatabase: indexedDbAdapter.saveDatabase,
  listBackups: indexedDbAdapter.listBackups,
  createBackup: indexedDbAdapter.createBackup,
  saveBackups: indexedDbAdapter.saveBackups,
  clearAll: indexedDbAdapter.clearAll,
};
