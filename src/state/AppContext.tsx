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
  Employee,
  ExtraItem,
  LedgerDatabase,
  Paise,
  Party,
  PaymentEntry,
  Publication,
  RateRule,
  SalaryAdvance,
  ScreenId,
  UserRole,
} from '../domain/types';
import {
  createUserRecord,
  hashSecretPBKDF2,
  normalizeRecoveryCode,
  normalizeUsername,
  verifySecretPBKDF2,
} from '../domain/auth';
import { createEmptyDatabase } from '../domain/seed';
import { clampReturnQty } from '../domain/calculations';
import { deduplicateBackups, deduplicateDatabase } from '../domain/deduplicate';
import { localLedgerRepository } from '../db/repository';
import { clearAllStorage, getTodayISO, saveBackupsToStorage } from '../db/storage';
import { downloadJsonBackup } from '../utils/export';

export const OWNER_ONLY_SCREENS: ReadonlySet<ScreenId> = new Set([
  'employees',
  'reports',
  'setup',
  'masters',
  'backup',
]);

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
  saveStatus: 'saved' | 'saving';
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
  setPurchaseQty: (date: string, publicationId: string, quantity: number, note?: string) => void;
  setPurchaseSuppliedOverride: (date: string, publicationId: string, value: number | null) => void;
  setPurchaseBalanceOverride: (date: string, publicationId: string, value: number | null) => void;
  resetPurchaseOverrides: (date: string, publicationId: string) => void;
  copyPurchasesFromDate: (fromDate: string, toDate: string) => void;
  // Supply & Return mutations
  setSupplyQty: (date: string, partyId: string, publicationId: string, quantity: number) => void;
  batchSetSupplies: (
    date: string,
    items: Array<{ partyId: string; publicationId: string; quantity: number }>,
    summary: string
  ) => void;
  clearDaySupplies: (date: string) => void;
  setReturnQty: (date: string, partyId: string, publicationId: string, quantity: number) => boolean;
  // Party helpers
  addPartyByName: (name: string) => Party | null;
  renameParty: (partyId: string, newName: string) => void;
  createQuickSupplyBill: (
    date: string,
    customerName: string,
    items: Array<{ publicationId: string; quantity: number }>
  ) => string | null;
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
  deleteParty: (partyId: string) => void;
  // Settings & Backup
  updateSettings: (patch: Partial<AgencySettings>, summary?: string) => void;
  createManualBackup: (downloadFile?: boolean) => void;
  restoreFromDatabase: (nextDb: LedgerDatabase, sourceLabel: string) => void;
  removeDuplicateData: () => number;
  clearAllData: () => void;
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
  const [db, setDb] = useState<LedgerDatabase>(() => localLedgerRepository.loadDatabase());
  const [backups, setBackups] = useState<BackupSnapshot[]>(() => localLedgerRepository.listBackups());
  const [sessionUserId, setSessionUserId] = useState<string | null>(() => readSessionUserId());
  const [activeScreen, setActiveScreenRaw] = useState<ScreenId>('dashboard');
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayISO());
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const autoBackupDoneRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);

  const currentUser = useMemo(() => {
    if (!sessionUserId) return null;
    return db.users.find((u) => u.id === sessionUserId && u.active) ?? null;
  }, [db.users, sessionUserId]);

  const isOwner = currentUser?.role === 'owner';

  const setActiveScreen = useCallback(
    (screen: ScreenId) => {
      if (currentUser?.role === 'staff' && OWNER_ONLY_SCREENS.has(screen)) {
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

  // Persist DB on every change with Saving -> Saved indicator
  useEffect(() => {
    setSaveStatus('saving');
    localLedgerRepository.saveDatabase(db);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => setSaveStatus('saved'), 220);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [db]);

  // Automatic daily local snapshot once logged in
  useEffect(() => {
    if (!currentUser || autoBackupDoneRef.current) return;
    autoBackupDoneRef.current = true;
    const today = getTodayISO();
    if (db.settings.autoBackupEnabled && db.settings.lastAutoBackupDate !== today) {
      const updated: LedgerDatabase = {
        ...db,
        settings: { ...db.settings, lastAutoBackupDate: today },
      };
      const snaps = localLedgerRepository.createBackup(
        updated,
        `Auto Daily Backup (${today})`,
        'auto_daily'
      );
      setBackups(snaps);
      setDb(updated);
    }
  }, [currentUser, db]);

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

  const mutateWithUndo = useCallback(
    (
      message: string,
      updater: (prev: LedgerDatabase) => LedgerDatabase,
      tone: ToastItem['tone'] = 'info'
    ) => {
      const snapshot = db;
      setDb((prev) => updater(prev));
      notify(message, tone, () => {
        setDb({
          ...snapshot,
          updatedAt: new Date().toISOString(),
          auditLogs: appendAudit(snapshot.auditLogs, {
            screen: activeScreen,
            action: 'restore',
            entityType: 'undo',
            entityId: 'action',
            actor: currentUser?.username,
            summary: `Undid: ${message}`,
          }),
        });
      });
    },
    [activeScreen, currentUser?.username, db, notify]
  );

  // ---------------- AUTH ----------------
  const createOwnerAccount: AppContextValue['createOwnerAccount'] = useCallback(
    async ({ agencyName, ownerName, phone, address, username, password }) => {
      try {
        const { user, recoveryCode } = await createUserRecord({
          username,
          displayName: ownerName,
          password,
          role: 'owner',
          phone,
          withRecoveryCode: true,
        });
        const now = new Date().toISOString();
        setDb((prev) => {
          const hasExistingData =
            prev.publications.length > 0 || prev.parties.length > 0 || prev.supplies.length > 0;
          return {
            ...prev,
            updatedAt: now,
            setupCompleted: prev.setupCompleted || hasExistingData,
            users: [user],
            settings: {
              ...prev.settings,
              agencyNameEn: agencyName,
              agencyNameTa: agencyName,
              ownerName,
              phone,
              address,
            },
            auditLogs: appendAudit(prev.auditLogs, {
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
    []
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
      mutateWithUndo(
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
        'warning'
      );
    },
    [currentUser?.username, db.users, isOwner, mutateWithUndo]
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
      summaryBuilder: (prevQty: number) => string
    ) => {
      const now = new Date().toISOString();
      setDb((prev) => {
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
              : Math.trunc(patch.balanceOverride)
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

        return {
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
      });
    },
    [currentUser?.username]
  );

  const setPurchaseQty = useCallback(
    (date: string, publicationId: string, quantity: number, note?: string) => {
      const pubName = db.publications.find((p) => p.id === publicationId)?.nameEn ?? publicationId;
      upsertPurchaseRow(
        date,
        publicationId,
        { quantity, note },
        (prevQty) => `Purchase received ${pubName} on ${date}: ${prevQty} -> ${Math.max(0, Math.trunc(quantity || 0))}`
      );
    },
    [db.publications, upsertPurchaseRow]
  );

  const setPurchaseSuppliedOverride = useCallback(
    (date: string, publicationId: string, value: number | null) => {
      const pubName = db.publications.find((p) => p.id === publicationId)?.nameEn ?? publicationId;
      upsertPurchaseRow(
        date,
        publicationId,
        { suppliedOverride: value },
        () => (value === null ? `Reset supplied override for ${pubName} on ${date}` : `Overrode supplied for ${pubName} on ${date}: ${value}`)
      );
    },
    [db.publications, upsertPurchaseRow]
  );

  const setPurchaseBalanceOverride = useCallback(
    (date: string, publicationId: string, value: number | null) => {
      const pubName = db.publications.find((p) => p.id === publicationId)?.nameEn ?? publicationId;
      upsertPurchaseRow(
        date,
        publicationId,
        { balanceOverride: value },
        () => (value === null ? `Reset balance override for ${pubName} on ${date}` : `Overrode balance for ${pubName} on ${date}: ${value}`)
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
        () => `Reset overrides for ${pubName} on ${date}`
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
        return {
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

  const clearDaySupplies = useCallback(
    (date: string) => {
      const removedCount = db.supplies.filter((s) => s.date === date).length;
      mutateWithUndo(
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
        'warning'
      );
    },
    [currentUser?.username, db.supplies, mutateWithUndo]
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
      mutateWithUndo(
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
        'warning'
      );
    },
    [currentUser?.username, db.payments, mutateWithUndo]
  );

  // ---------------- CASH BOOK ----------------
  const addCashEntry = useCallback(
    (entry: Omit<CashBookEntry, 'id' | 'createdAt'>): boolean => {
      const safePaise = Math.max(0, Math.trunc(entry.amountPaise));
      if (safePaise <= 0) return false;
      const normDesc = entry.description.trim().toLowerCase().replace(/\s+/g, ' ');
      const isDuplicate = db.cashEntries.some(
        (c) =>
          c.date === entry.date &&
          c.type === entry.type &&
          c.headId === entry.headId &&
          c.amountPaise === safePaise &&
          c.description.trim().toLowerCase().replace(/\s+/g, ' ') === normDesc
      );
      if (isDuplicate) {
        notify('Duplicate cash entry skipped — identical record already exists.', 'warning');
        return false;
      }
      const now = new Date().toISOString();
      setDb((prev) => {
        const next: CashBookEntry = { ...entry, amountPaise: safePaise, id: makeId('cb'), createdAt: now };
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
            summary: `Cash ${entry.type} Rs.${(safePaise / 100).toFixed(2)} on ${entry.date}: ${entry.description}`,
          }),
        };
      });
      return true;
    },
    [currentUser?.username, db.cashEntries, notify]
  );

  const updateCashEntry = useCallback(
    (entry: CashBookEntry): boolean => {
      setDb((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        cashEntries: prev.cashEntries.map((c) => (c.id === entry.id ? entry : c)),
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
    [currentUser?.username]
  );

  const deleteCashEntry = useCallback(
    (entryId: string) => {
      const target = db.cashEntries.find((c) => c.id === entryId);
      if (!target) return;
      mutateWithUndo(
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
        'warning'
      );
    },
    [currentUser?.username, db.cashEntries, mutateWithUndo]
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
      mutateWithUndo(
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
        'warning'
      );
    },
    [currentUser?.username, db.cashHeads, mutateWithUndo]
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
      mutateWithUndo(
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
        'warning'
      );
    },
    [currentUser?.username, db.employees, isOwner, mutateWithUndo]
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
      mutateWithUndo(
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
        'warning'
      );
    },
    [currentUser?.username, db.salaryAdvances, isOwner, mutateWithUndo]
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
      mutateWithUndo(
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
        'warning'
      );
    },
    [currentUser?.username, db.extras, isOwner, mutateWithUndo]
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
            screen: 'masters',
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
      mutateWithUndo(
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
            screen: 'masters',
            action: 'delete',
            entityType: 'publication',
            entityId: pubId,
            actor: currentUser?.username,
            summary: `Deleted newspaper: ${target.nameEn}`,
          }),
        }),
        'warning'
      );
    },
    [currentUser?.username, db.publications, isOwner, mutateWithUndo]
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
            screen: 'masters',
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
      mutateWithUndo(
        'Deleted rate rule',
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          rateRules: prev.rateRules.filter((r) => r.id !== ruleId),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'masters',
            action: 'delete',
            entityType: 'rate_rule',
            entityId: ruleId,
            actor: currentUser?.username,
            summary: `Deleted rate rule ${target.publicationId} (${target.effectiveFrom}).`,
          }),
        }),
        'warning'
      );
    },
    [currentUser?.username, db.rateRules, isOwner, mutateWithUndo]
  );

  const upsertParty = useCallback(
    (party: Party) => {
      setDb((prev) => {
        const normKey = `${party.nameTa.trim().toLowerCase()}|${party.nameEn.trim().toLowerCase()}|${party.isHome ? '1' : '0'}`;
        const match = prev.parties.find(
          (p) =>
            p.id === party.id ||
            `${p.nameTa.trim().toLowerCase()}|${p.nameEn.trim().toLowerCase()}|${p.isHome ? '1' : '0'}` === normKey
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
            screen: 'masters',
            action: match ? 'update' : 'create',
            entityType: 'party',
            entityId: nextParty.id,
            actor: currentUser?.username,
            summary: `${match ? 'Updated' : 'Added'} party: ${party.nameEn}`,
          }),
        };
      });
    },
    [currentUser?.username]
  );

  const deleteParty = useCallback(
    (partyId: string) => {
      const target = db.parties.find((p) => p.id === partyId);
      if (!target) return;
      mutateWithUndo(
        `Deleted party "${target.nameEn}"`,
        (prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          parties: prev.parties.filter((p) => p.id !== partyId),
          supplies: prev.supplies.filter((x) => x.partyId !== partyId),
          returns: prev.returns.filter((x) => x.partyId !== partyId),
          payments: prev.payments.filter((x) => x.partyId !== partyId),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'masters',
            action: 'delete',
            entityType: 'party',
            entityId: partyId,
            actor: currentUser?.username,
            summary: `Deleted party: ${target.nameEn}`,
          }),
        }),
        'warning'
      );
    },
    [currentUser?.username, db.parties, mutateWithUndo]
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
    (downloadFile = true) => {
      if (!isOwner) return;
      const nowISO = new Date().toISOString();
      const updated: LedgerDatabase = {
        ...db,
        settings: { ...db.settings, lastManualBackupDate: nowISO },
      };
      const snaps = localLedgerRepository.createBackup(
        updated,
        `Manual Backup (${new Date().toLocaleDateString('en-IN')})`,
        'manual'
      );
      setBackups(snaps);
      setDb({
        ...updated,
        auditLogs: appendAudit(updated.auditLogs, {
          screen: 'backup',
          action: 'backup',
          entityType: 'backup',
          entityId: snaps[0]?.id ?? 'manual',
          actor: currentUser?.username,
          summary: downloadFile ? 'Created manual backup & downloaded JSON.' : 'Created local snapshot backup.',
        }),
      });
      if (downloadFile) downloadJsonBackup(updated, 'manual');
      notify('Backup saved successfully', 'success');
    },
    [currentUser?.username, db, isOwner, notify]
  );

  const restoreFromDatabase = useCallback(
    (nextDb: LedgerDatabase, sourceLabel: string) => {
      if (!isOwner) return;
      const preSnaps = localLedgerRepository.createBackup(db, 'Pre-restore safety copy', 'pre_restore');
      setBackups(preSnaps);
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
      setDb(restored);
      notify('Database restored successfully', 'success');
    },
    [currentUser?.username, db, isOwner, notify]
  );

  const removeDuplicateData = useCallback((): number => {
    if (!isOwner) return 0;
    const dbRes = deduplicateDatabase(db);
    const bakRes = deduplicateBackups(backups);
    const total = dbRes.totalRemoved + bakRes.removed;

    if (bakRes.removed > 0) {
      setBackups(bakRes.snapshots);
      saveBackupsToStorage(bakRes.snapshots);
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

  const clearAllData = useCallback(() => {
    if (!isOwner) return;
    const snapshot = db;
    clearAllStorage();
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
    setDb(resetDb);
    setBackups([]);
    setSelectedDate(getTodayISO());
    notify('All ledger data cleared', 'info', () => setDb(snapshot));
  }, [db, isOwner, notify]);

  const value: AppContextValue = {
    db,
    backups,
    currentUser,
    isOwner,
    isBackupDue,
    activeScreen,
    selectedDate,
    saveStatus,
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
    deleteParty,
    updateSettings,
    createManualBackup,
    restoreFromDatabase,
    removeDuplicateData,
    clearAllData,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
