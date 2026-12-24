import type { BackupSnapshot, LedgerDatabase } from '../domain/types';
import {
  loadBackupsFromStorage,
  loadDatabaseFromStorage,
  saveBackupSnapshot,
  saveDatabaseToStorage,
} from './storage';

/**
 * Storage adapter boundary.
 * Currently uses browser localStorage with numbered migrations so the app works
 * 100% offline as a structured Website / PWA.
 *
 * When packaging as a Windows desktop .exe (Electron + better-sqlite3),
 * implement this interface using Electron IPC backed by SQLite (see sqlite-schema.sql)
 * without changing any UI screen or domain calculation.
 */
export interface LedgerRepository {
  loadDatabase(): LedgerDatabase;
  saveDatabase(db: LedgerDatabase): boolean;
  listBackups(): BackupSnapshot[];
  createBackup(db: LedgerDatabase, label: string, reason: BackupSnapshot['reason']): BackupSnapshot[];
}

export const localLedgerRepository: LedgerRepository = {
  loadDatabase: loadDatabaseFromStorage,
  saveDatabase: saveDatabaseToStorage,
  listBackups: loadBackupsFromStorage,
  createBackup: saveBackupSnapshot,
};
