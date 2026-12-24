import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type {
  AgencySettings,
  AuditLogEntry,
  BackupSnapshot,
  CashBookEntry,
  CashBookHead,
  LedgerDatabase,
  Paise,
  Party,
  PaymentEntry,
  Publication,
  RateRule,
  ScreenId,
} from '../domain/types';
import { createEmptyDatabase } from '../domain/seed';
import { clampReturnQty } from '../domain/calculations';
import { deduplicateBackups, deduplicateDatabase } from '../domain/deduplicate';
import { localLedgerRepository } from '../db/repository';
import { clearAllStorage, getTodayISO, saveBackupsToStorage } from '../db/storage';
import { downloadJsonBackup } from '../utils/export';

export interface ToastItem {
  id: string;
  tone: 'success' | 'warning' | 'danger' | 'info';
  text: string;
  onUndo?: () => void;
}

interface AppContextValue {
  db: LedgerDatabase;
  backups: BackupSnapshot[];
  activeScreen: ScreenId;
  selectedDate: string;
  saveStatus: 'saved' | 'saving';
  toasts: ToastItem[];
  setActiveScreen: (screen: ScreenId) => void;
  setSelectedDate: (date: string) => void;
  notify: (text: string, tone?: ToastItem['tone'], onUndo?: () => void) => void;
  dismissToast: (id: string) => void;
  // Purchase mutations
  setPurchaseQty: (date: string, publicationId: string, quantity: number, note?: string) => void;
  setPurchaseSuppliedOverride: (date: string, publicationId: string, value: number | null) => void;
  setPurchaseBalanceOverride: (date: string, publicationId: string, value: number | null) => void;
  resetPurchaseOverrides: (date: string, publicationId: string) => void;
  copyPurchasesFromDate: (fromDate: string, toDate: string) => void;
  // Supply & Return mutations (returns strictly <= supplied)
  setSupplyQty: (date: string, partyId: string, publicationId: string, quantity: number) => void;
  batchSetSupplies: (
    date: string,
    items: Array<{ partyId: string; publicationId: string; quantity: number }>,
    summary: string
  ) => void;
  clearDaySupplies: (date: string) => void;
  setReturnQty: (date: string, partyId: string, publicationId: string, quantity: number) => boolean;
  // Party helpers (autocomplete + rename + quick bill)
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
  // Master mutations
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

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [db, setDb] = useState<LedgerDatabase>(() => localLedgerRepository.loadDatabase());
  const [backups, setBackups] = useState<BackupSnapshot[]>(() => localLedgerRepository.listBackups());
  const [activeScreen, setActiveScreen] = useState<ScreenId>('dashboard');
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayISO());
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const autoBackupDoneRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);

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

  // Persist DB on every change with crisp Saving -> Saved indicator
  useEffect(() => {
    setSaveStatus('saving');
    localLedgerRepository.saveDatabase(db);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      setSaveStatus('saved');
    }, 220);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [db]);

  // Automatic daily backup on launch
  useEffect(() => {
    if (autoBackupDoneRef.current) return;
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
  }, [db]);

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
            summary: `Undid: ${message}`,
          }),
        });
      });
    },
    [activeScreen, db, notify]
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
            summary: summaryBuilder(existing?.quantity ?? 0),
          }),
        };
      });
    },
    []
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
      upsertPurchaseRow(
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
        () => `Reset overrides for ${pubName} on ${date}`
      );
    },
    [db.publications, upsertPurchaseRow]
  );

  const copyPurchasesFromDate = useCallback((fromDate: string, toDate: string) => {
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
          summary: `Copied ${copied.length} purchase entries from ${fromDate} to ${toDate}.`,
        }),
      };
    });
  }, []);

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
                {
                  id: existing?.id ?? makeId('sup'),
                  date,
                  partyId,
                  publicationId,
                  quantity: safeQty,
                  updatedAt: now,
                },
              ];

        // Keep returns <= supplied automatically when supplied is reduced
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
            summary: `Supply ${party?.nameEn ?? partyId} / ${pub?.nameEn ?? publicationId} on ${date}: ${existing?.quantity ?? 0} -> ${safeQty}`,
            before: String(existing?.quantity ?? 0),
            after: String(safeQty),
          }),
        };
      });
    },
    []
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
          if (item.quantity > 0) {
            dedupedItems.set(`${item.partyId}|${item.publicationId}`, item);
          }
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
            summary,
          }),
        };
      });
    },
    []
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
            summary: `Cleared ${removedCount} supply entries (and returns) on ${date}.`,
          }),
        }),
        'warning'
      );
    },
    [db.supplies, mutateWithUndo]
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
                {
                  id: existing?.id ?? makeId('ret'),
                  date,
                  partyId,
                  publicationId,
                  quantity: clampedQty,
                  updatedAt: now,
                },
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
            summary: `Return ${party?.nameEn ?? partyId} / ${pub?.nameEn ?? publicationId} on ${date}: ${existing?.quantity ?? 0} -> ${clampedQty}`,
            before: String(existing?.quantity ?? 0),
            after: String(clampedQty),
          }),
        };
      });
      return !wasClamped;
    },
    [db.supplies, notify]
  );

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
            parties: prev.parties.map((p) =>
              p.id === existing.id ? { ...p, active: true } : p
            ),
            partyNameHistory: addNameToHistory(prev.partyNameHistory, name),
          }));
        }
        return { ...existing, active: true };
      }

      const now = new Date().toISOString();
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
        updatedAt: now,
        parties: [...prev.parties, created],
        partyNameHistory: addNameToHistory(prev.partyNameHistory, name),
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'supply',
          action: 'create',
          entityType: 'party',
          entityId: created.id,
          summary: `Added party: ${name}`,
        }),
      }));
      return created;
    },
    [db.parties, selectedDate]
  );

  const renameParty = useCallback((partyId: string, rawName: string) => {
    const newName = rawName.trim();
    if (!newName) return;
    const now = new Date().toISOString();
    setDb((prev) => {
      const target = prev.parties.find((p) => p.id === partyId);
      if (!target) return prev;
      return {
        ...prev,
        updatedAt: now,
        parties: prev.parties.map((p) =>
          p.id === partyId ? { ...p, nameEn: newName, nameTa: newName } : p
        ),
        partyNameHistory: addNameToHistory(prev.partyNameHistory, newName),
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'supply',
          action: 'update',
          entityType: 'party',
          entityId: partyId,
          summary: `Renamed party: ${target.nameEn} -> ${newName}`,
          before: target.nameEn,
          after: newName,
        }),
      };
    });
  }, []);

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
            parties = prev.parties.map((p) =>
              p.id === existing.id ? { ...p, active: true } : p
            );
          }
        } else {
          partyId = makeId('party');
          const created: Party = {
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
          };
          parties = [...prev.parties, created];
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
              {
                id: makeId('sup'),
                date,
                partyId,
                publicationId: item.publicationId,
                quantity: safeQty,
                updatedAt: now,
              },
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
            summary: `Created Supply Bill for ${name} on ${date} (${validItems.length} item(s)).`,
          }),
        };
      });

      // Return deterministic matching ID for selection after React commits state
      const match = db.parties.find(
        (p) => p.nameEn.trim().toLowerCase() === lower || p.nameTa.trim().toLowerCase() === lower
      );
      return match?.id ?? partyId;
    },
    [db.parties]
  );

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
        const entry: PaymentEntry = {
          ...payment,
          amountPaise: safePaise,
          id: makeId('pay'),
          createdAt: now,
        };
        return {
          ...prev,
          updatedAt: now,
          payments: [entry, ...prev.payments],
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'bills',
            action: 'create',
            entityType: 'payment',
            entityId: entry.id,
            summary: `Payment Rs.${(safePaise / 100).toFixed(2)} from ${party?.nameEn ?? payment.partyId} (${payment.mode}) on ${payment.date}.`,
          }),
        };
      });
      return true;
    },
    [db.payments, notify]
  );

  const updatePayment = useCallback((payment: PaymentEntry): boolean => {
    const safePaise: Paise = Math.max(0, Math.trunc(payment.amountPaise));
    if (safePaise <= 0) return false;
    const now = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      updatedAt: now,
      payments: prev.payments.map((p) =>
        p.id === payment.id ? { ...payment, amountPaise: safePaise } : p
      ),
      cashEntries: prev.cashEntries.map((c) =>
        c.linkedPaymentId === payment.id
          ? { ...c, date: payment.date, amountPaise: safePaise }
          : c
      ),
      auditLogs: appendAudit(prev.auditLogs, {
        screen: 'bills',
        action: 'update',
        entityType: 'payment',
        entityId: payment.id,
        summary: `Updated payment Rs.${(safePaise / 100).toFixed(2)} (${payment.mode}) on ${payment.date}.`,
      }),
    }));
    return true;
  }, []);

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
            summary: `Deleted payment Rs.${(target.amountPaise / 100).toFixed(2)} on ${target.date}.`,
          }),
        }),
        'warning'
      );
    },
    [db.payments, mutateWithUndo]
  );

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
        const next: CashBookEntry = {
          ...entry,
          amountPaise: safePaise,
          id: makeId('cb'),
          createdAt: now,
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
            summary: `Cash ${entry.type} Rs.${(safePaise / 100).toFixed(2)} on ${entry.date}: ${entry.description}`,
          }),
        };
      });
      return true;
    },
    [db.cashEntries, notify]
  );

  const updateCashEntry = useCallback((entry: CashBookEntry): boolean => {
    const now = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      updatedAt: now,
      cashEntries: prev.cashEntries.map((c) => (c.id === entry.id ? entry : c)),
      auditLogs: appendAudit(prev.auditLogs, {
        screen: 'cashbook',
        action: 'update',
        entityType: 'cash_entry',
        entityId: entry.id,
        summary: `Updated cash entry (${entry.type}) Rs.${(entry.amountPaise / 100).toFixed(2)} on ${entry.date}.`,
      }),
    }));
    return true;
  }, []);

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
            summary: `Deleted cash entry (${target.type}) Rs.${(target.amountPaise / 100).toFixed(2)} on ${target.date}.`,
          }),
        }),
        'warning'
      );
    },
    [db.cashEntries, mutateWithUndo]
  );

  const upsertCashHead = useCallback((head: CashBookHead) => {
    const now = new Date().toISOString();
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
        updatedAt: now,
        cashHeads: match
          ? prev.cashHeads.map((h) => (h.id === match.id ? nextHead : h))
          : [...prev.cashHeads, nextHead],
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'cashbook',
          action: match ? 'update' : 'create',
          entityType: 'cash_head',
          entityId: nextHead.id,
          summary: `${match ? 'Updated' : 'Added'} cash head: ${head.nameEn}`,
        }),
      };
    });
  }, []);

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
            summary: `Deleted cash head: ${target.nameEn}`,
          }),
        }),
        'warning'
      );
    },
    [db.cashHeads, mutateWithUndo]
  );

  const upsertPublication = useCallback((pub: Publication) => {
    const now = new Date().toISOString();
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
        updatedAt: now,
        publications: match
          ? prev.publications.map((p) => (p.id === match.id ? nextPub : p))
          : [...prev.publications, nextPub],
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'masters',
          action: match ? 'update' : 'create',
          entityType: 'publication',
          entityId: nextPub.id,
          summary: `${match ? 'Updated' : 'Added'} newspaper: ${pub.nameEn}`,
        }),
      };
    });
  }, []);

  const deletePublication = useCallback(
    (pubId: string) => {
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
            summary: `Deleted newspaper: ${target.nameEn}`,
          }),
        }),
        'warning'
      );
    },
    [db.publications, mutateWithUndo]
  );

  const upsertRateRule = useCallback((rule: RateRule) => {
    const now = new Date().toISOString();
    setDb((prev) => {
      const match = prev.rateRules.find(
        (r) =>
          r.id === rule.id ||
          (r.publicationId === rule.publicationId &&
            r.effectiveFrom === rule.effectiveFrom &&
            r.weekday === rule.weekday)
      );
      const nextRule = match ? { ...rule, id: match.id, isConfirmed: true } : { ...rule, isConfirmed: true };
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
        updatedAt: now,
        publications: updatedPubs,
        rateRules: [...retained, nextRule],
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'masters',
          action: match ? 'update' : 'create',
          entityType: 'rate_rule',
          entityId: nextRule.id,
          summary: `Rate for ${pub?.nameEn ?? rule.publicationId} from ${rule.effectiveFrom}${rule.weekday !== null ? ` (weekday ${rule.weekday})` : ''}: Rs.${(rule.ratePaise / 100).toFixed(2)}`,
        }),
      };
    });
  }, []);

  const deleteRateRule = useCallback(
    (ruleId: string) => {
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
            summary: `Deleted rate rule ${target.publicationId} (${target.effectiveFrom}).`,
          }),
        }),
        'warning'
      );
    },
    [db.rateRules, mutateWithUndo]
  );

  const upsertParty = useCallback((party: Party) => {
    const now = new Date().toISOString();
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
        updatedAt: now,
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
          summary: `${match ? 'Updated' : 'Added'} party: ${party.nameEn}`,
        }),
      };
    });
  }, []);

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
            summary: `Deleted party: ${target.nameEn}`,
          }),
        }),
        'warning'
      );
    },
    [db.parties, mutateWithUndo]
  );

  const updateSettings = useCallback((patch: Partial<AgencySettings>, summary = 'Updated agency settings') => {
    const now = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      updatedAt: now,
      settings: { ...prev.settings, ...patch },
      auditLogs: appendAudit(prev.auditLogs, {
        screen: 'backup',
        action: 'settings',
        entityType: 'settings',
        entityId: 'agency',
        summary,
      }),
    }));
  }, []);

  const createManualBackup = useCallback(
    (downloadFile = true) => {
      const snaps = localLedgerRepository.createBackup(
        db,
        `Manual Backup (${new Date().toLocaleDateString('en-IN')})`,
        'manual'
      );
      setBackups(snaps);
      setDb((prev) => ({
        ...prev,
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'backup',
          action: 'backup',
          entityType: 'backup',
          entityId: snaps[0]?.id ?? 'manual',
          summary: downloadFile ? 'Created manual backup & downloaded JSON.' : 'Created local snapshot backup.',
        }),
      }));
      if (downloadFile) downloadJsonBackup(db, 'manual');
      notify('Backup saved successfully', 'success');
    },
    [db, notify]
  );

  const restoreFromDatabase = useCallback(
    (nextDb: LedgerDatabase, sourceLabel: string) => {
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
          summary: `Restored database from ${sourceLabel}.`,
        }),
      };
      setDb(restored);
      notify('Database restored successfully', 'success');
    },
    [db, notify]
  );

  const removeDuplicateData = useCallback((): number => {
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
          summary: `Removed ${dbRes.totalRemoved} duplicate record(s) and ${bakRes.removed} duplicate backup(s).`,
        }),
      });
    }

    notify(
      total > 0
        ? `Removed ${total} duplicate record(s)`
        : 'No duplicates found — database is clean',
      total > 0 ? 'success' : 'info'
    );
    return total;
  }, [backups, db, notify]);

  const clearAllData = useCallback(() => {
    const snapshot = db;
    clearAllStorage();
    const empty = createEmptyDatabase();
    setDb(empty);
    setBackups([]);
    setSelectedDate(getTodayISO());
    notify('All ledger data cleared', 'info', () => {
      setDb(snapshot);
    });
  }, [db, notify]);

  // Global Alt+1..9 screen shortcuts
  useEffect(() => {
    const screenMap: Record<string, ScreenId> = {
      '1': 'dashboard',
      '2': 'purchase',
      '3': 'supply',
      '4': 'stock',
      '5': 'bills',
      '6': 'cashbook',
      '7': 'reports',
      '8': 'masters',
      '9': 'backup',
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key in screenMap) {
        e.preventDefault();
        setActiveScreen(screenMap[e.key]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const value: AppContextValue = {
    db,
    backups,
    activeScreen,
    selectedDate,
    saveStatus,
    toasts,
    setActiveScreen,
    setSelectedDate,
    notify,
    dismissToast,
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
