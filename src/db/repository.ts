import type {
  BackupSnapshot,
  LedgerDatabase,
  LoadDatabaseResult,
  SaveResult,
  SyncCursorState,
  SyncOutboxItem,
} from '../domain/types';
import { createIndexedDbAdapter, type BackupSaveResult } from './indexedDb';

/**
 * Async storage adapter boundary backed by IndexedDB (handles 2,000+ customers
 * and years of daily records offline, with safe one-time migration from localStorage
 * and local sync outbox/cursor stores ready for optional Supabase sync).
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
  enqueueOutboxItems(items: SyncOutboxItem[]): Promise<SaveResult>;
  listOutboxItems(statusFilter?: SyncOutboxItem['status']): Promise<SyncOutboxItem[]>;
  updateOutboxItem(item: SyncOutboxItem): Promise<SaveResult>;
  removeOutboxItems(ids: string[]): Promise<SaveResult>;
  getSyncCursor(key: string): Promise<SyncCursorState | null>;
  setSyncCursor(state: SyncCursorState): Promise<SaveResult>;
  getOrCreateDeviceId(): Promise<string>;
  clearAll(): Promise<SaveResult>;
}

const indexedDbAdapter = createIndexedDbAdapter();

export const localLedgerRepository: LedgerRepository = {
  loadDatabaseResult: indexedDbAdapter.loadDatabaseResult,
  saveDatabase: indexedDbAdapter.saveDatabase,
  listBackups: indexedDbAdapter.listBackups,
  createBackup: indexedDbAdapter.createBackup,
  saveBackups: indexedDbAdapter.saveBackups,
  enqueueOutboxItems: indexedDbAdapter.enqueueOutboxItems,
  listOutboxItems: indexedDbAdapter.listOutboxItems,
  updateOutboxItem: indexedDbAdapter.updateOutboxItem,
  removeOutboxItems: indexedDbAdapter.removeOutboxItems,
  getSyncCursor: indexedDbAdapter.getSyncCursor,
  setSyncCursor: indexedDbAdapter.setSyncCursor,
  getOrCreateDeviceId: indexedDbAdapter.getOrCreateDeviceId,
  clearAll: indexedDbAdapter.clearAll,
};
