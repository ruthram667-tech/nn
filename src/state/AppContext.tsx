import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AgencySettings,
  AttendanceEntry,
  AttendanceStatus,
  AuditLogEntry,
  AuthUser,
  BackupSnapshot,
  CashBookEntry,
  CashBookHead,
  CommissionParty,
  Employee,
  ExtraItem,
  LedgerDatabase,
  MonthlyBillRecord,
  Paise,
  Party,
  PaymentEntry,
  PaymentMode,
  Publication,
  RateRule,
  ReturnLogEntry,
  ReturnSourceType,
  SalaryAdvance,
  ScreenId,
  SyncOutboxItem,
  UserRole,
} from '../domain/types';
import {
  createUserRecord,
  hashSecretPBKDF2,
  normalizeRecoveryCode,
  normalizeUsername,
  verifySecretPBKDF2,
} from '../domain/auth';
import { CURRENT_SCHEMA_VERSION, createEmptyDatabase } from '../domain/seed';
import {
  buildOrRolloverMonthlyBills,
  clampReturnQty,
  computeAutoBalanceQty,
  computeAutoSuppliedQty,
  computeEmployeeMonthlySupplyByPub,
  recalculateMonthlyBillRecord,
  reconcilePurchaseSalesCashEntry,
  resolveAssignedEmployee,
  resolveRateRule,
  validateEmployeeSupplyRow,
  validatePurchaseTally,
} from '../domain/calculations';
import { lineTotalPaise } from '../domain/money';
import { canDeleteCustomer } from '../domain/customerImport';
import { OWNER_ONLY_SCREENS, canAccessScreen } from '../domain/permissions';
import { deduplicateBackups, deduplicateDatabase } from '../domain/deduplicate';
import { localLedgerRepository } from '../db/repository';
import { clearAllStorage, getTodayISO } from '../db/storage';
import {
  createSupabaseSyncTransport,
  getSupabaseClient,
  isCloudSyncConfigured,
} from '../db/supabaseClient';
import {
  cloudCompleteOwnerAgencySetup,
  cloudCreateStaffAccount,
  cloudRefreshSessionIfOnline,
  cloudRequestPasswordReset,
  cloudSessionToAuthUser,
  cloudSignIn,
  cloudSignOut,
  cloudSignUpOwner,
  cloudUpdatePassword,
  cloudVerifyRecoveryOtp,
  readCachedCloudSession,
  writeCachedCloudSession,
  type CachedCloudSession,
} from '../db/supabaseAuth';
import {
  createSyncEngine,
  createSyncLifecycleController,
  enqueueChangesForSync,
} from '../db/syncEngine';
import {
  evaluateAgencyIsolation,
  queueAllLocalDataForCloudUpload,
  resolveConflictKeepServer,
  resolveConflictRetryLocal,
  type AgencyIsolationAction,
} from '../db/cloudSyncHelpers';
import { downloadJsonBackup } from '../utils/export';

export { OWNER_ONLY_SCREENS };

export type HeaderSyncState = 'offline' | 'syncing' | 'synced' | 'error' | 'conflict';

export interface PendingAgencySwitch {
  session: CachedCloudSession;
  reason: AgencyIsolationAction;
}

const SESSION_USER_KEY = 'tn_news_agency_session_user_v3';

export interface ToastItem {
  id: string;
  tone: 'success' | 'warning' | 'danger' | 'info';
  text: string;
  onUndo?: () => void;
}

interface AppContextValue {
  db: LedgerDatabase;
  backups: BackupSnapshot[];
  currentUser: AuthUser | null;
  isOwner: boolean;
  isBackupDue: boolean;
  activeScreen: ScreenId;
  selectedDate: string;
  saveStatus: 'saved' | 'saving' | 'error';
  saveError: string | null;
  isLoading: boolean;
  loadError: string | null;
  corruptRawData: string | null;
  retryLoad: () => Promise<void>;
  recoverFromDatabase: (nextDb: LedgerDatabase, sourceLabel: string) => Promise<void>;
  resetCorruptStorage: () => Promise<void>;
  toasts: ToastItem[];
  setActiveScreen: (screen: ScreenId) => void;
  setSelectedDate: (date: string) => void;
  notify: (text: string, tone?: ToastItem['tone'], onUndo?: () => void) => void;
  dismissToast: (id: string) => void;
  // Auth
  createOwnerAccount: (params: {
    agencyName: string;
    ownerName: string;
    phone: string;
    address: string;
    username: string;
    password: string;
    existingDeviceAction?: 'add_user' | 'add_owner' | 'fresh_agency';
    existingOwnerSecret?: string;
  }) => Promise<{ ok: boolean; error?: string; recoveryCode?: string }>;
  login: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  resetOwnerPasswordWithRecovery: (
    username: string,
    recoveryCode: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  createStaffUser: (params: {
    username: string;
    displayName: string;
    password: string;
    phone?: string;
    role?: UserRole;
  }) => Promise<{ ok: boolean; error?: string }>;
  toggleUserActive: (userId: string) => void;
  deleteUser: (userId: string) => void;
  completeSetup: () => void;
  // Purchase mutations
  setPurchaseQty: (
    date: string,
    publicationId: string,
    quantity: number,
    note?: string
  ) => { ok: boolean; error?: string };
  setPurchaseSuppliedOverride: (
    date: string,
    publicationId: string,
    value: number | null
  ) => { ok: boolean; error?: string };
  setPurchaseBalanceOverride: (
    date: string,
    publicationId: string,
    value: number | null
  ) => { ok: boolean; error?: string };
  resetPurchaseOverrides: (date: string, publicationId: string) => void;
  copyPurchasesFromDate: (fromDate: string, toDate: string) => void;
  // Supply & Return mutations (Employee Supply Sheet + legacy customer helpers)
  setEmployeeSupplyQty: (
    date: string,
    employeeId: string,
    publicationId: string,
    quantity: number
  ) => { ok: boolean; error?: string };
  setEmployeeReturnQty: (
    date: string,
    employeeId: string,
    publicationId: string,
    quantity: number
  ) => { ok: boolean; error?: string };
  clearDayEmployeeSupplies: (date: string) => void;
  setSupplyQty: (date: string, partyId: string, publicationId: string, quantity: number) => void;
  batchSetSupplies: (
    date: string,
    items: Array<{ partyId: string; publicationId: string; quantity: number }>,
    summary: string
  ) => void;
  clearDaySupplies: (date: string) => void;
  setReturnQty: (date: string, partyId: string, publicationId: string, quantity: number) => boolean;
  // Party & Employee helpers
  addEmployeeByName: (name: string, area?: string) => Employee | null;
  setEmployeeActualSales: (
    date: string,
    employeeId: string,
    publicationId: string,
    actualSalesPaise: Paise,
    note?: string
  ) => { ok: boolean; error?: string };
  setEmployeePendingAmount: (
    date: string,
    employeeId: string,
    publicationId: string,
    pendingAmountPaise: Paise | null
  ) => { ok: boolean; error?: string };
  markEmployeePendingPaid: (
    date: string,
    employeeId: string,
    publicationId: string
  ) => { ok: boolean; error?: string };
  addPartyByName: (name: string) => Party | null;
  renameParty: (partyId: string, newName: string) => void;
  createQuickSupplyBill: (
    date: string,
    customerName: string,
    items: Array<{ publicationId: string; quantity: number }>
  ) => string | null;
  // Bulk Commission Parties (Section 5)
  upsertCommissionParty: (party: CommissionParty) => { ok: boolean; error?: string };
  deleteCommissionParty: (partyId: string) => { ok: boolean; error?: string };
  setPartyBulkSupplyQty: (
    date: string,
    partyId: string,
    publicationId: string,
    quantity: number
  ) => { ok: boolean; error?: string };
  addPartyPayment: (payment: {
    date: string;
    partyId: string;
    amountPaise: Paise;
    mode: PaymentMode;
    note?: string;
  }) => boolean;
  deletePartyPayment: (paymentId: string) => void;
  // Standalone Returns Log (Section 5)
  upsertReturnLog: (entry: {
    id?: string;
    date: string;
    sourceType: ReturnSourceType;
    sourceId: string;
    publicationId: string;
    quantity: number;
    notes?: string;
  }) => { ok: boolean; error?: string };
  deleteReturnLog: (returnId: string) => void;
  // Monthly Billing System (Section 6)
  generateAllMonthlyBills: (monthISO: string) => {
    createdCount: number;
    rolledOverCount: number;
  };
  generateCustomerMonthlyBill: (
    monthISO: string,
    customerId: string
  ) => MonthlyBillRecord | null;
  updateMonthlyBillServiceCharge: (billId: string, serviceChargePaise: Paise) => void;
  markMonthlyBillPaid: (
    billId: string,
    opts?: {
      mode?: PaymentMode;
      date?: string;
      note?: string;
      collectedByEmployeeId?: string;
    }
  ) => boolean;
  recordMonthlyBillPayment: (params: {
    billId: string;
    amountPaise: Paise;
    mode: PaymentMode;
    date: string;
    note?: string;
    collectedByEmployeeId?: string;
  }) => boolean;
  // Payment mutations
  addPayment: (payment: Omit<PaymentEntry, 'id' | 'createdAt'>) => boolean;
  updatePayment: (payment: PaymentEntry) => boolean;
  deletePayment: (paymentId: string) => void;
  // Cash Book mutations
  addCashEntry: (entry: Omit<CashBookEntry, 'id' | 'createdAt'>) => boolean;
  updateCashEntry: (entry: CashBookEntry) => boolean;
  deleteCashEntry: (entryId: string) => void;
  upsertCashHead: (head: CashBookHead) => void;
  deleteCashHead: (headId: string) => void;
  // Employees, Attendance & Advances
  upsertEmployee: (employee: Employee) => void;
  deleteEmployee: (employeeId: string) => void;
  setAttendance: (date: string, employeeId: string, status: AttendanceStatus, note?: string) => void;
  markAllPresent: (date: string) => void;
  addSalaryAdvance: (advance: Omit<SalaryAdvance, 'id' | 'createdAt'>) => boolean;
  updateSalaryAdvance: (advance: SalaryAdvance) => boolean;
  deleteSalaryAdvance: (advanceId: string) => void;
  // Extras
  upsertExtra: (extra: ExtraItem) => void;
  deleteExtra: (extraId: string) => void;
  // Masters
  upsertPublication: (pub: Publication) => void;
  deletePublication: (pubId: string) => void;
  upsertRateRule: (rule: RateRule) => void;
  deleteRateRule: (ruleId: string) => void;
  upsertParty: (party: Party) => void;
  batchImportCustomers: (parties: Party[], sourceLabel: string) => number;
  deleteParty: (partyId: string, opts?: { force?: boolean }) => { ok: boolean; error?: string };
  toggleCustomerDaySkip: (date: string, partyId: string, note?: string) => void;
  toggleCustomerPaperSkip: (
    date: string,
    partyId: string,
    publicationId: string,
    note?: string
  ) => { ok: boolean; error?: string };
  // Settings & Backup
  updateSettings: (patch: Partial<AgencySettings>, summary?: string) => void;
  createManualBackup: (downloadFile?: boolean) => Promise<void>;
  restoreFromDatabase: (nextDb: LedgerDatabase, sourceLabel: string) => Promise<void>;
  removeDuplicateData: () => Promise<number>;
  clearAllData: () => Promise<void>;
  // Cloud Sync (Phase 9D — inactive when Supabase env vars are unset)
  cloudConfigured: boolean;
  cloudSession: CachedCloudSession | null;
  pendingAgencySwitch: PendingAgencySwitch | null;
  isPasswordRecovery: boolean;
  headerSyncState: HeaderSyncState;
  outboxItems: SyncOutboxItem[];
  pendingOutboxCount: number;
  conflictOutboxItems: SyncOutboxItem[];
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  syncModalOpen: boolean;
  setSyncModalOpen: (open: boolean) => void;
  signInWithCloud: (email: string, password: string) => Promise<{
    ok: boolean;
    error?: string;
    needsEmailConfirmation?: boolean;
    needsAgencySetup?: boolean;
  }>;
  completeCloudAgencySetup: (params: {
    agentName: string;
    agencyName: string;
    address: string;
    phone: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  signUpWithCloud: (params: {
    agentName: string;
    agencyName: string;
    address: string;
    phone: string;
    email: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string; needsEmailConfirmation?: boolean }>;
  confirmAgencyAttachLocal: () => Promise<void>;
  confirmAgencyReplaceLocal: () => Promise<void>;
  cancelPendingAgencySwitch: () => Promise<void>;
  requestCloudPasswordReset: (email: string) => Promise<{ ok: boolean; error?: string }>;
  verifyCloudRecoveryOtp: (email: string, token: string) => Promise<{ ok: boolean; error?: string }>;
  completeCloudPasswordReset: (newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  createCloudStaffAccount: (params: {
    displayName: string;
    email: string;
    phone?: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string; email?: string }>;
  syncNow: (opts?: { ignoreBackoff?: boolean }) => Promise<void>;
  keepServerForConflict: (item: SyncOutboxItem) => Promise<void>;
  retryLocalForConflict: (item: SyncOutboxItem) => Promise<{ ok: boolean; error?: string }>;
  dismissForbiddenItem: (itemId: string) => Promise<void>;
  downloadEmergencyJsonBackup: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function appendAudit(
  logs: AuditLogEntry[],
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'>
): AuditLogEntry[] {
  const next: AuditLogEntry = {
    id: makeId('aud'),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  return [next, ...logs].slice(0, 500);
}

function addNameToHistory(history: string[], name: string): string[] {
  const cleaned = name.trim();
  if (!cleaned) return history;
  const lower = cleaned.toLowerCase();
  if (history.some((n) => n.trim().toLowerCase() === lower)) return history;
  return [...history, cleaned];
}

function mergeMissingById<T extends { id: string }>(current: T[], restored: T[]): T[] {
  if (restored.length === 0) return current;
  const ids = new Set(current.map((item) => item.id));
  const missing = restored.filter((item) => !ids.has(item.id));
  return missing.length > 0 ? [...current, ...missing] : current;
}

function mergeMissingByKey<T>(
  current: T[],
  restored: T[],
  keyOf: (item: T) => string
): T[] {
  if (restored.length === 0) return current;
  const keys = new Set(current.map(keyOf));
  const missing = restored.filter((item) => !keys.has(keyOf(item)));
  return missing.length > 0 ? [...current, ...missing] : current;
}

function readSessionUserId(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_USER_KEY);
  } catch {
    return null;
  }
}

function writeSessionUserId(userId: string | null): void {
  try {
    if (userId) window.sessionStorage.setItem(SESSION_USER_KEY, userId);
    else window.sessionStorage.removeItem(SESSION_USER_KEY);
  } catch {
    // Ignore sessionStorage restrictions
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [corruptRawData, setCorruptRawData] = useState<string | null>(null);
  const [db, setDb] = useState<LedgerDatabase>(() => createEmptyDatabase());
  const [backups, setBackups] = useState<BackupSnapshot[]>([]);
  const [sessionUserId, setSessionUserId] = useState<string | null>(() => readSessionUserId());
  const [activeScreen, setActiveScreenRaw] = useState<ScreenId>('dashboard');
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayISO());
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const autoBackupDoneRef = useRef(false);
  const isHydratedRef = useRef(false);
  const skipNextSaveDbRef = useRef<LedgerDatabase | null>(null);
  const lastPersistedDbRef = useRef<LedgerDatabase | null>(null);
  const silentRemoteDbsRef = useRef<WeakSet<LedgerDatabase>>(new WeakSet());
  const pendingSaveDbRef = useRef<LedgerDatabase | null>(null);
  const isWritingRef = useRef(false);
  const lastSaveErrorRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const syncDebounceRef = useRef<number | null>(null);

  // Cloud Auth & Sync state (remains completely inactive when Supabase env vars are unset)
  const cloudConfigured = useMemo(() => isCloudSyncConfigured(), []);
  const [cloudSession, setCloudSession] = useState<CachedCloudSession | null>(() =>
    isCloudSyncConfigured() ? readCachedCloudSession() : null
  );
  const [pendingAgencySwitch, setPendingAgencySwitch] = useState<PendingAgencySwitch | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [outboxItems, setOutboxItems] = useState<SyncOutboxItem[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [lastSyncRunStatus, setLastSyncRunStatus] = useState<'idle' | 'synced' | 'offline' | 'error' | 'conflict'>('idle');
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true
  );
  const [syncModalOpen, setSyncModalOpen] = useState(false);

  const currentUser = useMemo(() => {
    if (cloudSession) {
      return cloudSessionToAuthUser(cloudSession);
    }
    if (!sessionUserId) return null;
    return db.users.find((u) => u.id === sessionUserId && u.active) ?? null;
  }, [cloudSession, db.users, sessionUserId]);

  const isOwner = currentUser?.role === 'owner';

  const pendingOutboxCount = useMemo(
    () => outboxItems.filter((i) => i.status === 'pending' || i.status === 'syncing' || i.status === 'error').length,
    [outboxItems]
  );

  const conflictOutboxItems = useMemo(
    () => outboxItems.filter((i) => i.status === 'conflict' || i.status === 'forbidden'),
    [outboxItems]
  );

  const headerSyncState: HeaderSyncState = useMemo(() => {
    if (isSyncing) return 'syncing';
    if (conflictOutboxItems.length > 0) return 'conflict';
    if (!isBrowserOnline || lastSyncRunStatus === 'offline') return 'offline';
    if (lastSyncRunStatus === 'error') return 'error';
    return 'synced';
  }, [conflictOutboxItems.length, isBrowserOnline, isSyncing, lastSyncRunStatus]);

  const refreshOutboxState = useCallback(async () => {
    const items = await localLedgerRepository.listOutboxItems();
    setOutboxItems(items);
  }, []);

  const syncEngineRef = useRef<ReturnType<typeof createSyncEngine> | null>(null);
  const cloudSessionRef = useRef<CachedCloudSession | null>(cloudSession);
  useEffect(() => {
    cloudSessionRef.current = cloudSession;
  }, [cloudSession]);

  const setActiveScreen = useCallback(
    (screen: ScreenId) => {
      if (!canAccessScreen(currentUser?.role, screen)) {
        return;
      }
      setActiveScreenRaw(screen);
    },
    [currentUser?.role]
  );

  // Redirect staff back to dashboard if current screen ever becomes owner-only
  useEffect(() => {
    if (currentUser?.role === 'staff' && OWNER_ONLY_SCREENS.has(activeScreen)) {
      setActiveScreenRaw('dashboard');
    }
  }, [currentUser?.role, activeScreen]);

  const notify = useCallback(
    (text: string, tone: ToastItem['tone'] = 'success', onUndo?: () => void) => {
      const id = makeId('tst');
      setToasts((prev) => [...prev.slice(-3), { id, tone, text, onUndo }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, onUndo ? 6500 : 3200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Async initial load from IndexedDB (with safe one-time migration from localStorage)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await localLedgerRepository.loadDatabaseResult();
      const loadedBackups = await localLedgerRepository.listBackups();
      if (cancelled) return;
      if (!res.ok) {
        setLoadError(res.error);
        setCorruptRawData(res.rawData);
        setBackups(loadedBackups);
        setIsLoading(false);
        return;
      }
      isHydratedRef.current = true;
      skipNextSaveDbRef.current = res.db;
      lastPersistedDbRef.current = res.db;
      setLoadError(null);
      setCorruptRawData(null);
      setDb(res.db);
      setBackups(loadedBackups);
      void refreshOutboxState();
      setSaveStatus('saved');
      setSaveError(null);
      setIsLoading(false);

      if (res.migratedFromVersion !== undefined) {
        if (res.preMigrationBackupSaved) {
          notify(
            `Migrated saved data (v${res.migratedFromVersion} -> v${CURRENT_SCHEMA_VERSION}) to IndexedDB. A pre-migration backup was saved.`,
            'info'
          );
        } else {
          notify(
            `Migrated data (v${res.migratedFromVersion} -> v${CURRENT_SCHEMA_VERSION}), but the pre-migration backup could not be saved. Download a JSON backup now.`,
            'warning'
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notify]);

  // Listen for online/offline browser transitions and Supabase PASSWORD_RECOVERY events
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => setIsBrowserOnline(true);
    const onOffline = () => setIsBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    let unsubAuth: (() => void) | undefined;
    if (cloudConfigured) {
      const client = getSupabaseClient();
      if (client) {
        const { data } = client.auth.onAuthStateChange((event) => {
          if (event === 'PASSWORD_RECOVERY') {
            setIsPasswordRecovery(true);
          }
        });
        unsubAuth = () => data.subscription.unsubscribe();
      }
      // Refresh cached cloud session silently when online; keep cached role/agency if offline
      const cached = readCachedCloudSession();
      if (cached) {
        void cloudRefreshSessionIfOnline(cached).then((fresh) => {
          if (fresh) {
            setCloudSession(fresh);
          }
        });
      }
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      unsubAuth?.();
    };
  }, [cloudConfigured]);

  const syncNow = useCallback(
    async (opts?: { ignoreBackoff?: boolean }) => {
      const engine = syncEngineRef.current;
      if (!cloudConfigured || !cloudSessionRef.current || !engine) return;
      if (engine.isRunning()) return;
      setIsSyncing(true);
      try {
        const res = await engine.syncNow(opts);
        setLastSyncRunStatus(res.status);
        if (res.status === 'synced') {
          setLastSyncedAt(new Date().toISOString());
          setLastSyncError(null);
        } else if (res.status === 'error') {
          setLastSyncError(res.message ?? 'Sync failed. Will retry automatically.');
        } else if (res.status === 'conflict') {
          setLastSyncError(
            res.forbidden > 0
              ? 'One or more changes were blocked by account permissions.'
              : 'One or more changes conflicted with another device.'
          );
        }
        await refreshOutboxState();
      } finally {
        setIsSyncing(false);
      }
    },
    [cloudConfigured, refreshOutboxState]
  );

  // Create & manage sync engine lifecycle strictly when configured + authenticated
  useEffect(() => {
    if (!cloudConfigured || !cloudSession || isLoading || loadError !== null) {
      syncEngineRef.current = null;
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      syncEngineRef.current = null;
      return;
    }
    const transport = createSupabaseSyncTransport(client, cloudSession.agencyId);
    const engine = createSyncEngine({
      repository: localLedgerRepository,
      transport,
      agencyId: cloudSession.agencyId,
      userRole: cloudSession.role,
      onRemoteDbApplied: (remoteDb) => {
        // Silent apply: never re-enqueue pulled rows or trigger echo save loop!
        silentRemoteDbsRef.current.add(remoteDb);
        skipNextSaveDbRef.current = remoteDb;
        lastPersistedDbRef.current = remoteDb;
        setDb(remoteDb);
      },
    });
    syncEngineRef.current = engine;
    const disposeLifecycle = createSyncLifecycleController(engine);
    void syncNow({ ignoreBackoff: true });

    return () => {
      disposeLifecycle();
      if (syncDebounceRef.current) {
        window.clearTimeout(syncDebounceRef.current);
        syncDebounceRef.current = null;
      }
      syncEngineRef.current = null;
    };
  }, [cloudConfigured, cloudSession, isLoading, loadError, syncNow]);

  const flushPendingSaves = useCallback(async () => {
    if (isWritingRef.current) return;
    isWritingRef.current = true;
    try {
      while (pendingSaveDbRef.current !== null) {
        const target = pendingSaveDbRef.current;
        pendingSaveDbRef.current = null;
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
        const prevPersisted = lastPersistedDbRef.current;
        const isSilentRemote = silentRemoteDbsRef.current.has(target);
        setSaveStatus('saving');
        const saveRes = await localLedgerRepository.saveDatabase(target);
        if (!saveRes.ok) {
          setSaveStatus('error');
          setSaveError(saveRes.error);
          if (lastSaveErrorRef.current !== saveRes.error) {
            lastSaveErrorRef.current = saveRes.error;
            notify(`Save failed: ${saveRes.error}`, 'danger');
          }
          continue;
        }
        lastPersistedDbRef.current = target;
        if (isSilentRemote) {
          silentRemoteDbsRef.current.delete(target);
        } else if (cloudConfigured && cloudSessionRef.current && prevPersisted) {
          const queued = await enqueueChangesForSync(
            prevPersisted,
            target,
            localLedgerRepository,
            { enabled: true, agencyId: cloudSessionRef.current.agencyId }
          );
          if (queued > 0) {
            await refreshOutboxState();
            if (syncDebounceRef.current) window.clearTimeout(syncDebounceRef.current);
            syncDebounceRef.current = window.setTimeout(() => {
              void syncNow();
            }, 900);
          }
        }
        if (pendingSaveDbRef.current === null) {
          lastSaveErrorRef.current = null;
          setSaveError(null);
          saveTimerRef.current = window.setTimeout(() => setSaveStatus('saved'), 180);
        }
      }
    } finally {
      isWritingRef.current = false;
    }
  }, [cloudConfigured, notify, refreshOutboxState, syncNow]);

  // Persist DB on every change via serialized async IndexedDB writes.
  // Never write before hydration finishes or while in recovery mode.
  useEffect(() => {
    if (!isHydratedRef.current || isLoading || loadError !== null) return;
    if (skipNextSaveDbRef.current === db) {
      skipNextSaveDbRef.current = null;
      return;
    }
    pendingSaveDbRef.current = db;
    void flushPendingSaves();
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [db, flushPendingSaves, isLoading, loadError]);

  // Automatic daily local snapshot once logged in
  useEffect(() => {
    if (isLoading || !isHydratedRef.current || loadError !== null || !currentUser || autoBackupDoneRef.current) {
      return;
    }
    autoBackupDoneRef.current = true;
    const today = getTodayISO();
    if (db.settings.autoBackupEnabled && db.settings.lastAutoBackupDate !== today) {
      const updated: LedgerDatabase = {
        ...db,
        settings: { ...db.settings, lastAutoBackupDate: today },
      };
      void (async () => {
        const res = await localLedgerRepository.createBackup(
          updated,
          `Auto Daily Backup (${today})`,
          'auto_daily'
        );
        if (res.ok) {
          setBackups(res.snapshots);
        } else {
          notify(`Auto daily backup failed: ${res.error}`, 'warning');
        }
        setDb((prev) => ({
          ...prev,
          settings: { ...prev.settings, lastAutoBackupDate: today },
        }));
      })();
    }
  }, [currentUser, db, isLoading, loadError, notify]);

  // Backup reminder check
  const isBackupDue = useMemo(() => {
    if (!isOwner) return false;
    const last = db.settings.lastManualBackupDate;
    if (!last) {
      return db.parties.length > 0 || db.purchases.length > 0 || db.supplies.length > 0;
    }
    const diffMs = Date.now() - new Date(last).getTime();
    const days = diffMs / (1000 * 60 * 60 * 24);
    return days >= (db.settings.backupReminderDays || 7);
  }, [db.parties.length, db.purchases.length, db.settings.backupReminderDays, db.settings.lastManualBackupDate, db.supplies.length, isOwner]);

  const mutateWithScopedUndo = useCallback(
    (
      message: string,
      apply: (prev: LedgerDatabase) => LedgerDatabase,
      undo: (prev: LedgerDatabase) => LedgerDatabase,
      tone: ToastItem['tone'] = 'info'
    ) => {
      setDb((prev) => apply(prev));
      notify(message, tone, () => {
        setDb((prev) => {
          const restored = undo(prev);
          return {
            ...restored,
            updatedAt: new Date().toISOString(),
            auditLogs: appendAudit(restored.auditLogs, {
              screen: activeScreen,
              action: 'restore',
              entityType: 'undo',
              entityId: 'action',
              actor: currentUser?.username,
              summary: `Undid: ${message}`,
            }),
          };
        });
      });
    },
    [activeScreen, currentUser?.username, notify]
  );

  // ---------------- RECOVERY ----------------
  const retryLoad = useCallback(async () => {
    setIsLoading(true);
    const res = await localLedgerRepository.loadDatabaseResult();
    const loadedBackups = await localLedgerRepository.listBackups();
    if (!res.ok) {
      setLoadError(res.error);
      setCorruptRawData(res.rawData);
      setBackups(loadedBackups);
      setIsLoading(false);
      notify(`Still unable to load saved data: ${res.error}`, 'danger');
      return;
    }
    isHydratedRef.current = true;
    skipNextSaveDbRef.current = res.db;
    lastPersistedDbRef.current = res.db;
    setLoadError(null);
    setCorruptRawData(null);
    setDb(res.db);
    setBackups(loadedBackups);
    setSaveStatus('saved');
    setSaveError(null);
    setIsLoading(false);
    notify('Saved data loaded successfully', 'success');
  }, [notify]);

  const recoverFromDatabase = useCallback(
    async (nextDb: LedgerDatabase, sourceLabel: string) => {
      const restored: LedgerDatabase = {
        ...nextDb,
        updatedAt: new Date().toISOString(),
        auditLogs: appendAudit(nextDb.auditLogs, {
          screen: 'backup',
          action: 'restore',
          entityType: 'database_recovery',
          entityId: sourceLabel,
          actor: currentUser?.username,
          summary: `Recovered database from ${sourceLabel}.`,
        }),
      };
      const saveRes = await localLedgerRepository.saveDatabase(restored, { forceFullWrite: true });
      if (!saveRes.ok) {
        setSaveStatus('error');
        setSaveError(saveRes.error);
        notify(`Recovery save failed: ${saveRes.error}`, 'danger');
        return;
      }
      isHydratedRef.current = true;
      skipNextSaveDbRef.current = restored;
      lastPersistedDbRef.current = restored;
      setLoadError(null);
      setCorruptRawData(null);
      setDb(restored);
      setBackups(await localLedgerRepository.listBackups());
      setSaveStatus('saved');
      setSaveError(null);
      lastSaveErrorRef.current = null;
      notify('Database recovered successfully', 'success');
    },
    [currentUser?.username, notify]
  );

  const resetCorruptStorage = useCallback(async () => {
    const clearRes = await localLedgerRepository.clearAll();
    if (!clearRes.ok) {
      setSaveStatus('error');
      setSaveError(clearRes.error);
      notify(`Reset failed: ${clearRes.error}`, 'danger');
      return;
    }
    const empty = createEmptyDatabase();
    const saveRes = await localLedgerRepository.saveDatabase(empty, { forceFullWrite: true });
    if (!saveRes.ok) {
      setSaveStatus('error');
      setSaveError(saveRes.error);
      notify(`Reset failed: ${saveRes.error}`, 'danger');
      return;
    }
    // Clear legacy localStorage keys only after the fresh IndexedDB database is verified written.
    clearAllStorage();
    isHydratedRef.current = true;
    skipNextSaveDbRef.current = empty;
    lastPersistedDbRef.current = empty;
    setLoadError(null);
    setCorruptRawData(null);
    setDb(empty);
    setBackups([]);
    setSessionUserId(null);
    writeSessionUserId(null);
    setSelectedDate(getTodayISO());
    setSaveStatus('saved');
    setSaveError(null);
    lastSaveErrorRef.current = null;
    notify('Started fresh with an empty database', 'info');
  }, [notify]);

  // ---------------- AUTH ----------------
  const createOwnerAccount: AppContextValue['createOwnerAccount'] = useCallback(
    async ({
      agencyName,
      ownerName,
      phone,
      address,
      username,
      password,
      existingDeviceAction = 'add_user',
      existingOwnerSecret = '',
    }) => {
      const cleanUser = normalizeUsername(username);
      const hasExistingUsers = db.users.length > 0;

      if (hasExistingUsers && existingDeviceAction === 'add_owner') {
        if (db.users.some((u) => normalizeUsername(u.username) === cleanUser)) {
          return {
            ok: false,
            error: `Username "${cleanUser}" already exists. Use Login or pick another username.`,
          };
        }
        const activeOwners = db.users.filter((u) => u.role === 'owner' && u.active);
        if (activeOwners.length > 0) {
          const trimmedSecret = existingOwnerSecret.trim();
          if (!trimmedSecret) {
            return {
              ok: false,
              error: 'Enter the existing Owner password or recovery code to create another Owner account.',
            };
          }
          const normalizedCode = normalizeRecoveryCode(trimmedSecret);
          let verified = false;
          for (const ow of activeOwners) {
            if (await verifySecretPBKDF2(trimmedSecret, ow.password)) {
              verified = true;
              break;
            }
            if (ow.recovery && (await verifySecretPBKDF2(normalizedCode, ow.recovery))) {
              verified = true;
              break;
            }
          }
          if (!verified) {
            return {
              ok: false,
              error: 'Existing Owner password or recovery code did not match.',
            };
          }
        }
        try {
          const { user, recoveryCode } = await createUserRecord({
            username: cleanUser,
            displayName: ownerName,
            password,
            role: 'owner',
            phone,
            withRecoveryCode: true,
          });
          const now = new Date().toISOString();
          setDb((prev) => ({
            ...prev,
            updatedAt: now,
            users: [...prev.users, user],
            auditLogs: appendAudit(prev.auditLogs, {
              screen: 'auth',
              action: 'create',
              entityType: 'owner_account',
              entityId: user.id,
              actor: user.username,
              summary: `Added Owner account "${user.username}" (${ownerName}) to existing agency.`,
            }),
          }));
          setSessionUserId(user.id);
          writeSessionUserId(user.id);
          setActiveScreenRaw('dashboard');
          return { ok: true, recoveryCode };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Failed to create owner account.' };
        }
      }

      if (hasExistingUsers && existingDeviceAction !== 'fresh_agency') {
        if (db.users.some((u) => normalizeUsername(u.username) === cleanUser)) {
          return {
            ok: false,
            error: `Username "${cleanUser}" already exists. Use Login or pick another username.`,
          };
        }
        try {
          const { user } = await createUserRecord({
            username: cleanUser,
            displayName: ownerName,
            password,
            role: 'staff',
            phone,
            withRecoveryCode: false,
          });
          const now = new Date().toISOString();
          setDb((prev) => ({
            ...prev,
            updatedAt: now,
            users: [...prev.users, user],
            auditLogs: appendAudit(prev.auditLogs, {
              screen: 'auth',
              action: 'create',
              entityType: 'staff_account',
              entityId: user.id,
              actor: user.username,
              summary: `Signed up new user "${user.username}" (${ownerName}).`,
            }),
          }));
          setSessionUserId(user.id);
          writeSessionUserId(user.id);
          setActiveScreenRaw('dashboard');
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Failed to sign up.' };
        }
      }

      try {
        const { user, recoveryCode } = await createUserRecord({
          username: cleanUser,
          displayName: ownerName,
          password,
          role: 'owner',
          phone,
          withRecoveryCode: true,
        });
        const now = new Date().toISOString();
        setDb((prev) => {
          const base =
            hasExistingUsers && existingDeviceAction === 'fresh_agency'
              ? createEmptyDatabase()
              : prev;
          const hasExistingData =
            base.publications.length > 0 || base.parties.length > 0 || base.supplies.length > 0;
          return {
            ...base,
            updatedAt: now,
            setupCompleted:
              hasExistingUsers && existingDeviceAction === 'fresh_agency'
                ? false
                : base.setupCompleted || hasExistingData,
            users: [user],
            settings: {
              ...base.settings,
              agencyNameEn: agencyName,
              agencyNameTa: agencyName,
              ownerName,
              phone,
              address,
            },
            auditLogs: appendAudit(base.auditLogs, {
              screen: 'auth',
              action: 'create',
              entityType: 'owner_account',
              entityId: user.id,
              actor: user.username,
              summary: `Created agency "${agencyName}" and owner account "${user.username}".`,
            }),
          };
        });
        setSessionUserId(user.id);
        writeSessionUserId(user.id);
        setActiveScreenRaw('dashboard');
        return { ok: true, recoveryCode };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Failed to create account.' };
      }
    },
    [db.users]
  );

  const login: AppContextValue['login'] = useCallback(
    async (username, password) => {
      const cleanUser = normalizeUsername(username);
      const user = db.users.find((u) => normalizeUsername(u.username) === cleanUser);
      if (!user) {
        return { ok: false, error: 'Account not found. Check your username.' };
      }
      if (!user.active) {
        return { ok: false, error: 'This account is disabled. Contact the owner.' };
      }
      const match = await verifySecretPBKDF2(password, user.password);
      if (!match) {
        return { ok: false, error: 'Incorrect password. Please try again.' };
      }
      setSessionUserId(user.id);
      writeSessionUserId(user.id);
      setActiveScreenRaw('dashboard');
      setDb((prev) => ({
        ...prev,
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'auth',
          action: 'login',
          entityType: 'session',
          entityId: user.id,
          actor: user.username,
          summary: `${user.role === 'owner' ? 'Owner' : 'Staff'} signed in (${user.username}).`,
        }),
      }));
      return { ok: true };
    },
    [db.users]
  );

  const logout = useCallback(() => {
    const activeCloud = cloudSessionRef.current;
    if (activeCloud) {
      if (syncDebounceRef.current) {
        window.clearTimeout(syncDebounceRef.current);
        syncDebounceRef.current = null;
      }
      setCloudSession(null);
      setPendingAgencySwitch(null);
      setSyncModalOpen(false);
      setLastSyncRunStatus('idle');
      setLastSyncError(null);
      // Do NOT clear IndexedDB on sign out so offline/pending records stay safe.
      void cloudSignOut();
      setActiveScreenRaw('dashboard');
      return;
    }
    const actor = currentUser?.username;
    setSessionUserId(null);
    writeSessionUserId(null);
    setActiveScreenRaw('dashboard');
    if (actor) {
      setDb((prev) => ({
        ...prev,
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'auth',
          action: 'logout',
          entityType: 'session',
          entityId: actor,
          actor,
          summary: `Signed out (${actor}).`,
        }),
      }));
    }
  }, [currentUser?.username]);

  // ---------------- CLOUD AUTH & AGENCY ISOLATION (PHASE 9D) ----------------
  const finalizeCloudSessionActivation = useCallback(
    async (session: CachedCloudSession) => {
      writeCachedCloudSession(session);
      setPendingAgencySwitch(null);
      setCloudSession(session);
      setActiveScreenRaw('dashboard');
      if (db.agencyId !== session.agencyId || !db.setupCompleted) {
        const nextDb: LedgerDatabase = {
          ...db,
          agencyId: session.agencyId,
          setupCompleted: true,
          settings: {
            ...db.settings,
            agencyNameEn: session.agencyName || db.settings.agencyNameEn,
            agencyNameTa: session.agencyName || db.settings.agencyNameTa,
          },
        };
        const saveRes = await localLedgerRepository.saveDatabase(nextDb);
        if (saveRes.ok) {
          silentRemoteDbsRef.current.add(nextDb);
          skipNextSaveDbRef.current = nextDb;
          lastPersistedDbRef.current = nextDb;
          setDb(nextDb);
        }
      }
      await refreshOutboxState();
    },
    [db, refreshOutboxState]
  );

  const handleCloudAuthSuccess = useCallback(
    async (session: CachedCloudSession) => {
      const check = evaluateAgencyIsolation(db, session.agencyId);
      if (check === 'safe_same_agency' || check === 'safe_empty_local') {
        await finalizeCloudSessionActivation(session);
        return;
      }
      // Pause activation until user explicitly confirms (never silently merge two agencies!)
      writeCachedCloudSession(null);
      setPendingAgencySwitch({ session, reason: check });
    },
    [db, finalizeCloudSessionActivation]
  );

  const signInWithCloud: AppContextValue['signInWithCloud'] = useCallback(
    async (email, password) => {
      const res = await cloudSignIn(email, password);
      if (!res.ok) return res;
      await handleCloudAuthSuccess(res.session);
      return { ok: true };
    },
    [handleCloudAuthSuccess]
  );

  const signUpWithCloud: AppContextValue['signUpWithCloud'] = useCallback(
    async (params) => {
      const res = await cloudSignUpOwner(params);
      if (!res.ok) return res;
      await handleCloudAuthSuccess(res.session);
      return { ok: true };
    },
    [handleCloudAuthSuccess]
  );

  const completeCloudAgencySetup: AppContextValue['completeCloudAgencySetup'] = useCallback(
    async (params) => {
      const res = await cloudCompleteOwnerAgencySetup(params);
      if (!res.ok) return res;
      await handleCloudAuthSuccess(res.session);
      return { ok: true };
    },
    [handleCloudAuthSuccess]
  );

  const confirmAgencyAttachLocal = useCallback(async () => {
    if (!pendingAgencySwitch || pendingAgencySwitch.reason !== 'confirm_attach_local') return;
    if (pendingAgencySwitch.session.role !== 'owner') return;
    const { session } = pendingAgencySwitch;
    const { db: taggedDb, queuedCount } = await queueAllLocalDataForCloudUpload(
      { ...db, setupCompleted: true },
      session.agencyId,
      localLedgerRepository
    );
    const saveRes = await localLedgerRepository.saveDatabase(taggedDb, { forceFullWrite: true });
    if (!saveRes.ok) {
      notify(`Could not prepare local data for upload: ${saveRes.error}`, 'danger');
      return;
    }
    silentRemoteDbsRef.current.add(taggedDb);
    skipNextSaveDbRef.current = taggedDb;
    lastPersistedDbRef.current = taggedDb;
    setDb(taggedDb);
    writeCachedCloudSession(session);
    setPendingAgencySwitch(null);
    setCloudSession(session);
    setActiveScreenRaw('dashboard');
    await refreshOutboxState();
    notify(`Queued ${queuedCount} local record(s) for upload to ${session.agencyName}.`, 'info');
  }, [db, notify, pendingAgencySwitch, refreshOutboxState]);

  const confirmAgencyReplaceLocal = useCallback(async () => {
    if (!pendingAgencySwitch) return;
    const { session } = pendingAgencySwitch;
    const clearRes = await localLedgerRepository.clearAll();
    if (!clearRes.ok) {
      notify(`Failed to clear local view: ${clearRes.error}`, 'danger');
      return;
    }
    const empty = createEmptyDatabase();
    const freshDb: LedgerDatabase = {
      ...empty,
      agencyId: session.agencyId,
      setupCompleted: true,
      settings: {
        ...empty.settings,
        agencyNameEn: session.agencyName,
        agencyNameTa: session.agencyName,
      },
    };
    const saveRes = await localLedgerRepository.saveDatabase(freshDb, { forceFullWrite: true });
    if (!saveRes.ok) {
      notify(`Failed to initialize cloud agency view: ${saveRes.error}`, 'danger');
      return;
    }
    silentRemoteDbsRef.current.add(freshDb);
    skipNextSaveDbRef.current = freshDb;
    lastPersistedDbRef.current = freshDb;
    setDb(freshDb);
    setBackups([]);
    setOutboxItems([]);
    setLastSyncedAt(null);
    setLastSyncError(null);
    writeCachedCloudSession(session);
    setPendingAgencySwitch(null);
    setCloudSession(session);
    setActiveScreenRaw('dashboard');
    notify(`Switched to cloud agency "${session.agencyName}". Syncing records...`, 'info');
  }, [notify, pendingAgencySwitch]);

  const cancelPendingAgencySwitch = useCallback(async () => {
    setPendingAgencySwitch(null);
    await cloudSignOut();
  }, []);

  const requestCloudPasswordReset: AppContextValue['requestCloudPasswordReset'] = useCallback(
    (email) => cloudRequestPasswordReset(email),
    []
  );

  const verifyCloudRecoveryOtp: AppContextValue['verifyCloudRecoveryOtp'] = useCallback(
    async (email, token) => {
      const res = await cloudVerifyRecoveryOtp(email, token);
      if (res.ok) setIsPasswordRecovery(true);
      return res;
    },
    []
  );

  const completeCloudPasswordReset: AppContextValue['completeCloudPasswordReset'] = useCallback(
    async (newPassword) => {
      const res = await cloudUpdatePassword(newPassword);
      if (res.ok) {
        setIsPasswordRecovery(false);
        notify('Password updated. You can sign in with your new password.', 'success');
      }
      return res;
    },
    [notify]
  );

  const createCloudStaffAccountHandler: AppContextValue['createCloudStaffAccount'] = useCallback(
    async (params) => {
      if (!isOwner) return { ok: false, error: 'Only the Owner can create cloud Staff accounts.' };
      const res = await cloudCreateStaffAccount(params);
      if (res.ok) notify(`Cloud Staff account created (${res.email}).`, 'success');
      return res;
    },
    [isOwner, notify]
  );

  const keepServerForConflict = useCallback(
    async (item: SyncOutboxItem) => {
      const nextDb = await resolveConflictKeepServer(item, db, localLedgerRepository);
      if (nextDb !== db) {
        const saveRes = await localLedgerRepository.saveDatabase(nextDb);
        if (!saveRes.ok) {
          notify(`Could not apply server value: ${saveRes.error}`, 'danger');
          return;
        }
        silentRemoteDbsRef.current.add(nextDb);
        skipNextSaveDbRef.current = nextDb;
        lastPersistedDbRef.current = nextDb;
        setDb(nextDb);
      }
      await refreshOutboxState();
      notify('Accepted server value and cleared conflict.', 'success');
    },
    [db, notify, refreshOutboxState]
  );

  const retryLocalForConflict = useCallback(
    async (item: SyncOutboxItem) => {
      const res = await resolveConflictRetryLocal(item, localLedgerRepository);
      if (!res.ok) return res;
      await refreshOutboxState();
      void syncNow({ ignoreBackoff: true });
      notify('Re-queued local value for sync.', 'info');
      return { ok: true };
    },
    [notify, refreshOutboxState, syncNow]
  );

  const dismissForbiddenItem = useCallback(
    async (itemId: string) => {
      await localLedgerRepository.removeOutboxItems([itemId]);
      await refreshOutboxState();
      notify('Dismissed blocked entry.', 'info');
    },
    [notify, refreshOutboxState]
  );

  const downloadEmergencyJsonBackup = useCallback(() => {
    downloadJsonBackup(db, 'manual');
    notify('JSON backup downloaded.', 'success');
  }, [db, notify]);

  const resetOwnerPasswordWithRecovery: AppContextValue['resetOwnerPasswordWithRecovery'] =
    useCallback(
      async (username, recoveryCode, newPassword) => {
        const cleanUser = normalizeUsername(username);
        const owner = db.users.find(
          (u) => normalizeUsername(u.username) === cleanUser && u.role === 'owner'
        );
        if (!owner || !owner.recovery) {
          return { ok: false, error: 'Owner account or recovery code not found.' };
        }
        const ok = await verifySecretPBKDF2(normalizeRecoveryCode(recoveryCode), owner.recovery);
        if (!ok) {
          return { ok: false, error: 'Invalid recovery code.' };
        }
        const nextPassword = await hashSecretPBKDF2(newPassword);
        setDb((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          users: prev.users.map((u) =>
            u.id === owner.id ? { ...u, password: nextPassword } : u
          ),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'auth',
            action: 'update',
            entityType: 'password_reset',
            entityId: owner.id,
            actor: owner.username,
            summary: 'Owner password reset offline using recovery code.',
          }),
        }));
        notify('Password updated. Sign in with your new password.', 'success');
        return { ok: true };
      },
      [db.users, notify]
    );

  const createStaffUser: AppContextValue['createStaffUser'] = useCallback(
    async ({ username, displayName, password, phone = '', role = 'staff' }) => {
      if (!isOwner) return { ok: false, error: 'Only the Owner can manage users.' };
      const cleanUser = normalizeUsername(username);
      if (db.users.some((u) => normalizeUsername(u.username) === cleanUser)) {
        return { ok: false, error: 'Username already exists.' };
      }
      try {
        const { user } = await createUserRecord({
          username: cleanUser,
          displayName,
          password,
          role,
          phone,
          withRecoveryCode: false,
        });
        setDb((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          users: [...prev.users, user],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'setup',
            action: 'create',
            entityType: 'user',
            entityId: user.id,
            actor: currentUser?.username,
            summary: `Created ${role} user "${user.username}".`,
          }),
        }));
        notify(`User "${user.username}" created`, 'success');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Failed to create user.' };
      }
    },
    [currentUser?.username, db.users, isOwner, notify]
  );

  const toggleUserActive = useCallback(
    (userId: string) => {
      if (!isOwner) return;
      setDb((prev) => {
        const target = prev.users.find((u) => u.id === userId);
        if (!target || target.role === 'owner') return prev;
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          users: prev.users.map((u) => (u.id === userId ? { ...u, active: !u.active } : u)),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'setup',
            action: 'update',
            entityType: 'user',
            entityId: userId,
            actor: currentUser?.username,
            summary: `${target.active ? 'Disabled' : 'Enabled'} user "${target.username}".`,
          }),
        };
      });
    },
    [currentUser?.username, isOwner]
  );

  const deleteUser = useCallback(
    (userId: string) => {
      if (!isOwner) return;
      const target = db.users.find((u) => u.id === userId);
      if (!target || target.role === 'owner') return;
      mutateWithScopedUndo(
        `Deleted user "${target.username}"`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          users: prev.users.filter((u) => u.id !== userId),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'setup',
            action: 'delete',
            entityType: 'user',
            entityId: userId,
            actor: currentUser?.username,
            summary: `Deleted user "${target.username}".`,
          }),
        }),
        (prev) => ({
          ...prev,
          users: mergeMissingById(prev.users, [target]),
        }),
        'warning'
      );
    },
    [currentUser?.username, db.users, isOwner, mutateWithScopedUndo]
  );

  const completeSetup = useCallback(() => {
    setDb((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      setupCompleted: true,
      auditLogs: appendAudit(prev.auditLogs, {
        screen: 'setup',
        action: 'update',
        entityType: 'setup_wizard',
        entityId: 'completed',
        actor: currentUser?.username,
        summary: 'Completed agency setup wizard.',
      }),
    }));
    setActiveScreenRaw('dashboard');
    notify('Setup complete! You can edit anything anytime under Setup.', 'success');
  }, [currentUser?.username, notify]);

  // ---------------- PURCHASE ----------------
  const validatePurchasePatch = useCallback(
    (
      sourceDb: LedgerDatabase,
      date: string,
      publicationId: string,
      patch: {
        quantity?: number;
        suppliedOverride?: number | null;
        balanceOverride?: number | null;
      }
    ): { ok: true; nextQty: number; nextSuppliedOverride: number | null; nextBalanceOverride: number | null } | { ok: false; error: string } => {
      const existing = sourceDb.purchases.find(
        (p) => p.date === date && p.publicationId === publicationId
      );
      const nextQty = patch.quantity !== undefined ? patch.quantity : (existing?.quantity ?? 0);
      const nextSuppliedOverride =
        'suppliedOverride' in patch
          ? patch.suppliedOverride ?? null
          : (existing?.suppliedOverride ?? null);
      const nextBalanceOverride =
        'balanceOverride' in patch
          ? patch.balanceOverride ?? null
          : (existing?.balanceOverride ?? null);

      const autoSupplied = computeAutoSuppliedQty(date, publicationId, sourceDb);
      const autoBalance = computeAutoBalanceQty(date, publicationId, sourceDb);

      const effectiveSupplied =
        nextSuppliedOverride !== null ? nextSuppliedOverride : autoSupplied;
      const effectiveBalance =
        nextBalanceOverride !== null ? nextBalanceOverride : autoBalance;

      const check = validatePurchaseTally({
        receivedQty: nextQty,
        suppliedQty: effectiveSupplied,
        balanceQty: effectiveBalance,
      });
      if (!check.ok) return { ok: false, error: check.error };
      return { ok: true, nextQty, nextSuppliedOverride, nextBalanceOverride };
    },
    []
  );

  const upsertPurchaseRow = useCallback(
    (
      date: string,
      publicationId: string,
      patch: {
        quantity?: number;
        suppliedOverride?: number | null;
        balanceOverride?: number | null;
        note?: string;
      },
      summaryBuilder: (prevQty: number) => string,
      options?: { skipValidation?: boolean }
    ): { ok: boolean; error?: string } => {
      if (!options?.skipValidation) {
        const precheck = validatePurchasePatch(db, date, publicationId, patch);
        if (!precheck.ok) return precheck;
      }

      const now = new Date().toISOString();
      setDb((prev) => {
        if (!options?.skipValidation) {
          const recheck = validatePurchasePatch(prev, date, publicationId, patch);
          if (!recheck.ok) return prev;
        }
        const existing = prev.purchases.find(
          (p) => p.date === date && p.publicationId === publicationId
        );
        const nextQty =
          patch.quantity !== undefined
            ? Math.max(0, Math.trunc(Number.isFinite(patch.quantity) ? patch.quantity : 0))
            : (existing?.quantity ?? 0);
        const nextSuppliedOverride =
          'suppliedOverride' in patch
            ? patch.suppliedOverride === null || patch.suppliedOverride === undefined
              ? null
              : Math.max(0, Math.trunc(patch.suppliedOverride))
            : (existing?.suppliedOverride ?? null);
        const nextBalanceOverride =
          'balanceOverride' in patch
            ? patch.balanceOverride === null || patch.balanceOverride === undefined
              ? null
              : Math.max(0, Math.trunc(patch.balanceOverride))
            : (existing?.balanceOverride ?? null);
        const nextNote = patch.note !== undefined ? patch.note : existing?.note;

        const retained = prev.purchases.filter(
          (p) => !(p.date === date && p.publicationId === publicationId)
        );
        const keepRow =
          nextQty > 0 || nextSuppliedOverride !== null || nextBalanceOverride !== null || Boolean(nextNote);

        const purchases = keepRow
          ? [
              ...retained,
              {
                id: existing?.id ?? makeId('pur'),
                date,
                publicationId,
                quantity: nextQty,
                suppliedOverride: nextSuppliedOverride,
                balanceOverride: nextBalanceOverride,
                note: nextNote,
                updatedAt: now,
              },
            ]
          : retained;

        const baseNext: LedgerDatabase = {
          ...prev,
          updatedAt: now,
          purchases,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'purchase',
            action: existing ? (keepRow ? 'update' : 'delete') : 'create',
            entityType: 'purchase',
            entityId: `${date}:${publicationId}`,
            actor: currentUser?.username,
            summary: summaryBuilder(existing?.quantity ?? 0),
          }),
        };
        const syncedCash = reconcilePurchaseSalesCashEntry(date, baseNext, now);
        return syncedCash.changed
          ? { ...baseNext, cashEntries: syncedCash.cashEntries }
          : baseNext;
      });
      return { ok: true };
    },
    [currentUser?.username, db, validatePurchasePatch]
  );

  const setPurchaseQty = useCallback(
    (date: string, publicationId: string, quantity: number, note?: string) => {
      const pubName = db.publications.find((p) => p.id === publicationId)?.nameEn ?? publicationId;
      return upsertPurchaseRow(
        date,
        publicationId,
        { quantity, note },
        (prevQty) => `Purchase received ${pubName} on ${date}: ${prevQty} -> ${quantity}`
      );
    },
    [db.publications, upsertPurchaseRow]
  );

  const setPurchaseSuppliedOverride = useCallback(
    (date: string, publicationId: string, value: number | null) => {
      const pubName = db.publications.find((p) => p.id === publicationId)?.nameEn ?? publicationId;
      return upsertPurchaseRow(
        date,
        publicationId,
        { suppliedOverride: value },
        () =>
          value === null
            ? `Reset supplied override for ${pubName} on ${date}`
            : `Overrode supplied for ${pubName} on ${date}: ${value}`
      );
    },
    [db.publications, upsertPurchaseRow]
  );

  const setPurchaseBalanceOverride = useCallback(
    (date: string, publicationId: string, value: number | null) => {
      const pubName = db.publications.find((p) => p.id === publicationId)?.nameEn ?? publicationId;
      return upsertPurchaseRow(
        date,
        publicationId,
        { balanceOverride: value },
        () =>
          value === null
            ? `Reset balance override for ${pubName} on ${date}`
            : `Overrode balance for ${pubName} on ${date}: ${value}`
      );
    },
    [db.publications, upsertPurchaseRow]
  );

  const resetPurchaseOverrides = useCallback(
    (date: string, publicationId: string) => {
      const pubName = db.publications.find((p) => p.id === publicationId)?.nameEn ?? publicationId;
      upsertPurchaseRow(
        date,
        publicationId,
        { suppliedOverride: null, balanceOverride: null },
        () => `Reset overrides for ${pubName} on ${date}`,
        { skipValidation: true }
      );
    },
    [db.publications, upsertPurchaseRow]
  );

  const copyPurchasesFromDate = useCallback(
    (fromDate: string, toDate: string) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const uniqueByPub = new Map<string, typeof prev.purchases[number]>();
        for (const s of prev.purchases) {
          if (s.date === fromDate && s.quantity > 0) uniqueByPub.set(s.publicationId, s);
        }
        if (uniqueByPub.size === 0) return prev;
        const retained = prev.purchases.filter((p) => p.date !== toDate);
        const copied = [...uniqueByPub.values()].map((s) => ({
          id: makeId('pur'),
          date: toDate,
          publicationId: s.publicationId,
          quantity: s.quantity,
          suppliedOverride: null,
          balanceOverride: null,
          note: s.note,
          updatedAt: now,
        }));
        const baseNext: LedgerDatabase = {
          ...prev,
          updatedAt: now,
          purchases: [...retained, ...copied],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'purchase',
            action: 'create',
            entityType: 'purchase_batch',
            entityId: toDate,
            actor: currentUser?.username,
            summary: `Copied ${copied.length} purchase entries from ${fromDate} to ${toDate}.`,
          }),
        };
        const syncedCash = reconcilePurchaseSalesCashEntry(toDate, baseNext, now);
        return syncedCash.changed
          ? { ...baseNext, cashEntries: syncedCash.cashEntries }
          : baseNext;
      });
    },
    [currentUser?.username]
  );

  // ---------------- SUPPLY & RETURNS ----------------
  const setSupplyQty = useCallback(
    (date: string, partyId: string, publicationId: string, quantity: number) => {
      const safeQty = Math.max(0, Math.trunc(Number.isFinite(quantity) ? quantity : 0));
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.supplies.find(
          (s) => s.date === date && s.partyId === partyId && s.publicationId === publicationId
        );
        const existingRet = prev.returns.find(
          (r) => r.date === date && r.partyId === partyId && r.publicationId === publicationId
        );
        if ((existing?.quantity ?? 0) === safeQty && (!existingRet || existingRet.quantity <= safeQty)) {
          return prev;
        }
        const party = prev.parties.find((p) => p.id === partyId);
        const pub = prev.publications.find((p) => p.id === publicationId);

        const retainedSupplies = prev.supplies.filter(
          (s) => !(s.date === date && s.partyId === partyId && s.publicationId === publicationId)
        );
        const supplies =
          safeQty === 0
            ? retainedSupplies
            : [
                ...retainedSupplies,
                { id: existing?.id ?? makeId('sup'), date, partyId, publicationId, quantity: safeQty, updatedAt: now },
              ];

        let returns = prev.returns;
        if (existingRet && existingRet.quantity > safeQty) {
          const retainedReturns = prev.returns.filter(
            (r) => !(r.date === date && r.partyId === partyId && r.publicationId === publicationId)
          );
          returns =
            safeQty === 0
              ? retainedReturns
              : [...retainedReturns, { ...existingRet, quantity: safeQty, updatedAt: now }];
        }

        return {
          ...prev,
          updatedAt: now,
          supplies,
          returns,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'supply',
            action: existing ? (safeQty === 0 ? 'delete' : 'update') : 'create',
            entityType: 'supply',
            entityId: `${date}:${partyId}:${publicationId}`,
            actor: currentUser?.username,
            summary: `Supply ${party?.nameEn ?? partyId} / ${pub?.nameEn ?? publicationId} on ${date}: ${existing?.quantity ?? 0} -> ${safeQty}`,
          }),
        };
      });
    },
    [currentUser?.username]
  );

  const batchSetSupplies = useCallback(
    (
      date: string,
      items: Array<{ partyId: string; publicationId: string; quantity: number }>,
      summary: string
    ) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const retained = prev.supplies.filter((s) => s.date !== date);
        const dedupedItems = new Map<string, { partyId: string; publicationId: string; quantity: number }>();
        for (const item of items) {
          if (item.quantity > 0) dedupedItems.set(`${item.partyId}|${item.publicationId}`, item);
        }
        const nextEntries = [...dedupedItems.values()].map((i) => ({
          id: makeId('sup'),
          date,
          partyId: i.partyId,
          publicationId: i.publicationId,
          quantity: Math.max(0, Math.trunc(i.quantity)),
          updatedAt: now,
        }));
        return {
          ...prev,
          updatedAt: now,
          supplies: [...retained, ...nextEntries],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'supply',
            action: 'create',
            entityType: 'supply_batch',
            entityId: date,
            actor: currentUser?.username,
            summary,
          }),
        };
      });
    },
    [currentUser?.username]
  );

  // ---------------- EMPLOYEE SUPPLY SHEET (PHASE 4) ----------------
  const setEmployeeSupplyQty = useCallback(
    (
      date: string,
      employeeId: string,
      publicationId: string,
      quantity: number
    ): { ok: boolean; error?: string } => {
      const existingRet =
        db.employeeReturns.find(
          (r) => r.date === date && r.employeeId === employeeId && r.publicationId === publicationId
        )?.quantity ?? 0;

      const check = validateEmployeeSupplyRow({ suppliedQty: quantity, returnQty: existingRet });
      if (!check.ok) {
        return {
          ok: false,
          error:
            Number.isInteger(quantity) && quantity >= 0 && quantity < existingRet
              ? `Supplied (${quantity}) cannot be less than Return (${existingRet}). Reduce Return first.`
              : check.error,
        };
      }

      const now = new Date().toISOString();
      setDb((prev) => {
        const retQty =
          prev.employeeReturns.find(
            (r) => r.date === date && r.employeeId === employeeId && r.publicationId === publicationId
          )?.quantity ?? 0;
        if (!validateEmployeeSupplyRow({ suppliedQty: quantity, returnQty: retQty }).ok) {
          return prev;
        }
        const existing = prev.employeeSupplies.find(
          (s) => s.date === date && s.employeeId === employeeId && s.publicationId === publicationId
        );
        if ((existing?.quantity ?? 0) === quantity) return prev;

        const emp = prev.employees.find((e) => e.id === employeeId);
        const pub = prev.publications.find((p) => p.id === publicationId);
        const retained = prev.employeeSupplies.filter(
          (s) => !(s.date === date && s.employeeId === employeeId && s.publicationId === publicationId)
        );
        const employeeSupplies =
          quantity === 0
            ? retained
            : [
                ...retained,
                {
                  id: existing?.id ?? makeId('esup'),
                  date,
                  employeeId,
                  publicationId,
                  quantity,
                  updatedAt: now,
                },
              ];

        const baseNext: LedgerDatabase = {
          ...prev,
          updatedAt: now,
          employeeSupplies,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'supply',
            action: existing ? (quantity === 0 ? 'delete' : 'update') : 'create',
            entityType: 'employee_supply',
            entityId: `${date}:${employeeId}:${publicationId}`,
            actor: currentUser?.username,
            summary: `Employee supply ${emp?.name ?? employeeId} / ${pub?.nameEn ?? publicationId} on ${date}: ${existing?.quantity ?? 0} -> ${quantity}`,
          }),
        };
        const syncedCash = reconcilePurchaseSalesCashEntry(date, baseNext, now);
        return syncedCash.changed
          ? { ...baseNext, cashEntries: syncedCash.cashEntries }
          : baseNext;
      });
      return { ok: true };
    },
    [currentUser?.username, db.employeeReturns]
  );

  const setEmployeeReturnQty = useCallback(
    (
      date: string,
      employeeId: string,
      publicationId: string,
      quantity: number
    ): { ok: boolean; error?: string } => {
      const existingSup =
        db.employeeSupplies.find(
          (s) => s.date === date && s.employeeId === employeeId && s.publicationId === publicationId
        )?.quantity ?? 0;

      const check = validateEmployeeSupplyRow({ suppliedQty: existingSup, returnQty: quantity });
      if (!check.ok) {
        return check;
      }

      const now = new Date().toISOString();
      setDb((prev) => {
        const supQty =
          prev.employeeSupplies.find(
            (s) => s.date === date && s.employeeId === employeeId && s.publicationId === publicationId
          )?.quantity ?? 0;
        if (!validateEmployeeSupplyRow({ suppliedQty: supQty, returnQty: quantity }).ok) {
          return prev;
        }
        const existing = prev.employeeReturns.find(
          (r) => r.date === date && r.employeeId === employeeId && r.publicationId === publicationId
        );
        if ((existing?.quantity ?? 0) === quantity) return prev;

        const emp = prev.employees.find((e) => e.id === employeeId);
        const pub = prev.publications.find((p) => p.id === publicationId);
        const retained = prev.employeeReturns.filter(
          (r) => !(r.date === date && r.employeeId === employeeId && r.publicationId === publicationId)
        );
        const employeeReturns =
          quantity === 0
            ? retained
            : [
                ...retained,
                {
                  id: existing?.id ?? makeId('eret'),
                  date,
                  employeeId,
                  publicationId,
                  quantity,
                  updatedAt: now,
                },
              ];

        const baseNext: LedgerDatabase = {
          ...prev,
          updatedAt: now,
          employeeReturns,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'supply',
            action: existing ? (quantity === 0 ? 'delete' : 'update') : 'create',
            entityType: 'employee_return',
            entityId: `${date}:${employeeId}:${publicationId}`,
            actor: currentUser?.username,
            summary: `Employee return ${emp?.name ?? employeeId} / ${pub?.nameEn ?? publicationId} on ${date}: ${existing?.quantity ?? 0} -> ${quantity}`,
          }),
        };
        const syncedCash = reconcilePurchaseSalesCashEntry(date, baseNext, now);
        return syncedCash.changed
          ? { ...baseNext, cashEntries: syncedCash.cashEntries }
          : baseNext;
      });
      return { ok: true };
    },
    [currentUser?.username, db.employeeSupplies]
  );

  const clearDayEmployeeSupplies = useCallback(
    (date: string) => {
      const removedSupplies = db.employeeSupplies.filter((s) => s.date === date);
      const removedReturns = db.employeeReturns.filter((r) => r.date === date);
      const removedCount = removedSupplies.length + removedReturns.length;
      if (removedCount === 0) return;

      mutateWithScopedUndo(
        `Cleared ${removedSupplies.length} supply and ${removedReturns.length} return entries for ${date}`,
        (prev) => {
          const now = new Date().toISOString();
          const baseNext: LedgerDatabase = {
            ...prev,
            updatedAt: now,
            employeeSupplies: prev.employeeSupplies.filter((s) => s.date !== date),
            employeeReturns: prev.employeeReturns.filter((r) => r.date !== date),
            auditLogs: appendAudit(prev.auditLogs, {
              screen: 'supply',
              action: 'delete',
              entityType: 'employee_supply_batch',
              entityId: date,
              actor: currentUser?.username,
              summary: `Cleared ${removedSupplies.length} employee supply and ${removedReturns.length} return entries on ${date}.`,
            }),
          };
          const syncedCash = reconcilePurchaseSalesCashEntry(date, baseNext, now);
          return syncedCash.changed
            ? { ...baseNext, cashEntries: syncedCash.cashEntries }
            : baseNext;
        },
        (prev) => {
          const restored: LedgerDatabase = {
            ...prev,
            employeeSupplies: mergeMissingByKey(
              prev.employeeSupplies,
              removedSupplies,
              (s) => `${s.date}|${s.employeeId}|${s.publicationId}`
            ),
            employeeReturns: mergeMissingByKey(
              prev.employeeReturns,
              removedReturns,
              (r) => `${r.date}|${r.employeeId}|${r.publicationId}`
            ),
          };
          const syncedCash = reconcilePurchaseSalesCashEntry(date, restored);
          return syncedCash.changed
            ? { ...restored, cashEntries: syncedCash.cashEntries }
            : restored;
        },
        'warning'
      );
    },
    [currentUser?.username, db.employeeReturns, db.employeeSupplies, mutateWithScopedUndo]
  );

  const clearDaySupplies = useCallback(
    (date: string) => {
      const removedSupplies = db.supplies.filter((s) => s.date === date);
      const removedReturns = db.returns.filter((r) => r.date === date);
      const removedCount = removedSupplies.length;
      mutateWithScopedUndo(
        `Cleared ${removedCount} supply entries for ${date}`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          supplies: prev.supplies.filter((s) => s.date !== date),
          returns: prev.returns.filter((r) => r.date !== date),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'supply',
            action: 'delete',
            entityType: 'supply_batch',
            entityId: date,
            actor: currentUser?.username,
            summary: `Cleared ${removedCount} supply entries (and returns) on ${date}.`,
          }),
        }),
        (prev) => ({
          ...prev,
          supplies: mergeMissingByKey(
            prev.supplies,
            removedSupplies,
            (s) => `${s.date}|${s.partyId}|${s.publicationId}`
          ),
          returns: mergeMissingByKey(
            prev.returns,
            removedReturns,
            (r) => `${r.date}|${r.partyId}|${r.publicationId}`
          ),
        }),
        'warning'
      );
    },
    [currentUser?.username, db.returns, db.supplies, mutateWithScopedUndo]
  );

  const setReturnQty = useCallback(
    (date: string, partyId: string, publicationId: string, quantity: number): boolean => {
      const suppliedQty =
        db.supplies.find(
          (s) => s.date === date && s.partyId === partyId && s.publicationId === publicationId
        )?.quantity ?? 0;
      const clampedQty = clampReturnQty(suppliedQty, quantity);
      const wasClamped = Math.max(0, Math.trunc(quantity || 0)) > suppliedQty;

      if (wasClamped) {
        notify(`Returns cannot exceed supplied copies (max ${suppliedQty}).`, 'warning');
      }

      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.returns.find(
          (r) => r.date === date && r.partyId === partyId && r.publicationId === publicationId
        );
        if ((existing?.quantity ?? 0) === clampedQty) return prev;
        const party = prev.parties.find((p) => p.id === partyId);
        const pub = prev.publications.find((p) => p.id === publicationId);

        const retained = prev.returns.filter(
          (r) => !(r.date === date && r.partyId === partyId && r.publicationId === publicationId)
        );
        const returns =
          clampedQty === 0
            ? retained
            : [
                ...retained,
                { id: existing?.id ?? makeId('ret'), date, partyId, publicationId, quantity: clampedQty, updatedAt: now },
              ];

        return {
          ...prev,
          updatedAt: now,
          returns,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'supply',
            action: existing ? (clampedQty === 0 ? 'delete' : 'update') : 'create',
            entityType: 'return',
            entityId: `${date}:${partyId}:${publicationId}`,
            actor: currentUser?.username,
            summary: `Return ${party?.nameEn ?? partyId} / ${pub?.nameEn ?? publicationId} on ${date}: ${existing?.quantity ?? 0} -> ${clampedQty}`,
          }),
        };
      });
      return !wasClamped;
    },
    [currentUser?.username, db.supplies, notify]
  );

  // ---------------- PARTIES ----------------
  const addPartyByName = useCallback(
    (rawName: string): Party | null => {
      const name = rawName.trim();
      if (!name) return null;
      const lower = name.toLowerCase();
      const existing = db.parties.find(
        (p) => p.nameEn.trim().toLowerCase() === lower || p.nameTa.trim().toLowerCase() === lower
      );
      if (existing) {
        if (!existing.active) {
          setDb((prev) => ({
            ...prev,
            updatedAt: new Date().toISOString(),
            parties: prev.parties.map((p) => (p.id === existing.id ? { ...p, active: true } : p)),
            partyNameHistory: addNameToHistory(prev.partyNameHistory, name),
          }));
        }
        return { ...existing, active: true };
      }

      const created: Party = {
        id: makeId('party'),
        nameTa: name,
        nameEn: name,
        phone: '',
        area: '',
        isHome: false,
        isIndividualHouse: false,
        commissionBps: 0,
        publicationCommissionBps: {},
        openingBalancePaise: 0,
        openingBalanceDate: selectedDate,
        defaultQty: {},
        sortOrder: db.parties.length + 1,
        active: true,
      };
      setDb((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        parties: [...prev.parties, created],
        partyNameHistory: addNameToHistory(prev.partyNameHistory, name),
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'supply',
          action: 'create',
          entityType: 'party',
          entityId: created.id,
          actor: currentUser?.username,
          summary: `Added party: ${name}`,
        }),
      }));
      return created;
    },
    [currentUser?.username, db.parties, selectedDate]
  );

  const renameParty = useCallback(
    (partyId: string, rawName: string) => {
      const newName = rawName.trim();
      if (!newName) return;
      setDb((prev) => {
        const target = prev.parties.find((p) => p.id === partyId);
        if (!target) return prev;
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          parties: prev.parties.map((p) =>
            p.id === partyId ? { ...p, nameEn: newName, nameTa: newName } : p
          ),
          partyNameHistory: addNameToHistory(prev.partyNameHistory, newName),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'supply',
            action: 'update',
            entityType: 'party',
            entityId: partyId,
            actor: currentUser?.username,
            summary: `Renamed party: ${target.nameEn} -> ${newName}`,
          }),
        };
      });
    },
    [currentUser?.username]
  );

  const createQuickSupplyBill = useCallback(
    (
      date: string,
      customerName: string,
      items: Array<{ publicationId: string; quantity: number }>
    ): string | null => {
      const name = customerName.trim();
      if (!name) return null;
      const validItems = items.filter((i) => i.quantity > 0);
      if (validItems.length === 0) return null;

      const now = new Date().toISOString();
      const lower = name.toLowerCase();
      let partyId = '';

      setDb((prev) => {
        const existing = prev.parties.find(
          (p) => p.nameEn.trim().toLowerCase() === lower || p.nameTa.trim().toLowerCase() === lower
        );
        let parties = prev.parties;
        if (existing) {
          partyId = existing.id;
          if (!existing.active) {
            parties = prev.parties.map((p) => (p.id === existing.id ? { ...p, active: true } : p));
          }
        } else {
          partyId = makeId('party');
          parties = [
            ...prev.parties,
            {
              id: partyId,
              nameTa: name,
              nameEn: name,
              phone: '',
              area: '',
              isHome: false,
              isIndividualHouse: true,
              commissionBps: 0,
              publicationCommissionBps: {},
              openingBalancePaise: 0,
              openingBalanceDate: date,
              defaultQty: {},
              sortOrder: prev.parties.length + 1,
              active: true,
            },
          ];
        }

        let supplies = prev.supplies;
        for (const item of validItems) {
          const safeQty = Math.max(0, Math.trunc(item.quantity));
          supplies = supplies.filter(
            (s) => !(s.date === date && s.partyId === partyId && s.publicationId === item.publicationId)
          );
          if (safeQty > 0) {
            supplies = [
              ...supplies,
              { id: makeId('sup'), date, partyId, publicationId: item.publicationId, quantity: safeQty, updatedAt: now },
            ];
          }
        }

        return {
          ...prev,
          updatedAt: now,
          parties,
          partyNameHistory: addNameToHistory(prev.partyNameHistory, name),
          supplies,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'bills',
            action: 'create',
            entityType: 'supply_bill',
            entityId: `${date}:${partyId}`,
            actor: currentUser?.username,
            summary: `Created Supply Bill for ${name} on ${date} (${validItems.length} item(s)).`,
          }),
        };
      });

      const match = db.parties.find(
        (p) => p.nameEn.trim().toLowerCase() === lower || p.nameTa.trim().toLowerCase() === lower
      );
      return match?.id ?? partyId;
    },
    [currentUser?.username, db.parties]
  );

  // ---------------- SCHEMA V6: SUPPLY ADD EMPLOYEE + ACTUAL SALES COMPARISON ----------------
  const addEmployeeByName = useCallback(
    (rawName: string, rawArea = ''): Employee | null => {
      if (!isOwner) {
        notify('Only Owner can add employees.', 'warning');
        return null;
      }
      const name = rawName.trim();
      if (!name) return null;
      const existing = db.employees.find(
        (e) => e.name.trim().toLowerCase() === name.toLowerCase()
      );
      if (existing) {
        if (!existing.active) {
          const now = new Date().toISOString();
          setDb((prev) => ({
            ...prev,
            updatedAt: now,
            employees: prev.employees.map((e) =>
              e.id === existing.id
                ? { ...e, active: true, area: rawArea.trim() || e.area, updatedAt: now }
                : e
            ),
          }));
        }
        return { ...existing, active: true };
      }
      const now = new Date().toISOString();
      const created: Employee = {
        id: makeId('emp'),
        name,
        phone: '',
        role: 'delivery',
        area: rawArea.trim(),
        salaryType: 'monthly',
        salaryPaise: 0,
        joiningDate: selectedDate,
        active: true,
        updatedAt: now,
      };
      setDb((prev) => ({
        ...prev,
        updatedAt: now,
        employees: [...prev.employees, created],
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'supply',
          action: 'create',
          entityType: 'employee',
          entityId: created.id,
          actor: currentUser?.username,
          summary: `Added employee from Supply Sheet: ${name}`,
        }),
      }));
      return created;
    },
    [currentUser?.username, db.employees, isOwner, notify, selectedDate]
  );

  const setEmployeeActualSales = useCallback(
    (
      date: string,
      employeeId: string,
      publicationId: string,
      actualSalesPaise: Paise,
      note?: string
    ): { ok: boolean; error?: string } => {
      if (!Number.isFinite(actualSalesPaise) || actualSalesPaise < 0) {
        return { ok: false, error: 'Sales amount cannot be negative.' };
      }
      const safePaise = Math.max(0, Math.round(actualSalesPaise));
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = (prev.employeeSalesLogs ?? []).find(
          (l) => l.date === date && l.employeeId === employeeId && l.publicationId === publicationId
        );
        const retained = (prev.employeeSalesLogs ?? []).filter(
          (l) => !(l.date === date && l.employeeId === employeeId && l.publicationId === publicationId)
        );
        const employeeSalesLogs =
          safePaise === 0 && (existing?.pendingAmountPaise === null || existing?.pendingAmountPaise === undefined)
            ? retained
            : [
                ...retained,
                {
                  id: existing?.id ?? makeId('esales'),
                  date,
                  employeeId,
                  publicationId,
                  actualSalesPaise: safePaise,
                  pendingAmountPaise: existing?.pendingAmountPaise ?? null,
                  note: note?.trim() || existing?.note,
                  updatedAt: now,
                },
              ];
        return {
          ...prev,
          updatedAt: now,
          employeeSalesLogs,
        };
      });
      return { ok: true };
    },
    []
  );

  const setEmployeePendingAmount = useCallback(
    (
      date: string,
      employeeId: string,
      publicationId: string,
      pendingAmountPaise: Paise | null
    ): { ok: boolean; error?: string } => {
      if (
        pendingAmountPaise !== null &&
        (!Number.isFinite(pendingAmountPaise) || pendingAmountPaise < 0)
      ) {
        return { ok: false, error: 'Pending amount cannot be negative.' };
      }
      const safePending =
        pendingAmountPaise === null ? null : Math.max(0, Math.round(pendingAmountPaise));
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = (prev.employeeSalesLogs ?? []).find(
          (l) => l.date === date && l.employeeId === employeeId && l.publicationId === publicationId
        );
        const retained = (prev.employeeSalesLogs ?? []).filter(
          (l) => !(l.date === date && l.employeeId === employeeId && l.publicationId === publicationId)
        );
        const nextEntry = {
          id: existing?.id ?? makeId('esales'),
          date,
          employeeId,
          publicationId,
          actualSalesPaise: existing?.actualSalesPaise ?? 0,
          pendingAmountPaise: safePending,
          note: existing?.note,
          updatedAt: now,
        };
        const keep = nextEntry.actualSalesPaise > 0 || safePending !== null;
        return {
          ...prev,
          updatedAt: now,
          employeeSalesLogs: keep ? [...retained, nextEntry] : retained,
        };
      });
      return { ok: true };
    },
    []
  );

  const markEmployeePendingPaid = useCallback(
    (
      date: string,
      employeeId: string,
      publicationId: string
    ): { ok: boolean; error?: string } => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const supplied = (prev.employeeSupplies ?? [])
          .filter(
            (s) =>
              !s.deletedAt &&
              s.date === date &&
              s.employeeId === employeeId &&
              s.publicationId === publicationId
          )
          .reduce((sum, s) => sum + s.quantity, 0);
        const returned = (prev.employeeReturns ?? [])
          .filter(
            (r) =>
              !r.deletedAt &&
              r.date === date &&
              r.employeeId === employeeId &&
              r.publicationId === publicationId
          )
          .reduce((sum, r) => sum + r.quantity, 0);
        const employeeObj = (prev.employees ?? []).find((e) => e.id === employeeId);
        const monthlyQty = employeeObj
          ? computeEmployeeMonthlySupplyByPub(employeeObj, date, prev).get(publicationId)?.qty ?? 0
          : 0;
        const salesQty = Math.max(0, supplied - monthlyQty - returned);
        const { rule } = resolveRateRule(publicationId, date, prev.rateRules);
        const expectedSalesPaise = lineTotalPaise(salesQty, rule?.ratePaise ?? 0);

        const existing = (prev.employeeSalesLogs ?? []).find(
          (l) => l.date === date && l.employeeId === employeeId && l.publicationId === publicationId
        );
        const retained = (prev.employeeSalesLogs ?? []).filter(
          (l) => !(l.date === date && l.employeeId === employeeId && l.publicationId === publicationId)
        );
        const existingPending = existing?.pendingAmountPaise ?? 0;
        const settledActualPaise = Math.max(
          existing?.actualSalesPaise ?? 0,
          expectedSalesPaise > 0 ? expectedSalesPaise : existingPending
        );

        const nextEntry = {
          id: existing?.id ?? makeId('esales'),
          date,
          employeeId,
          publicationId,
          actualSalesPaise: settledActualPaise,
          pendingAmountPaise: 0,
          note: existing?.note,
          updatedAt: now,
        };
        return {
          ...prev,
          updatedAt: now,
          employeeSalesLogs: [...retained, nextEntry],
        };
      });
      return { ok: true };
    },
    []
  );

  // ---------------- SCHEMA V6: COMMISSION PARTIES (BULK BUYERS - NO SALARY) ----------------
  const upsertCommissionParty = useCallback(
    (party: CommissionParty): { ok: boolean; error?: string } => {
      const cleanName = party.name.trim();
      if (!cleanName) {
        return { ok: false, error: 'Party name is required.' };
      }
      const now = new Date().toISOString();
      const nextParty: CommissionParty = {
        ...party,
        name: cleanName,
        phone: party.phone.trim(),
        location: party.location.trim(),
        commissionBps: Math.max(0, Math.min(10000, Math.trunc(party.commissionBps || 0))),
        updatedAt: now,
      };
      setDb((prev) => {
        const list = prev.commissionParties ?? [];
        const exists = list.some((p) => p.id === nextParty.id);
        return {
          ...prev,
          updatedAt: now,
          commissionParties: exists
            ? list.map((p) => (p.id === nextParty.id ? nextParty : p))
            : [...list, nextParty],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'parties',
            action: exists ? 'update' : 'create',
            entityType: 'commission_party',
            entityId: nextParty.id,
            actor: currentUser?.username,
            summary: `${exists ? 'Updated' : 'Added'} commission party: ${cleanName}`,
          }),
        };
      });
      return { ok: true };
    },
    [currentUser?.username]
  );

  const deleteCommissionParty = useCallback(
    (partyId: string): { ok: boolean; error?: string } => {
      if (!isOwner) {
        return { ok: false, error: 'Only Owner can delete parties. Staff can add and edit only.' };
      }
      const target = (db.commissionParties ?? []).find((p) => p.id === partyId);
      if (!target) return { ok: false, error: 'Party not found.' };

      const hasSupplies = (db.partySupplies ?? []).some((s) => s.partyId === partyId);
      const hasPayments = (db.partyPayments ?? []).some((p) => p.partyId === partyId);
      const hasReturns = (db.returnLogs ?? []).some(
        (r) => r.sourceType === 'party' && r.sourceId === partyId
      );
      if (hasSupplies || hasPayments || hasReturns || target.openingBalancePaise !== 0) {
        return {
          ok: false,
          error: 'Cannot delete party with supply, return, or payment history. Deactivate instead.',
        };
      }

      mutateWithScopedUndo(
        `Deleted party "${target.name}"`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          commissionParties: (prev.commissionParties ?? []).filter((p) => p.id !== partyId),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'parties',
            action: 'delete',
            entityType: 'commission_party',
            entityId: partyId,
            actor: currentUser?.username,
            summary: `Deleted commission party: ${target.name}`,
          }),
        }),
        (prev) => ({
          ...prev,
          commissionParties: mergeMissingById(prev.commissionParties ?? [], [target]),
        }),
        'warning'
      );
      return { ok: true };
    },
    [currentUser?.username, db.commissionParties, db.partyPayments, db.partySupplies, db.returnLogs, isOwner, mutateWithScopedUndo]
  );

  const setPartyBulkSupplyQty = useCallback(
    (
      date: string,
      partyId: string,
      publicationId: string,
      quantity: number
    ): { ok: boolean; error?: string } => {
      if (!Number.isFinite(quantity) || !Number.isInteger(quantity) || quantity < 0) {
        return { ok: false, error: 'Supply quantity must be a whole number >= 0.' };
      }
      const now = new Date().toISOString();
      setDb((prev) => {
        const list = prev.partySupplies ?? [];
        const existing = list.find(
          (s) => s.date === date && s.partyId === partyId && s.publicationId === publicationId
        );
        const retained = list.filter(
          (s) => !(s.date === date && s.partyId === partyId && s.publicationId === publicationId)
        );
        const partySupplies =
          quantity === 0
            ? retained
            : [
                ...retained,
                {
                  id: existing?.id ?? makeId('psup'),
                  date,
                  partyId,
                  publicationId,
                  quantity,
                  updatedAt: now,
                },
              ];
        return {
          ...prev,
          updatedAt: now,
          partySupplies,
        };
      });
      return { ok: true };
    },
    []
  );

  const addPartyPayment = useCallback(
    (payment: {
      date: string;
      partyId: string;
      amountPaise: Paise;
      mode: PaymentMode;
      note?: string;
    }): boolean => {
      const safePaise = Math.max(0, Math.trunc(payment.amountPaise));
      if (safePaise <= 0) return false;
      const now = new Date().toISOString();
      setDb((prev) => {
        const party = (prev.commissionParties ?? []).find((p) => p.id === payment.partyId);
        const entry = {
          id: makeId('ppay'),
          date: payment.date,
          partyId: payment.partyId,
          amountPaise: safePaise,
          mode: payment.mode,
          note: payment.note?.trim() || undefined,
          createdAt: now,
          updatedAt: now,
        };
        return {
          ...prev,
          updatedAt: now,
          partyPayments: [entry, ...(prev.partyPayments ?? [])],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'parties',
            action: 'create',
            entityType: 'party_payment',
            entityId: entry.id,
            actor: currentUser?.username,
            summary: `Party payment Rs.${(safePaise / 100).toFixed(2)} from ${party?.name ?? payment.partyId}`,
          }),
        };
      });
      return true;
    },
    [currentUser?.username]
  );

  const deletePartyPayment = useCallback(
    (paymentId: string) => {
      const target = (db.partyPayments ?? []).find((p) => p.id === paymentId);
      if (!target) return;
      mutateWithScopedUndo(
        `Deleted party payment Rs.${(target.amountPaise / 100).toFixed(2)}`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          partyPayments: (prev.partyPayments ?? []).filter((p) => p.id !== paymentId),
        }),
        (prev) => ({
          ...prev,
          partyPayments: mergeMissingById(prev.partyPayments ?? [], [target]),
        }),
        'warning'
      );
    },
    [db.partyPayments, mutateWithScopedUndo]
  );

  // ---------------- SCHEMA V6: STANDALONE RETURNS LOG ----------------
  const upsertReturnLog = useCallback(
    (entry: {
      id?: string;
      date: string;
      sourceType: ReturnSourceType;
      sourceId: string;
      publicationId: string;
      quantity: number;
      notes?: string;
    }): { ok: boolean; error?: string } => {
      if (!entry.sourceId || !entry.publicationId) {
        return { ok: false, error: 'Source and Newspaper are required.' };
      }
      if (!Number.isFinite(entry.quantity) || !Number.isInteger(entry.quantity) || entry.quantity < 0) {
        return { ok: false, error: 'Returned quantity must be a whole number >= 0.' };
      }
      const now = new Date().toISOString();
      setDb((prev) => {
        const list = prev.returnLogs ?? [];
        const match = entry.id
          ? list.find((r) => r.id === entry.id)
          : list.find(
              (r) =>
                r.date === entry.date &&
                r.sourceType === entry.sourceType &&
                r.sourceId === entry.sourceId &&
                r.publicationId === entry.publicationId
            );
        const retained = list.filter((r) => (match ? r.id !== match.id : true));
        const returnLogs: ReturnLogEntry[] =
          entry.quantity === 0
            ? retained
            : [
                ...retained,
                {
                  id: match?.id ?? entry.id ?? makeId('rlog'),
                  date: entry.date,
                  sourceType: entry.sourceType,
                  sourceId: entry.sourceId,
                  publicationId: entry.publicationId,
                  quantity: entry.quantity,
                  notes: entry.notes?.trim() || undefined,
                  updatedAt: now,
                },
              ];
        const baseNext: LedgerDatabase = {
          ...prev,
          updatedAt: now,
          returnLogs,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'returns',
            action: entry.quantity === 0 ? 'delete' : match ? 'update' : 'create',
            entityType: 'return_log',
            entityId: match?.id ?? `${entry.date}:${entry.sourceType}:${entry.sourceId}:${entry.publicationId}`,
            actor: currentUser?.username,
            summary: `Return log (${entry.sourceType}) qty ${entry.quantity} on ${entry.date}.`,
          }),
        };
        const syncedCash = reconcilePurchaseSalesCashEntry(entry.date, baseNext, now);
        return syncedCash.changed
          ? { ...baseNext, cashEntries: syncedCash.cashEntries }
          : baseNext;
      });
      return { ok: true };
    },
    [currentUser?.username]
  );

  const deleteReturnLog = useCallback(
    (returnId: string) => {
      const target = (db.returnLogs ?? []).find((r) => r.id === returnId);
      if (!target) return;
      mutateWithScopedUndo(
        'Deleted return entry',
        (prev) => {
          const now = new Date().toISOString();
          const baseNext: LedgerDatabase = {
            ...prev,
            updatedAt: now,
            returnLogs: (prev.returnLogs ?? []).filter((r) => r.id !== returnId),
          };
          const syncedCash = reconcilePurchaseSalesCashEntry(target.date, baseNext, now);
          return syncedCash.changed
            ? { ...baseNext, cashEntries: syncedCash.cashEntries }
            : baseNext;
        },
        (prev) => {
          const restored: LedgerDatabase = {
            ...prev,
            returnLogs: mergeMissingById(prev.returnLogs ?? [], [target]),
          };
          const syncedCash = reconcilePurchaseSalesCashEntry(target.date, restored);
          return syncedCash.changed
            ? { ...restored, cashEntries: syncedCash.cashEntries }
            : restored;
        },
        'warning'
      );
    },
    [db.returnLogs, mutateWithScopedUndo]
  );

  // ---------------- SCHEMA V6: MONTHLY BILLING & SETTLEMENT ----------------
  const generateAllMonthlyBills = useCallback(
    (monthISO: string): { createdCount: number; rolledOverCount: number } => {
      const now = new Date().toISOString();
      const preview = buildOrRolloverMonthlyBills({ monthISO, db, nowISO: now });
      setDb((prev) => {
        const res = buildOrRolloverMonthlyBills({ monthISO, db: prev, nowISO: now });
        return {
          ...prev,
          updatedAt: now,
          monthlyBills: res.monthlyBills,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'bills',
            action: 'create',
            entityType: 'monthly_bills_batch',
            entityId: monthISO,
            actor: currentUser?.username,
            summary: `Generated ${res.createdCount} monthly bill(s) for ${monthISO} (${res.rolledOverCount} rolled over).`,
          }),
        };
      });
      return { createdCount: preview.createdCount, rolledOverCount: preview.rolledOverCount };
    },
    [currentUser?.username, db]
  );

  const generateCustomerMonthlyBill = useCallback(
    (monthISO: string, customerId: string): MonthlyBillRecord | null => {
      const now = new Date().toISOString();
      const preview = buildOrRolloverMonthlyBills({
        monthISO,
        customerIds: [customerId],
        db,
        nowISO: now,
      });
      const generated =
        preview.monthlyBills.find((b) => b.monthISO === monthISO && b.customerId === customerId) ??
        null;
      setDb((prev) => {
        const res = buildOrRolloverMonthlyBills({
          monthISO,
          customerIds: [customerId],
          db: prev,
          nowISO: now,
        });
        return {
          ...prev,
          updatedAt: now,
          monthlyBills: res.monthlyBills,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'bills',
            action: 'create',
            entityType: 'monthly_bill',
            entityId: `${monthISO}:${customerId}`,
            actor: currentUser?.username,
            summary: `Generated bill for customer ${generated?.customerName ?? customerId} (${monthISO}).`,
          }),
        };
      });
      return generated;
    },
    [currentUser?.username, db]
  );

  const updateMonthlyBillServiceCharge = useCallback(
    (billId: string, serviceChargePaise: Paise) => {
      const now = new Date().toISOString();
      setDb((prev) => ({
        ...prev,
        updatedAt: now,
        monthlyBills: (prev.monthlyBills ?? []).map((b) =>
          b.id === billId ? recalculateMonthlyBillRecord(b, { serviceChargePaise }, now) : b
        ),
      }));
    },
    []
  );

  const recordMonthlyBillPayment = useCallback(
    (params: {
      billId: string;
      amountPaise: Paise;
      mode: PaymentMode;
      date: string;
      note?: string;
      collectedByEmployeeId?: string;
    }): boolean => {
      const safePaise = Math.max(0, Math.trunc(params.amountPaise));
      if (safePaise <= 0) return false;
      const now = new Date().toISOString();
      setDb((prev) => {
        const bill = (prev.monthlyBills ?? []).find((b) => b.id === params.billId);
        if (!bill || bill.status === 'ROLLED_OVER') return prev;

        const customer = prev.parties.find((p) => p.id === bill.customerId);
        const resolvedEmp = customer
          ? resolveAssignedEmployee(customer, prev.employees)
          : undefined;
        const empId =
          params.collectedByEmployeeId ?? bill.assignedEmployeeId ?? resolvedEmp?.id;

        const payEntry: PaymentEntry = {
          id: makeId('pay'),
          date: params.date,
          partyId: bill.customerId,
          amountPaise: safePaise,
          mode: params.mode,
          note: params.note?.trim() || `Bill ${bill.monthISO}`,
          monthlyBillId: bill.id,
          collectedByEmployeeId: empId,
          createdAt: now,
          updatedAt: now,
        };

        const updatedBill = recalculateMonthlyBillRecord(
          bill,
          {
            paidAmountPaise: bill.paidAmountPaise + safePaise,
            paidAt: now,
            collectedByEmployeeId: empId,
          },
          now
        );

        return {
          ...prev,
          updatedAt: now,
          payments: [payEntry, ...prev.payments],
          monthlyBills: (prev.monthlyBills ?? []).map((b) =>
            b.id === bill.id ? updatedBill : b
          ),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'bills',
            action: 'update',
            entityType: 'monthly_bill_payment',
            entityId: bill.id,
            actor: currentUser?.username,
            summary: `Collected Rs.${(safePaise / 100).toFixed(2)} on ${bill.monthISO} bill for ${bill.customerName} (${updatedBill.status}).`,
          }),
        };
      });
      return true;
    },
    [currentUser?.username]
  );

  const markMonthlyBillPaid = useCallback(
    (
      billId: string,
      opts?: {
        mode?: PaymentMode;
        date?: string;
        note?: string;
        collectedByEmployeeId?: string;
      }
    ): boolean => {
      const target = (db.monthlyBills ?? []).find((b) => b.id === billId);
      if (!target || target.status === 'ROLLED_OVER') return false;
      const settleDate = opts?.date ?? selectedDate;
      const remaining = Math.max(0, target.balanceDuePaise);
      if (remaining > 0) {
        return recordMonthlyBillPayment({
          billId,
          amountPaise: remaining,
          mode: opts?.mode ?? 'cash',
          date: settleDate,
          note: opts?.note ?? `Settled ${target.monthISO} Bill`,
          collectedByEmployeeId: opts?.collectedByEmployeeId,
        });
      }
      const now = new Date().toISOString();
      setDb((prev) => ({
        ...prev,
        updatedAt: now,
        monthlyBills: (prev.monthlyBills ?? []).map((b) =>
          b.id === billId
            ? recalculateMonthlyBillRecord(
                b,
                {
                  status: 'PAID',
                  paidAt: now,
                  collectedByEmployeeId: opts?.collectedByEmployeeId ?? b.assignedEmployeeId,
                },
                now
              )
            : b
        ),
      }));
      return true;
    },
    [db.monthlyBills, recordMonthlyBillPayment, selectedDate]
  );

  // ---------------- PAYMENTS ----------------
  const addPayment = useCallback(
    (payment: Omit<PaymentEntry, 'id' | 'createdAt'>): boolean => {
      const safePaise: Paise = Math.max(0, Math.trunc(payment.amountPaise));
      if (safePaise <= 0) return false;
      const normNote = (payment.note ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      const isDuplicate = db.payments.some(
        (p) =>
          p.date === payment.date &&
          p.partyId === payment.partyId &&
          p.amountPaise === safePaise &&
          p.mode === payment.mode &&
          (p.note ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === normNote
      );
      if (isDuplicate) {
        notify('Duplicate payment skipped — identical record already exists.', 'warning');
        return false;
      }
      const now = new Date().toISOString();
      setDb((prev) => {
        const party = prev.parties.find((p) => p.id === payment.partyId);
        const entry: PaymentEntry = { ...payment, amountPaise: safePaise, id: makeId('pay'), createdAt: now };
        return {
          ...prev,
          updatedAt: now,
          payments: [entry, ...prev.payments],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'bills',
            action: 'create',
            entityType: 'payment',
            entityId: entry.id,
            actor: currentUser?.username,
            summary: `Payment Rs.${(safePaise / 100).toFixed(2)} from ${party?.nameEn ?? payment.partyId} (${payment.mode}) on ${payment.date}.`,
          }),
        };
      });
      return true;
    },
    [currentUser?.username, db.payments, notify]
  );

  const updatePayment = useCallback(
    (payment: PaymentEntry): boolean => {
      const safePaise: Paise = Math.max(0, Math.trunc(payment.amountPaise));
      if (safePaise <= 0) return false;
      setDb((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        payments: prev.payments.map((p) =>
          p.id === payment.id ? { ...payment, amountPaise: safePaise } : p
        ),
        cashEntries: prev.cashEntries.map((c) =>
          c.linkedPaymentId === payment.id ? { ...c, date: payment.date, amountPaise: safePaise } : c
        ),
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'bills',
          action: 'update',
          entityType: 'payment',
          entityId: payment.id,
          actor: currentUser?.username,
          summary: `Updated payment Rs.${(safePaise / 100).toFixed(2)} on ${payment.date}.`,
        }),
      }));
      return true;
    },
    [currentUser?.username]
  );

  const deletePayment = useCallback(
    (paymentId: string) => {
      const target = db.payments.find((p) => p.id === paymentId);
      if (!target) return;
      const removedCash = db.cashEntries.filter((c) => c.linkedPaymentId === paymentId);
      mutateWithScopedUndo(
        `Deleted payment Rs.${(target.amountPaise / 100).toFixed(2)}`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          payments: prev.payments.filter((p) => p.id !== paymentId),
          cashEntries: prev.cashEntries.filter((c) => c.linkedPaymentId !== paymentId),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'bills',
            action: 'delete',
            entityType: 'payment',
            entityId: paymentId,
            actor: currentUser?.username,
            summary: `Deleted payment Rs.${(target.amountPaise / 100).toFixed(2)} on ${target.date}.`,
          }),
        }),
        (prev) => ({
          ...prev,
          payments: mergeMissingById(prev.payments, [target]),
          cashEntries: mergeMissingById(prev.cashEntries, removedCash),
        }),
        'warning'
      );
    },
    [currentUser?.username, db.cashEntries, db.payments, mutateWithScopedUndo]
  );

  // ---------------- CASH BOOK ----------------
  const addCashEntry = useCallback(
    (entry: Omit<CashBookEntry, 'id' | 'createdAt'>): boolean => {
      const safePaise = Math.max(0, Math.trunc(entry.amountPaise));
      if (safePaise <= 0) return false;
      const headKey = (entry.headName ?? entry.headId ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      const normDesc = entry.description.trim().toLowerCase().replace(/\s+/g, ' ');
      const isDuplicate = db.cashEntries.some(
        (c) =>
          c.date === entry.date &&
          c.type === entry.type &&
          (c.headName ?? c.headId ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === headKey &&
          c.amountPaise === safePaise &&
          c.description.trim().toLowerCase().replace(/\s+/g, ' ') === normDesc
      );
      if (isDuplicate) {
        notify('Duplicate cash entry skipped — identical record already exists.', 'warning');
        return false;
      }
      const now = new Date().toISOString();
      setDb((prev) => {
        const cleanHeadName = entry.headName?.trim();
        const next: CashBookEntry = {
          ...entry,
          headId: entry.headId ?? '',
          headName: cleanHeadName,
          source: entry.source ?? 'manual',
          amountPaise: safePaise,
          id: makeId('cb'),
          createdAt: now,
          updatedAt: now,
        };
        return {
          ...prev,
          updatedAt: now,
          cashEntries: [next, ...prev.cashEntries],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'cashbook',
            action: 'create',
            entityType: 'cash_entry',
            entityId: next.id,
            actor: currentUser?.username,
            summary: `Cash ${entry.type}${cleanHeadName ? ` [${cleanHeadName}]` : ''} Rs.${(safePaise / 100).toFixed(2)} on ${entry.date}: ${entry.description}`,
          }),
        };
      });
      return true;
    },
    [currentUser?.username, db.cashEntries, notify]
  );

  const updateCashEntry = useCallback(
    (entry: CashBookEntry): boolean => {
      if (entry.source === 'purchase_sales') {
        notify('Purchase synced income updates automatically from the Purchase screen.', 'info');
        return false;
      }
      const now = new Date().toISOString();
      setDb((prev) => ({
        ...prev,
        updatedAt: now,
        cashEntries: prev.cashEntries.map((c) =>
          c.id === entry.id ? { ...entry, headName: entry.headName?.trim(), updatedAt: now } : c
        ),
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'cashbook',
          action: 'update',
          entityType: 'cash_entry',
          entityId: entry.id,
          actor: currentUser?.username,
          summary: `Updated cash entry (${entry.type}) Rs.${(entry.amountPaise / 100).toFixed(2)} on ${entry.date}.`,
        }),
      }));
      return true;
    },
    [currentUser?.username, notify]
  );

  const deleteCashEntry = useCallback(
    (entryId: string) => {
      const target = db.cashEntries.find((c) => c.id === entryId);
      if (!target) return;
      if (target.source === 'purchase_sales') {
        notify('Purchase synced income is controlled by Purchase entries and cannot be deleted manually.', 'warning');
        return;
      }
      mutateWithScopedUndo(
        `Deleted cash entry: ${target.description}`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          cashEntries: prev.cashEntries.filter((c) => c.id !== entryId),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'cashbook',
            action: 'delete',
            entityType: 'cash_entry',
            entityId: entryId,
            actor: currentUser?.username,
            summary: `Deleted cash entry (${target.type}) Rs.${(target.amountPaise / 100).toFixed(2)} on ${target.date}.`,
          }),
        }),
        (prev) => ({
          ...prev,
          cashEntries: mergeMissingById(prev.cashEntries, [target]),
        }),
        'warning'
      );
    },
    [currentUser?.username, db.cashEntries, mutateWithScopedUndo]
  );

  const upsertCashHead = useCallback(
    (head: CashBookHead) => {
      setDb((prev) => {
        const normKey = `${head.nameTa.trim().toLowerCase()}|${head.nameEn.trim().toLowerCase()}`;
        const match = prev.cashHeads.find(
          (h) =>
            h.id === head.id ||
            `${h.nameTa.trim().toLowerCase()}|${h.nameEn.trim().toLowerCase()}` === normKey
        );
        const nextHead = match ? { ...head, id: match.id } : head;
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          cashHeads: match
            ? prev.cashHeads.map((h) => (h.id === match.id ? nextHead : h))
            : [...prev.cashHeads, nextHead],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'cashbook',
            action: match ? 'update' : 'create',
            entityType: 'cash_head',
            entityId: nextHead.id,
            actor: currentUser?.username,
            summary: `${match ? 'Updated' : 'Added'} cash head: ${head.nameEn}`,
          }),
        };
      });
    },
    [currentUser?.username]
  );

  const deleteCashHead = useCallback(
    (headId: string) => {
      const target = db.cashHeads.find((h) => h.id === headId);
      if (!target) return;
      mutateWithScopedUndo(
        `Deleted head "${target.nameEn}"`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          cashHeads: prev.cashHeads.filter((h) => h.id !== headId),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'cashbook',
            action: 'delete',
            entityType: 'cash_head',
            entityId: headId,
            actor: currentUser?.username,
            summary: `Deleted cash head: ${target.nameEn}`,
          }),
        }),
        (prev) => ({
          ...prev,
          cashHeads: mergeMissingById(prev.cashHeads, [target]),
        }),
        'warning'
      );
    },
    [currentUser?.username, db.cashHeads, mutateWithScopedUndo]
  );

  // ---------------- EMPLOYEES, ATTENDANCE & ADVANCES (OWNER) ----------------
  const upsertEmployee = useCallback(
    (employee: Employee) => {
      if (!isOwner) return;
      setDb((prev) => {
        const exists = prev.employees.some((e) => e.id === employee.id);
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          employees: exists
            ? prev.employees.map((e) => (e.id === employee.id ? employee : e))
            : [...prev.employees, employee],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'employees',
            action: exists ? 'update' : 'create',
            entityType: 'employee',
            entityId: employee.id,
            actor: currentUser?.username,
            summary: `${exists ? 'Updated' : 'Added'} employee: ${employee.name} (${employee.role})`,
          }),
        };
      });
    },
    [currentUser?.username, isOwner]
  );

  const deleteEmployee = useCallback(
    (employeeId: string) => {
      if (!isOwner) return;
      const target = db.employees.find((e) => e.id === employeeId);
      if (!target) return;
      const removedAttendance = db.attendance.filter((a) => a.employeeId === employeeId);
      const removedAdvances = db.salaryAdvances.filter((s) => s.employeeId === employeeId);
      const assignedPartyIds = new Set(
        db.parties.filter((p) => p.assignedEmployeeId === employeeId).map((p) => p.id)
      );
      mutateWithScopedUndo(
        `Deleted employee "${target.name}"`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          employees: prev.employees.filter((e) => e.id !== employeeId),
          attendance: prev.attendance.filter((a) => a.employeeId !== employeeId),
          salaryAdvances: prev.salaryAdvances.filter((s) => s.employeeId !== employeeId),
          parties: prev.parties.map((p) =>
            p.assignedEmployeeId === employeeId ? { ...p, assignedEmployeeId: undefined } : p
          ),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'employees',
            action: 'delete',
            entityType: 'employee',
            entityId: employeeId,
            actor: currentUser?.username,
            summary: `Deleted employee: ${target.name}`,
          }),
        }),
        (prev) => ({
          ...prev,
          employees: mergeMissingById(prev.employees, [target]),
          attendance: mergeMissingByKey(
            prev.attendance,
            removedAttendance,
            (a) => `${a.date}|${a.employeeId}`
          ),
          salaryAdvances: mergeMissingById(prev.salaryAdvances, removedAdvances),
          parties: prev.parties.map((p) =>
            assignedPartyIds.has(p.id) && !p.assignedEmployeeId
              ? { ...p, assignedEmployeeId: employeeId }
              : p
          ),
        }),
        'warning'
      );
    },
    [
      currentUser?.username,
      db.attendance,
      db.employees,
      db.parties,
      db.salaryAdvances,
      isOwner,
      mutateWithScopedUndo,
    ]
  );

  const setAttendance = useCallback(
    (date: string, employeeId: string, status: AttendanceStatus, note?: string) => {
      if (!isOwner) return;
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.attendance.find(
          (a) => a.date === date && a.employeeId === employeeId
        );
        const emp = prev.employees.find((e) => e.id === employeeId);
        const retained = prev.attendance.filter(
          (a) => !(a.date === date && a.employeeId === employeeId)
        );
        const nextEntry: AttendanceEntry = {
          id: existing?.id ?? makeId('att'),
          date,
          employeeId,
          status,
          note: note ?? existing?.note,
          updatedAt: now,
        };
        return {
          ...prev,
          updatedAt: now,
          attendance: [...retained, nextEntry],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'employees',
            action: existing ? 'update' : 'create',
            entityType: 'attendance',
            entityId: `${date}:${employeeId}`,
            actor: currentUser?.username,
            summary: `Attendance ${emp?.name ?? employeeId} on ${date}: ${status}`,
          }),
        };
      });
    },
    [currentUser?.username, isOwner]
  );

  const markAllPresent = useCallback(
    (date: string) => {
      if (!isOwner) return;
      const now = new Date().toISOString();
      setDb((prev) => {
        const activeEmps = prev.employees.filter((e) => e.active);
        const retained = prev.attendance.filter((a) => a.date !== date);
        const entries: AttendanceEntry[] = activeEmps.map((emp) => ({
          id: makeId('att'),
          date,
          employeeId: emp.id,
          status: 'present',
          updatedAt: now,
        }));
        return {
          ...prev,
          updatedAt: now,
          attendance: [...retained, ...entries],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'employees',
            action: 'update',
            entityType: 'attendance_batch',
            entityId: date,
            actor: currentUser?.username,
            summary: `Marked all ${activeEmps.length} employee(s) present on ${date}.`,
          }),
        };
      });
      notify('All employees marked Present', 'success');
    },
    [currentUser?.username, isOwner, notify]
  );

  const addSalaryAdvance = useCallback(
    (advance: Omit<SalaryAdvance, 'id' | 'createdAt'>): boolean => {
      if (!isOwner) return false;
      const safePaise = Math.max(0, Math.trunc(advance.amountPaise));
      if (safePaise <= 0) return false;
      const now = new Date().toISOString();
      setDb((prev) => {
        const emp = prev.employees.find((e) => e.id === advance.employeeId);
        const entry: SalaryAdvance = {
          ...advance,
          amountPaise: safePaise,
          id: makeId('adv'),
          createdAt: now,
        };
        return {
          ...prev,
          updatedAt: now,
          salaryAdvances: [entry, ...prev.salaryAdvances],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'employees',
            action: 'create',
            entityType: 'salary_advance',
            entityId: entry.id,
            actor: currentUser?.username,
            summary: `Salary advance Rs.${(safePaise / 100).toFixed(2)} for ${emp?.name ?? advance.employeeId} on ${advance.date}.`,
          }),
        };
      });
      return true;
    },
    [currentUser?.username, isOwner]
  );

  const updateSalaryAdvance = useCallback(
    (advance: SalaryAdvance): boolean => {
      if (!isOwner) return false;
      setDb((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        salaryAdvances: prev.salaryAdvances.map((a) => (a.id === advance.id ? advance : a)),
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'employees',
          action: 'update',
          entityType: 'salary_advance',
          entityId: advance.id,
          actor: currentUser?.username,
          summary: `Updated salary advance Rs.${(advance.amountPaise / 100).toFixed(2)}.`,
        }),
      }));
      return true;
    },
    [currentUser?.username, isOwner]
  );

  const deleteSalaryAdvance = useCallback(
    (advanceId: string) => {
      if (!isOwner) return;
      const target = db.salaryAdvances.find((a) => a.id === advanceId);
      if (!target) return;
      mutateWithScopedUndo(
        `Deleted salary advance Rs.${(target.amountPaise / 100).toFixed(2)}`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          salaryAdvances: prev.salaryAdvances.filter((a) => a.id !== advanceId),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'employees',
            action: 'delete',
            entityType: 'salary_advance',
            entityId: advanceId,
            actor: currentUser?.username,
            summary: `Deleted salary advance Rs.${(target.amountPaise / 100).toFixed(2)}.`,
          }),
        }),
        (prev) => ({
          ...prev,
          salaryAdvances: mergeMissingById(prev.salaryAdvances, [target]),
        }),
        'warning'
      );
    },
    [currentUser?.username, db.salaryAdvances, isOwner, mutateWithScopedUndo]
  );

  // ---------------- EXTRAS (OWNER) ----------------
  const upsertExtra = useCallback(
    (extra: ExtraItem) => {
      if (!isOwner) return;
      setDb((prev) => {
        const exists = prev.extras.some((e) => e.id === extra.id);
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          extras: exists
            ? prev.extras.map((e) => (e.id === extra.id ? extra : e))
            : [...prev.extras, extra],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'setup',
            action: exists ? 'update' : 'create',
            entityType: 'extra',
            entityId: extra.id,
            actor: currentUser?.username,
            summary: `${exists ? 'Updated' : 'Added'} extra "${extra.name}" (${extra.type}, ${extra.target}, ${extra.frequency}) Rs.${(extra.amountPaise / 100).toFixed(2)}.`,
          }),
        };
      });
    },
    [currentUser?.username, isOwner]
  );

  const deleteExtra = useCallback(
    (extraId: string) => {
      if (!isOwner) return;
      const target = db.extras.find((e) => e.id === extraId);
      if (!target) return;
      mutateWithScopedUndo(
        `Deleted extra "${target.name}"`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          extras: prev.extras.filter((e) => e.id !== extraId),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'setup',
            action: 'delete',
            entityType: 'extra',
            entityId: extraId,
            actor: currentUser?.username,
            summary: `Deleted extra "${target.name}".`,
          }),
        }),
        (prev) => ({
          ...prev,
          extras: mergeMissingById(prev.extras, [target]),
        }),
        'warning'
      );
    },
    [currentUser?.username, db.extras, isOwner, mutateWithScopedUndo]
  );

  // ---------------- MASTERS ----------------
  const upsertPublication = useCallback(
    (pub: Publication) => {
      if (!isOwner) return;
      setDb((prev) => {
        const normKey = `${pub.nameTa.trim().toLowerCase()}|${pub.nameEn.trim().toLowerCase()}`;
        const match = prev.publications.find(
          (p) =>
            p.id === pub.id ||
            `${p.nameTa.trim().toLowerCase()}|${p.nameEn.trim().toLowerCase()}` === normKey
        );
        const nextPub = match ? { ...pub, id: match.id } : pub;
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          publications: match
            ? prev.publications.map((p) => (p.id === match.id ? nextPub : p))
            : [...prev.publications, nextPub],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'setup',
            action: match ? 'update' : 'create',
            entityType: 'publication',
            entityId: nextPub.id,
            actor: currentUser?.username,
            summary: `${match ? 'Updated' : 'Added'} newspaper: ${pub.nameEn}`,
          }),
        };
      });
    },
    [currentUser?.username, isOwner]
  );

  const deletePublication = useCallback(
    (pubId: string) => {
      if (!isOwner) return;
      const target = db.publications.find((p) => p.id === pubId);
      if (!target) return;
      const removedRateRules = db.rateRules.filter((r) => r.publicationId === pubId);
      const removedPurchases = db.purchases.filter((x) => x.publicationId === pubId);
      const removedSupplies = db.supplies.filter((x) => x.publicationId === pubId);
      const removedReturns = db.returns.filter((x) => x.publicationId === pubId);
      mutateWithScopedUndo(
        `Deleted newspaper "${target.nameEn}"`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          publications: prev.publications.filter((p) => p.id !== pubId),
          rateRules: prev.rateRules.filter((r) => r.publicationId !== pubId),
          purchases: prev.purchases.filter((x) => x.publicationId !== pubId),
          supplies: prev.supplies.filter((x) => x.publicationId !== pubId),
          returns: prev.returns.filter((x) => x.publicationId !== pubId),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'setup',
            action: 'delete',
            entityType: 'publication',
            entityId: pubId,
            actor: currentUser?.username,
            summary: `Deleted newspaper: ${target.nameEn}`,
          }),
        }),
        (prev) => ({
          ...prev,
          publications: mergeMissingById(prev.publications, [target]),
          rateRules: mergeMissingById(prev.rateRules, removedRateRules),
          purchases: mergeMissingByKey(
            prev.purchases,
            removedPurchases,
            (x) => `${x.date}|${x.publicationId}`
          ),
          supplies: mergeMissingByKey(
            prev.supplies,
            removedSupplies,
            (x) => `${x.date}|${x.partyId}|${x.publicationId}`
          ),
          returns: mergeMissingByKey(
            prev.returns,
            removedReturns,
            (x) => `${x.date}|${x.partyId}|${x.publicationId}`
          ),
        }),
        'warning'
      );
    },
    [
      currentUser?.username,
      db.publications,
      db.purchases,
      db.rateRules,
      db.returns,
      db.supplies,
      isOwner,
      mutateWithScopedUndo,
    ]
  );

  const upsertRateRule = useCallback(
    (rule: RateRule) => {
      if (!isOwner) return;
      setDb((prev) => {
        const match = prev.rateRules.find(
          (r) =>
            r.id === rule.id ||
            (r.publicationId === rule.publicationId &&
              r.effectiveFrom === rule.effectiveFrom &&
              r.weekday === rule.weekday)
        );
        const nextRule: RateRule = {
          ...(match ? { ...rule, id: match.id } : rule),
          purchaseRatePaise:
            typeof rule.purchaseRatePaise === 'number' ? rule.purchaseRatePaise : rule.ratePaise,
          isConfirmed: true,
        };
        const pub = prev.publications.find((p) => p.id === rule.publicationId);
        const updatedPubs = prev.publications.map((p) =>
          p.id === rule.publicationId ? { ...p, rateConfirmed: true } : p
        );
        const retained = prev.rateRules.filter(
          (r) =>
            !(
              r.publicationId === nextRule.publicationId &&
              r.effectiveFrom === nextRule.effectiveFrom &&
              r.weekday === nextRule.weekday
            )
        );
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          publications: updatedPubs,
          rateRules: [...retained, nextRule],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'setup',
            action: match ? 'update' : 'create',
            entityType: 'rate_rule',
            entityId: nextRule.id,
            actor: currentUser?.username,
            summary: `Rate for ${pub?.nameEn ?? rule.publicationId} from ${rule.effectiveFrom}${rule.weekday !== null ? ` (weekday ${rule.weekday})` : ''}: buy Rs.${(nextRule.purchaseRatePaise / 100).toFixed(2)} / sell Rs.${(nextRule.ratePaise / 100).toFixed(2)}`,
          }),
        };
      });
    },
    [currentUser?.username, isOwner]
  );

  const deleteRateRule = useCallback(
    (ruleId: string) => {
      if (!isOwner) return;
      const target = db.rateRules.find((r) => r.id === ruleId);
      if (!target) return;
      mutateWithScopedUndo(
        'Deleted rate rule',
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          rateRules: prev.rateRules.filter((r) => r.id !== ruleId),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'setup',
            action: 'delete',
            entityType: 'rate_rule',
            entityId: ruleId,
            actor: currentUser?.username,
            summary: `Deleted rate rule ${target.publicationId} (${target.effectiveFrom}).`,
          }),
        }),
        (prev) => ({
          ...prev,
          rateRules: mergeMissingByKey(
            prev.rateRules,
            [target],
            (r) => `${r.publicationId}|${r.effectiveFrom}|${r.weekday ?? 'base'}`
          ),
        }),
        'warning'
      );
    },
    [currentUser?.username, db.rateRules, isOwner, mutateWithScopedUndo]
  );

  const upsertParty = useCallback(
    (party: Party) => {
      setDb((prev) => {
        const normKey = `${party.nameTa.trim().toLowerCase()}|${party.nameEn.trim().toLowerCase()}|${party.area.trim().toLowerCase()}|${party.isHome ? '1' : '0'}`;
        const match = prev.parties.find(
          (p) =>
            p.id === party.id ||
            `${p.nameTa.trim().toLowerCase()}|${p.nameEn.trim().toLowerCase()}|${p.area.trim().toLowerCase()}|${p.isHome ? '1' : '0'}` === normKey
        );
        const nextParty = match ? { ...party, id: match.id } : party;
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          parties: match
            ? prev.parties.map((p) => (p.id === match.id ? nextParty : p))
            : [...prev.parties, nextParty],
          partyNameHistory: addNameToHistory(
            addNameToHistory(prev.partyNameHistory, party.nameEn),
            party.nameTa
          ),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'customers',
            action: match ? 'update' : 'create',
            entityType: 'party',
            entityId: nextParty.id,
            actor: currentUser?.username,
            summary: `${match ? 'Updated' : 'Added'} customer: ${party.nameEn}`,
          }),
        };
      });
    },
    [currentUser?.username]
  );

  const batchImportCustomers = useCallback(
    (parties: Party[], sourceLabel: string): number => {
      if (parties.length === 0) return 0;
      const now = new Date().toISOString();
      setDb((prev) => {
        const historySet = new Set(prev.partyNameHistory.map((n) => n.trim().toLowerCase()));
        const nextHistory = [...prev.partyNameHistory];
        for (const p of parties) {
          const clean = p.nameEn.trim();
          const lower = clean.toLowerCase();
          if (clean && !historySet.has(lower)) {
            historySet.add(lower);
            nextHistory.push(clean);
          }
        }
        return {
          ...prev,
          updatedAt: now,
          parties: [...prev.parties, ...parties],
          partyNameHistory: nextHistory,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'customers',
            action: 'create',
            entityType: 'customer_import',
            entityId: sourceLabel,
            actor: currentUser?.username,
            summary: `Imported ${parties.length} customer(s) from ${sourceLabel}.`,
          }),
        };
      });
      return parties.length;
    },
    [currentUser?.username]
  );

  const deleteParty = useCallback(
    (partyId: string, opts?: { force?: boolean }): { ok: boolean; error?: string } => {
      if (currentUser?.role !== 'owner') {
        const msg = 'Only the Owner can delete customers. Staff can view, add, and edit customers.';
        notify(msg, 'warning');
        return { ok: false, error: msg };
      }
      const target = db.parties.find((p) => p.id === partyId);
      if (!target) return { ok: false, error: 'Customer not found.' };

      const guard = canDeleteCustomer(currentUser?.role, partyId, db);
      if (!guard.ok && !opts?.force) {
        notify(guard.error ?? 'Cannot delete this customer.', 'warning');
        return guard;
      }

      const removedSupplies = opts?.force ? db.supplies.filter((s) => s.partyId === partyId) : [];
      const removedReturns = opts?.force ? db.returns.filter((r) => r.partyId === partyId) : [];
      const removedPayments = opts?.force ? db.payments.filter((p) => p.partyId === partyId) : [];
      const removedExtras = opts?.force ? (db.extras ?? []).filter((e) => e.partyId === partyId) : [];
      const removedSkips = opts?.force ? (db.skippedDeliveries ?? []).filter((sk) => sk.partyId === partyId) : [];
      const removedBills = opts?.force ? (db.monthlyBills ?? []).filter((b) => b.customerId === partyId) : [];

      mutateWithScopedUndo(
        `Deleted customer "${target.nameEn}"`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          parties: prev.parties.filter((p) => p.id !== partyId),
          ...(opts?.force
            ? {
                supplies: prev.supplies.filter((s) => s.partyId !== partyId),
                returns: prev.returns.filter((r) => r.partyId !== partyId),
                payments: prev.payments.filter((p) => p.partyId !== partyId),
                extras: (prev.extras ?? []).filter((e) => e.partyId !== partyId),
                skippedDeliveries: (prev.skippedDeliveries ?? []).filter((sk) => sk.partyId !== partyId),
                monthlyBills: (prev.monthlyBills ?? []).filter((b) => b.customerId !== partyId),
              }
            : {}),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'customers',
            action: 'delete',
            entityType: 'party',
            entityId: partyId,
            actor: currentUser?.username,
            summary: `Deleted customer: ${target.nameEn}${opts?.force ? ' (with history)' : ''}`,
          }),
        }),
        (prev) => ({
          ...prev,
          parties: mergeMissingById(prev.parties, [target]),
          ...(opts?.force
            ? {
                supplies: mergeMissingById(prev.supplies, removedSupplies),
                returns: mergeMissingById(prev.returns, removedReturns),
                payments: mergeMissingById(prev.payments, removedPayments),
                extras: mergeMissingById(prev.extras ?? [], removedExtras),
                skippedDeliveries: mergeMissingById(prev.skippedDeliveries ?? [], removedSkips),
                monthlyBills: mergeMissingById(prev.monthlyBills ?? [], removedBills),
              }
            : {}),
        }),
        'warning'
      );
      return { ok: true };
    },
    [
      currentUser?.role,
      currentUser?.username,
      db,
      mutateWithScopedUndo,
      notify,
    ]
  );

  const toggleCustomerDaySkip = useCallback(
    (date: string, partyId: string, note?: string) => {
      const now = new Date().toISOString();
      setDb((prev) => {
        const hasWholeSkip = prev.skippedDeliveries.some(
          (s) => s.date === date && s.partyId === partyId && !s.publicationId
        );
        const partyName = prev.parties.find((p) => p.id === partyId)?.nameEn ?? partyId;
        const retained = prev.skippedDeliveries.filter(
          (s) => !(s.date === date && s.partyId === partyId)
        );
        const nextSkipped = hasWholeSkip
          ? retained
          : [
              ...retained,
              { id: makeId('skip'), date, partyId, note, updatedAt: now },
            ];
        return {
          ...prev,
          updatedAt: now,
          skippedDeliveries: nextSkipped,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'bills',
            action: hasWholeSkip ? 'delete' : 'create',
            entityType: 'skipped_delivery',
            entityId: `${date}:${partyId}`,
            actor: currentUser?.username,
            summary: `${hasWholeSkip ? 'Resumed' : 'Skipped'} all papers for ${partyName} on ${date}.`,
          }),
        };
      });
    },
    [currentUser?.username]
  );

  const toggleCustomerPaperSkip = useCallback(
    (
      date: string,
      partyId: string,
      publicationId: string,
      note?: string
    ): { ok: boolean; error?: string } => {
      const wholeDaySkipped = db.skippedDeliveries.some(
        (s) => s.date === date && s.partyId === partyId && !s.publicationId
      );
      if (wholeDaySkipped) {
        return {
          ok: false,
          error: 'Whole day is skipped. Unskip the day first to toggle individual papers.',
        };
      }
      const now = new Date().toISOString();
      setDb((prev) => {
        if (
          prev.skippedDeliveries.some(
            (s) => s.date === date && s.partyId === partyId && !s.publicationId
          )
        ) {
          return prev;
        }
        const existing = prev.skippedDeliveries.find(
          (s) => s.date === date && s.partyId === partyId && s.publicationId === publicationId
        );
        const partyName = prev.parties.find((p) => p.id === partyId)?.nameEn ?? partyId;
        const pubName = prev.publications.find((p) => p.id === publicationId)?.nameEn ?? publicationId;
        const retained = prev.skippedDeliveries.filter(
          (s) => !(s.date === date && s.partyId === partyId && s.publicationId === publicationId)
        );
        const nextSkipped = existing
          ? retained
          : [
              ...retained,
              { id: makeId('skip'), date, partyId, publicationId, note, updatedAt: now },
            ];
        return {
          ...prev,
          updatedAt: now,
          skippedDeliveries: nextSkipped,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'bills',
            action: existing ? 'delete' : 'create',
            entityType: 'skipped_delivery',
            entityId: `${date}:${partyId}:${publicationId}`,
            actor: currentUser?.username,
            summary: `${existing ? 'Resumed' : 'Skipped'} ${pubName} for ${partyName} on ${date}.`,
          }),
        };
      });
      return { ok: true };
    },
    [currentUser?.username, db.skippedDeliveries]
  );

  // ---------------- SETTINGS & BACKUP (OWNER) ----------------
  const updateSettings = useCallback(
    (patch: Partial<AgencySettings>, summary = 'Updated agency settings') => {
      if (!isOwner) return;
      setDb((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        settings: { ...prev.settings, ...patch },
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'backup',
          action: 'settings',
          entityType: 'settings',
          entityId: 'agency',
          actor: currentUser?.username,
          summary,
        }),
      }));
    },
    [currentUser?.username, isOwner]
  );

  const createManualBackup = useCallback(
    async (downloadFile = true) => {
      if (!isOwner) return;
      const nowISO = new Date().toISOString();
      const updated: LedgerDatabase = {
        ...db,
        settings: { ...db.settings, lastManualBackupDate: nowISO },
      };
      const snapRes = await localLedgerRepository.createBackup(
        updated,
        `Manual Backup (${new Date().toLocaleDateString('en-IN')})`,
        'manual'
      );
      if (snapRes.ok) {
        setBackups(snapRes.snapshots);
      } else {
        setSaveStatus('error');
        setSaveError(snapRes.error);
        notify(`Snapshot save failed: ${snapRes.error}`, 'danger');
      }
      setDb({
        ...updated,
        auditLogs: appendAudit(updated.auditLogs, {
          screen: 'backup',
          action: 'backup',
          entityType: 'backup',
          entityId: snapRes.snapshots[0]?.id ?? 'manual',
          actor: currentUser?.username,
          summary: downloadFile
            ? 'Created manual backup & downloaded JSON.'
            : 'Created local snapshot backup.',
        }),
      });
      if (downloadFile) downloadJsonBackup(updated, 'manual');
      if (snapRes.ok) {
        notify('Backup saved successfully', 'success');
      } else if (downloadFile) {
        notify('JSON backup downloaded (local snapshot failed to save)', 'warning');
      }
    },
    [currentUser?.username, db, isOwner, notify]
  );

  const restoreFromDatabase = useCallback(
    async (nextDb: LedgerDatabase, sourceLabel: string) => {
      if (!isOwner) return;
      const preRes = await localLedgerRepository.createBackup(
        db,
        'Pre-restore safety copy',
        'pre_restore'
      );
      if (preRes.ok) {
        setBackups(preRes.snapshots);
      } else {
        notify(`Warning: pre-restore snapshot failed (${preRes.error})`, 'warning');
      }
      const restored: LedgerDatabase = {
        ...nextDb,
        updatedAt: new Date().toISOString(),
        auditLogs: appendAudit(nextDb.auditLogs, {
          screen: 'backup',
          action: 'restore',
          entityType: 'database',
          entityId: sourceLabel,
          actor: currentUser?.username,
          summary: `Restored database from ${sourceLabel}.`,
        }),
      };
      const saveRes = await localLedgerRepository.saveDatabase(restored, { forceFullWrite: true });
      if (!saveRes.ok) {
        setSaveStatus('error');
        setSaveError(saveRes.error);
        notify(`Restore failed: ${saveRes.error}`, 'danger');
        return;
      }
      skipNextSaveDbRef.current = restored;
      lastPersistedDbRef.current = restored;
      setSaveStatus('saved');
      setSaveError(null);
      lastSaveErrorRef.current = null;
      setDb(restored);
      notify('Database restored successfully', 'success');
    },
    [currentUser?.username, db, isOwner, notify]
  );

  const removeDuplicateData = useCallback(async (): Promise<number> => {
    if (!isOwner) return 0;
    const dbRes = deduplicateDatabase(db);
    const bakRes = deduplicateBackups(backups);
    const total = dbRes.totalRemoved + bakRes.removed;

    if (bakRes.removed > 0) {
      const saveBakRes = await localLedgerRepository.saveBackups(bakRes.snapshots);
      if (saveBakRes.ok) {
        setBackups(bakRes.snapshots);
      } else {
        notify(`Failed to save cleaned backups: ${saveBakRes.error}`, 'danger');
      }
    }

    if (dbRes.totalRemoved > 0) {
      setDb({
        ...dbRes.db,
        updatedAt: new Date().toISOString(),
        auditLogs: appendAudit(dbRes.db.auditLogs, {
          screen: 'backup',
          action: 'delete',
          entityType: 'deduplicate',
          entityId: 'database',
          actor: currentUser?.username,
          summary: `Removed ${dbRes.totalRemoved} duplicate record(s) and ${bakRes.removed} duplicate backup(s).`,
        }),
      });
    }

    notify(
      total > 0 ? `Removed ${total} duplicate record(s)` : 'No duplicates found — database is clean',
      total > 0 ? 'success' : 'info'
    );
    return total;
  }, [backups, currentUser?.username, db, isOwner, notify]);

  const clearAllData = useCallback(async () => {
    if (!isOwner) return;
    const prevPublications = db.publications;
    const prevRateRules = db.rateRules;
    const prevEmployees = db.employees;
    const prevEmployeeSupplies = db.employeeSupplies;
    const prevEmployeeReturns = db.employeeReturns;
    const prevAttendance = db.attendance;
    const prevSalaryAdvances = db.salaryAdvances;
    const prevExtras = db.extras;
    const prevParties = db.parties;
    const prevPartyNameHistory = db.partyNameHistory;
    const prevSkippedDeliveries = db.skippedDeliveries;
    const prevPurchases = db.purchases;
    const prevSupplies = db.supplies;
    const prevReturns = db.returns;
    const prevPayments = db.payments;
    const prevCashHeads = db.cashHeads;
    const prevCashEntries = db.cashEntries;
    const prevAuditLogs = db.auditLogs;
    const prevSettings = db.settings;
    const prevSetupCompleted = db.setupCompleted;
    const prevBackups = backups;

    const clearRes = await localLedgerRepository.clearAll();
    if (!clearRes.ok) {
      setSaveStatus('error');
      setSaveError(clearRes.error);
      notify(`Failed to clear data: ${clearRes.error}`, 'danger');
      return;
    }

    const empty = createEmptyDatabase();
    // Preserve current owner user account so clearing ledger data doesn't lock them out
    const resetDb: LedgerDatabase = {
      ...empty,
      users: db.users,
      settings: {
        ...empty.settings,
        agencyNameEn: db.settings.agencyNameEn,
        agencyNameTa: db.settings.agencyNameTa,
        ownerName: db.settings.ownerName,
        phone: db.settings.phone,
        address: db.settings.address,
      },
    };
    const saveRes = await localLedgerRepository.saveDatabase(resetDb, { forceFullWrite: true });
    if (!saveRes.ok) {
      setSaveStatus('error');
      setSaveError(saveRes.error);
      notify(`Failed to save empty database: ${saveRes.error}`, 'danger');
      return;
    }
    clearAllStorage();
    skipNextSaveDbRef.current = resetDb;
    lastPersistedDbRef.current = resetDb;
    setDb(resetDb);
    setBackups([]);
    setSelectedDate(getTodayISO());
    notify('All ledger data cleared', 'info', () => {
      void (async () => {
        const bakRes = await localLedgerRepository.saveBackups(prevBackups);
        if (bakRes.ok) setBackups(prevBackups);
        else notify(`Could not restore snapshots: ${bakRes.error}`, 'warning');
      })();
      setDb((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        setupCompleted: prev.setupCompleted || prevSetupCompleted,
        publications: mergeMissingById(prev.publications, prevPublications),
        rateRules: mergeMissingById(prev.rateRules, prevRateRules),
        employees: mergeMissingById(prev.employees, prevEmployees),
        employeeSupplies: mergeMissingByKey(
          prev.employeeSupplies,
          prevEmployeeSupplies,
          (x) => `${x.date}|${x.employeeId}|${x.publicationId}`
        ),
        employeeReturns: mergeMissingByKey(
          prev.employeeReturns,
          prevEmployeeReturns,
          (x) => `${x.date}|${x.employeeId}|${x.publicationId}`
        ),
        attendance: mergeMissingByKey(
          prev.attendance,
          prevAttendance,
          (x) => `${x.date}|${x.employeeId}`
        ),
        salaryAdvances: mergeMissingById(prev.salaryAdvances, prevSalaryAdvances),
        extras: mergeMissingById(prev.extras, prevExtras),
        parties: mergeMissingById(prev.parties, prevParties),
        partyNameHistory: [...new Set([...prev.partyNameHistory, ...prevPartyNameHistory])],
        skippedDeliveries: mergeMissingById(prev.skippedDeliveries, prevSkippedDeliveries),
        purchases: mergeMissingByKey(
          prev.purchases,
          prevPurchases,
          (x) => `${x.date}|${x.publicationId}`
        ),
        supplies: mergeMissingByKey(
          prev.supplies,
          prevSupplies,
          (x) => `${x.date}|${x.partyId}|${x.publicationId}`
        ),
        returns: mergeMissingByKey(
          prev.returns,
          prevReturns,
          (x) => `${x.date}|${x.partyId}|${x.publicationId}`
        ),
        payments: mergeMissingById(prev.payments, prevPayments),
        cashHeads: mergeMissingById(prev.cashHeads, prevCashHeads),
        cashEntries: mergeMissingById(prev.cashEntries, prevCashEntries),
        settings: prevSettings,
        auditLogs: appendAudit(mergeMissingById(prev.auditLogs, prevAuditLogs), {
          screen: 'backup',
          action: 'restore',
          entityType: 'undo',
          entityId: 'clear_all',
          actor: currentUser?.username,
          summary: 'Undid: All ledger data cleared',
        }),
      }));
    });
  }, [backups, currentUser?.username, db, isOwner, notify]);

  const value: AppContextValue = {
    db,
    backups,
    currentUser,
    isOwner,
    isBackupDue,
    activeScreen,
    selectedDate,
    saveStatus,
    saveError,
    isLoading,
    loadError,
    corruptRawData,
    retryLoad,
    recoverFromDatabase,
    resetCorruptStorage,
    toasts,
    setActiveScreen,
    setSelectedDate,
    notify,
    dismissToast,
    createOwnerAccount,
    login,
    logout,
    resetOwnerPasswordWithRecovery,
    createStaffUser,
    toggleUserActive,
    deleteUser,
    completeSetup,
    setPurchaseQty,
    setPurchaseSuppliedOverride,
    setPurchaseBalanceOverride,
    resetPurchaseOverrides,
    copyPurchasesFromDate,
    setEmployeeSupplyQty,
    setEmployeeReturnQty,
    clearDayEmployeeSupplies,
    setEmployeeActualSales,
    setEmployeePendingAmount,
    markEmployeePendingPaid,
    addEmployeeByName,
    upsertCommissionParty,
    deleteCommissionParty,
    setPartyBulkSupplyQty,
    addPartyPayment,
    deletePartyPayment,
    upsertReturnLog,
    deleteReturnLog,
    generateAllMonthlyBills,
    generateCustomerMonthlyBill,
    updateMonthlyBillServiceCharge,
    markMonthlyBillPaid,
    recordMonthlyBillPayment,
    setSupplyQty,
    batchSetSupplies,
    clearDaySupplies,
    setReturnQty,
    addPartyByName,
    renameParty,
    createQuickSupplyBill,
    addPayment,
    updatePayment,
    deletePayment,
    addCashEntry,
    updateCashEntry,
    deleteCashEntry,
    upsertCashHead,
    deleteCashHead,
    upsertEmployee,
    deleteEmployee,
    setAttendance,
    markAllPresent,
    addSalaryAdvance,
    updateSalaryAdvance,
    deleteSalaryAdvance,
    upsertExtra,
    deleteExtra,
    upsertPublication,
    deletePublication,
    upsertRateRule,
    deleteRateRule,
    upsertParty,
    batchImportCustomers,
    deleteParty,
    toggleCustomerDaySkip,
    toggleCustomerPaperSkip,
    updateSettings,
    createManualBackup,
    restoreFromDatabase,
    removeDuplicateData,
    clearAllData,
    cloudConfigured,
    cloudSession,
    pendingAgencySwitch,
    isPasswordRecovery,
    headerSyncState,
    outboxItems,
    pendingOutboxCount,
    conflictOutboxItems,
    lastSyncedAt,
    lastSyncError,
    syncModalOpen,
    setSyncModalOpen,
    signInWithCloud,
    completeCloudAgencySetup,
    signUpWithCloud,
    confirmAgencyAttachLocal,
    confirmAgencyReplaceLocal,
    cancelPendingAgencySwitch,
    requestCloudPasswordReset,
    verifyCloudRecoveryOtp,
    completeCloudPasswordReset,
    createCloudStaffAccount: createCloudStaffAccountHandler,
    syncNow,
    keepServerForConflict,
    retryLocalForConflict,
    dismissForbiddenItem,
    downloadEmergencyJsonBackup,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
