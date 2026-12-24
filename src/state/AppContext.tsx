import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AgencySettings,
  AuditLogEntry,
  BackupSnapshot,
  CashBookEntry,
  CashBookHead,
  Language,
  LedgerDatabase,
  Paise,
  Party,
  PaymentEntry,
  Publication,
  RateRule,
  ScreenId,
  TextScale,
} from '../domain/types';
import { LEDGER_SEED_DATE, createSeedDatabase, hashPinSync } from '../domain/seed';
import { localLedgerRepository } from '../db/repository';
import { getTodayISO } from '../db/storage';
import { downloadJsonBackup } from '../utils/export';

export interface ToastItem {
  id: string;
  tone: 'success' | 'warning' | 'danger' | 'info';
  text: string;
}

interface AppContextValue {
  db: LedgerDatabase;
  backups: BackupSnapshot[];
  language: Language;
  textScale: TextScale;
  activeScreen: ScreenId;
  selectedDate: string;
  isAppLocked: boolean;
  isDateLocked: boolean;
  unlockedDates: string[];
  toasts: ToastItem[];
  setLanguage: (lang: Language) => void;
  setTextScale: (scale: TextScale) => void;
  setActiveScreen: (screen: ScreenId) => void;
  setSelectedDate: (date: string) => void;
  unlockAppWithPin: (pin: string) => boolean;
  lockApp: () => void;
  unlockDateWithPin: (date: string, pin: string) => boolean;
  relockDate: (date: string) => void;
  verifyPin: (pin: string) => boolean;
  requestUnlockModal: (mode: 'date' | 'app') => void;
  pinModalMode: 'date' | 'app' | null;
  closePinModal: () => void;
  notify: (text: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
  // Data mutations (all audit-logged!)
  setPurchaseQty: (date: string, publicationId: string, quantity: number, note?: string) => boolean;
  copyPurchasesFromDate: (fromDate: string, toDate: string) => boolean;
  setSupplyQty: (date: string, partyId: string, publicationId: string, quantity: number) => boolean;
  batchSetSupplies: (
    date: string,
    items: Array<{ partyId: string; publicationId: string; quantity: number }>,
    summary: string
  ) => boolean;
  clearDaySupplies: (date: string) => boolean;
  setReturnQty: (date: string, partyId: string, publicationId: string, quantity: number) => boolean;
  addPayment: (payment: Omit<PaymentEntry, 'id' | 'createdAt'>) => boolean;
  deletePayment: (paymentId: string) => boolean;
  addCashEntry: (entry: Omit<CashBookEntry, 'id' | 'createdAt'>) => boolean;
  updateCashEntry: (entry: CashBookEntry) => boolean;
  deleteCashEntry: (entryId: string) => boolean;
  upsertCashHead: (head: CashBookHead) => void;
  upsertPublication: (pub: Publication) => void;
  upsertRateRule: (rule: RateRule) => void;
  deleteRateRule: (ruleId: string) => void;
  upsertParty: (party: Party) => void;
  updateSettings: (patch: Partial<AgencySettings>, summary?: string) => void;
  changePin: (currentPin: string, newPin: string) => { ok: boolean; error?: string };
  createManualBackup: (downloadFile?: boolean) => void;
  restoreFromDatabase: (nextDb: LedgerDatabase, sourceLabel: string) => void;
  resetToSeedData: () => void;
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

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [db, setDb] = useState<LedgerDatabase>(() => localLedgerRepository.loadDatabase());
  const [backups, setBackups] = useState<BackupSnapshot[]>(() => localLedgerRepository.listBackups());
  const [language, setLanguageState] = useState<Language>(db.settings.defaultLanguage);
  const [textScale, setTextScaleState] = useState<TextScale>(db.settings.textScale);
  const [activeScreen, setActiveScreen] = useState<ScreenId>('dashboard');
  // Start on 01-12-2026 ledger seed date so users immediately see the verified real data
  const [selectedDate, setSelectedDate] = useState<string>(LEDGER_SEED_DATE);
  // Start unlocked on first visit so the website is immediately inspectable; Lock button locks anytime.
  const [isAppLocked, setIsAppLocked] = useState<boolean>(false);
  const [unlockedDates, setUnlockedDates] = useState<string[]>([]);
  const [pinModalMode, setPinModalMode] = useState<'date' | 'app' | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const autoBackupDoneRef = useRef(false);

  const notify = useCallback((text: string, tone: ToastItem['tone'] = 'success') => {
    const id = makeId('tst');
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Apply text scale & language to <html>
  useEffect(() => {
    document.documentElement.dataset.scale = textScale;
    document.documentElement.lang = language;
  }, [textScale, language]);

  // Persist DB whenever it changes
  useEffect(() => {
    localLedgerRepository.saveDatabase(db);
  }, [db]);

  // Automatic daily backup on launch + before unload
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

  const referenceCutoffDate =
    db.settings.referenceDateMode === 'ledger' ? LEDGER_SEED_DATE : getTodayISO();

  const isDateLocked = useMemo(() => {
    if (!db.settings.lockPastDays) return false;
    if (selectedDate >= referenceCutoffDate) return false;
    return !unlockedDates.includes(selectedDate);
  }, [db.settings.lockPastDays, selectedDate, referenceCutoffDate, unlockedDates]);

  const isSpecificDateLocked = useCallback(
    (date: string) => {
      if (!db.settings.lockPastDays) return false;
      if (date >= referenceCutoffDate) return false;
      return !unlockedDates.includes(date);
    },
    [db.settings.lockPastDays, referenceCutoffDate, unlockedDates]
  );

  const ensureDateEditable = useCallback(
    (date: string): boolean => {
      if (!isSpecificDateLocked(date)) return true;
      setPinModalMode('date');
      notify(
        language === 'ta'
          ? 'பழைய நாள் பூட்டப்பட்டுள்ளது. திருத்த PIN உள்ளிடவும்.'
          : 'Past day is locked. Enter PIN to edit.',
        'warning'
      );
      return false;
    },
    [isSpecificDateLocked, language, notify]
  );

  const verifyPin = useCallback(
    (pin: string) => {
      if (!db.settings.pinEnabled) return true;
      return hashPinSync(pin) === db.settings.pinHash;
    },
    [db.settings.pinEnabled, db.settings.pinHash]
  );

  const unlockAppWithPin = useCallback(
    (pin: string) => {
      if (!verifyPin(pin)) return false;
      setIsAppLocked(false);
      setPinModalMode(null);
      return true;
    },
    [verifyPin]
  );

  const lockApp = useCallback(() => {
    if (!db.settings.pinEnabled) {
      notify(
        language === 'ta'
          ? 'PIN பாதுகாப்பு அமைப்புகளில் நிறுத்தப்பட்டுள்ளது.'
          : 'PIN lock is disabled in Settings.',
        'info'
      );
      return;
    }
    setIsAppLocked(true);
  }, [db.settings.pinEnabled, language, notify]);

  const unlockDateWithPin = useCallback(
    (date: string, pin: string) => {
      if (!verifyPin(pin)) return false;
      setUnlockedDates((prev) => (prev.includes(date) ? prev : [...prev, date]));
      setDb((prev) => ({
        ...prev,
        auditLogs: appendAudit(prev.auditLogs, {
          screen: activeScreen,
          action: 'unlock',
          entityType: 'day_lock',
          entityId: date,
          summary: `Unlocked past day ${date} using PIN.`,
        }),
      }));
      setPinModalMode(null);
      notify(
        language === 'ta' ? `${date} திருத்தத்திற்கு திறக்கப்பட்டது` : `Unlocked ${date} for editing`,
        'success'
      );
      return true;
    },
    [activeScreen, language, notify, verifyPin]
  );

  const relockDate = useCallback((date: string) => {
    setUnlockedDates((prev) => prev.filter((d) => d !== date));
  }, []);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    setDb((prev) => ({
      ...prev,
      settings: { ...prev.settings, defaultLanguage: lang },
    }));
  }, []);

  const setTextScale = useCallback((scale: TextScale) => {
    setTextScaleState(scale);
    setDb((prev) => ({
      ...prev,
      settings: { ...prev.settings, textScale: scale },
    }));
  }, []);

  const setPurchaseQty = useCallback(
    (date: string, publicationId: string, quantity: number, note?: string): boolean => {
      if (!ensureDateEditable(date)) return false;
      const safeQty = Math.max(0, Math.trunc(Number.isFinite(quantity) ? quantity : 0));
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.purchases.find(
          (p) => p.date === date && p.publicationId === publicationId
        );
        const pub = prev.publications.find((p) => p.id === publicationId);
        let purchases = prev.purchases;
        if (safeQty === 0) {
          purchases = prev.purchases.filter(
            (p) => !(p.date === date && p.publicationId === publicationId)
          );
        } else if (existing) {
          purchases = prev.purchases.map((p) =>
            p.id === existing.id ? { ...p, quantity: safeQty, note: note ?? p.note, updatedAt: now } : p
          );
        } else {
          purchases = [
            ...prev.purchases,
            { id: makeId('pur'), date, publicationId, quantity: safeQty, note, updatedAt: now },
          ];
        }
        return {
          ...prev,
          updatedAt: now,
          purchases,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'purchase',
            action: existing ? (safeQty === 0 ? 'delete' : 'update') : 'create',
            entityType: 'purchase',
            entityId: `${date}:${publicationId}`,
            summary: `Purchase ${pub?.nameEn ?? publicationId} on ${date}: ${existing?.quantity ?? 0} → ${safeQty}`,
            before: String(existing?.quantity ?? 0),
            after: String(safeQty),
          }),
        };
      });
      return true;
    },
    [ensureDateEditable]
  );

  const copyPurchasesFromDate = useCallback(
    (fromDate: string, toDate: string): boolean => {
      if (!ensureDateEditable(toDate)) return false;
      const now = new Date().toISOString();
      setDb((prev) => {
        const source = prev.purchases.filter((p) => p.date === fromDate);
        if (source.length === 0) return prev;
        const retained = prev.purchases.filter((p) => p.date !== toDate);
        const copied = source.map((s) => ({
          id: makeId('pur'),
          date: toDate,
          publicationId: s.publicationId,
          quantity: s.quantity,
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
      return true;
    },
    [ensureDateEditable]
  );

  const setSupplyQty = useCallback(
    (date: string, partyId: string, publicationId: string, quantity: number): boolean => {
      if (!ensureDateEditable(date)) return false;
      const safeQty = Math.max(0, Math.trunc(Number.isFinite(quantity) ? quantity : 0));
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.supplies.find(
          (s) => s.date === date && s.partyId === partyId && s.publicationId === publicationId
        );
        if ((existing?.quantity ?? 0) === safeQty) return prev;
        const party = prev.parties.find((p) => p.id === partyId);
        const pub = prev.publications.find((p) => p.id === publicationId);
        let supplies = prev.supplies;
        if (safeQty === 0) {
          supplies = prev.supplies.filter(
            (s) => !(s.date === date && s.partyId === partyId && s.publicationId === publicationId)
          );
        } else if (existing) {
          supplies = prev.supplies.map((s) =>
            s.id === existing.id ? { ...s, quantity: safeQty, updatedAt: now } : s
          );
        } else {
          supplies = [
            ...prev.supplies,
            { id: makeId('sup'), date, partyId, publicationId, quantity: safeQty, updatedAt: now },
          ];
        }
        return {
          ...prev,
          updatedAt: now,
          supplies,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'supply',
            action: existing ? (safeQty === 0 ? 'delete' : 'update') : 'create',
            entityType: 'supply',
            entityId: `${date}:${partyId}:${publicationId}`,
            summary: `Supply ${party?.nameEn ?? partyId} / ${pub?.nameEn ?? publicationId} on ${date}: ${existing?.quantity ?? 0} → ${safeQty}`,
            before: String(existing?.quantity ?? 0),
            after: String(safeQty),
          }),
        };
      });
      return true;
    },
    [ensureDateEditable]
  );

  const batchSetSupplies = useCallback(
    (
      date: string,
      items: Array<{ partyId: string; publicationId: string; quantity: number }>,
      summary: string
    ): boolean => {
      if (!ensureDateEditable(date)) return false;
      const now = new Date().toISOString();
      setDb((prev) => {
        const retained = prev.supplies.filter((s) => s.date !== date);
        const nextEntries = items
          .filter((i) => i.quantity > 0)
          .map((i) => ({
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
      return true;
    },
    [ensureDateEditable]
  );

  const clearDaySupplies = useCallback(
    (date: string): boolean => {
      if (!ensureDateEditable(date)) return false;
      const now = new Date().toISOString();
      setDb((prev) => {
        const removed = prev.supplies.filter((s) => s.date === date).length;
        return {
          ...prev,
          updatedAt: now,
          supplies: prev.supplies.filter((s) => s.date !== date),
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'supply',
            action: 'delete',
            entityType: 'supply_batch',
            entityId: date,
            summary: `Cleared ${removed} supply cells on ${date}.`,
          }),
        };
      });
      return true;
    },
    [ensureDateEditable]
  );

  const setReturnQty = useCallback(
    (date: string, partyId: string, publicationId: string, quantity: number): boolean => {
      if (!ensureDateEditable(date)) return false;
      const safeQty = Math.max(0, Math.trunc(Number.isFinite(quantity) ? quantity : 0));
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.returns.find(
          (r) => r.date === date && r.partyId === partyId && r.publicationId === publicationId
        );
        if ((existing?.quantity ?? 0) === safeQty) return prev;
        const party = prev.parties.find((p) => p.id === partyId);
        const pub = prev.publications.find((p) => p.id === publicationId);
        let returns = prev.returns;
        if (safeQty === 0) {
          returns = prev.returns.filter(
            (r) => !(r.date === date && r.partyId === partyId && r.publicationId === publicationId)
          );
        } else if (existing) {
          returns = prev.returns.map((r) =>
            r.id === existing.id ? { ...r, quantity: safeQty, updatedAt: now } : r
          );
        } else {
          returns = [
            ...prev.returns,
            { id: makeId('ret'), date, partyId, publicationId, quantity: safeQty, updatedAt: now },
          ];
        }
        return {
          ...prev,
          updatedAt: now,
          returns,
          auditLogs: appendAudit(prev.auditLogs, {
            screen: 'returns',
            action: existing ? (safeQty === 0 ? 'delete' : 'update') : 'create',
            entityType: 'return',
            entityId: `${date}:${partyId}:${publicationId}`,
            summary: `Return ${party?.nameEn ?? partyId} / ${pub?.nameEn ?? publicationId} on ${date}: ${existing?.quantity ?? 0} → ${safeQty}`,
            before: String(existing?.quantity ?? 0),
            after: String(safeQty),
          }),
        };
      });
      return true;
    },
    [ensureDateEditable]
  );

  const addPayment = useCallback(
    (payment: Omit<PaymentEntry, 'id' | 'createdAt'>): boolean => {
      if (!ensureDateEditable(payment.date)) return false;
      const safePaise: Paise = Math.max(0, Math.trunc(payment.amountPaise));
      if (safePaise <= 0) return false;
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
            summary: `Payment ₹${(safePaise / 100).toFixed(2)} from ${party?.nameEn ?? payment.partyId} (${payment.mode}) on ${payment.date}.`,
          }),
        };
      });
      return true;
    },
    [ensureDateEditable]
  );

  const deletePayment = useCallback(
    (paymentId: string): boolean => {
      const target = db.payments.find((p) => p.id === paymentId);
      if (!target) return false;
      if (!ensureDateEditable(target.date)) return false;
      const now = new Date().toISOString();
      setDb((prev) => ({
        ...prev,
        updatedAt: now,
        payments: prev.payments.filter((p) => p.id !== paymentId),
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'bills',
          action: 'delete',
          entityType: 'payment',
          entityId: paymentId,
          summary: `Deleted payment ₹${(target.amountPaise / 100).toFixed(2)} on ${target.date}.`,
        }),
      }));
      return true;
    },
    [db.payments, ensureDateEditable]
  );

  const addCashEntry = useCallback(
    (entry: Omit<CashBookEntry, 'id' | 'createdAt'>): boolean => {
      if (!ensureDateEditable(entry.date)) return false;
      const safePaise = Math.max(0, Math.trunc(entry.amountPaise));
      if (safePaise <= 0) return false;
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
            summary: `Cash book ${entry.type} ₹${(safePaise / 100).toFixed(2)} on ${entry.date}: ${entry.description}`,
          }),
        };
      });
      return true;
    },
    [ensureDateEditable]
  );

  const updateCashEntry = useCallback(
    (entry: CashBookEntry): boolean => {
      if (!ensureDateEditable(entry.date)) return false;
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
          summary: `Updated cash entry (${entry.type}) ₹${(entry.amountPaise / 100).toFixed(2)} on ${entry.date}.`,
        }),
      }));
      return true;
    },
    [ensureDateEditable]
  );

  const deleteCashEntry = useCallback(
    (entryId: string): boolean => {
      const target = db.cashEntries.find((c) => c.id === entryId);
      if (!target) return false;
      if (!ensureDateEditable(target.date)) return false;
      const now = new Date().toISOString();
      setDb((prev) => ({
        ...prev,
        updatedAt: now,
        cashEntries: prev.cashEntries.filter((c) => c.id !== entryId),
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'cashbook',
          action: 'delete',
          entityType: 'cash_entry',
          entityId: entryId,
          summary: `Deleted cash entry (${target.type}) ₹${(target.amountPaise / 100).toFixed(2)} on ${target.date}.`,
        }),
      }));
      return true;
    },
    [db.cashEntries, ensureDateEditable]
  );

  const upsertCashHead = useCallback((head: CashBookHead) => {
    const now = new Date().toISOString();
    setDb((prev) => {
      const exists = prev.cashHeads.some((h) => h.id === head.id);
      return {
        ...prev,
        updatedAt: now,
        cashHeads: exists
          ? prev.cashHeads.map((h) => (h.id === head.id ? head : h))
          : [...prev.cashHeads, head],
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'cashbook',
          action: exists ? 'update' : 'create',
          entityType: 'cash_head',
          entityId: head.id,
          summary: `${exists ? 'Updated' : 'Added'} cash book head: ${head.nameEn}`,
        }),
      };
    });
  }, []);

  const upsertPublication = useCallback((pub: Publication) => {
    const now = new Date().toISOString();
    setDb((prev) => {
      const exists = prev.publications.some((p) => p.id === pub.id);
      return {
        ...prev,
        updatedAt: now,
        publications: exists
          ? prev.publications.map((p) => (p.id === pub.id ? pub : p))
          : [...prev.publications, pub],
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'masters',
          action: exists ? 'update' : 'create',
          entityType: 'publication',
          entityId: pub.id,
          summary: `${exists ? 'Updated' : 'Added'} publication: ${pub.nameEn} (${pub.nameTa})`,
        }),
      };
    });
  }, []);

  const upsertRateRule = useCallback((rule: RateRule) => {
    const now = new Date().toISOString();
    setDb((prev) => {
      const exists = prev.rateRules.some((r) => r.id === rule.id);
      const pub = prev.publications.find((p) => p.id === rule.publicationId);
      const updatedPubs = rule.isConfirmed
        ? prev.publications.map((p) =>
            p.id === rule.publicationId ? { ...p, rateConfirmed: true } : p
          )
        : prev.publications;
      return {
        ...prev,
        updatedAt: now,
        publications: updatedPubs,
        rateRules: exists
          ? prev.rateRules.map((r) => (r.id === rule.id ? rule : r))
          : [...prev.rateRules, rule],
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'masters',
          action: exists ? 'update' : 'create',
          entityType: 'rate_rule',
          entityId: rule.id,
          summary: `Rate for ${pub?.nameEn ?? rule.publicationId} from ${rule.effectiveFrom}${rule.weekday !== null ? ` (weekday ${rule.weekday})` : ''}: ₹${(rule.ratePaise / 100).toFixed(2)}`,
        }),
      };
    });
  }, []);

  const deleteRateRule = useCallback((ruleId: string) => {
    const now = new Date().toISOString();
    setDb((prev) => {
      const target = prev.rateRules.find((r) => r.id === ruleId);
      if (!target) return prev;
      return {
        ...prev,
        updatedAt: now,
        rateRules: prev.rateRules.filter((r) => r.id !== ruleId),
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'masters',
          action: 'delete',
          entityType: 'rate_rule',
          entityId: ruleId,
          summary: `Deleted rate rule ${target.publicationId} (${target.effectiveFrom}).`,
        }),
      };
    });
  }, []);

  const upsertParty = useCallback((party: Party) => {
    const now = new Date().toISOString();
    setDb((prev) => {
      const exists = prev.parties.some((p) => p.id === party.id);
      return {
        ...prev,
        updatedAt: now,
        parties: exists
          ? prev.parties.map((p) => (p.id === party.id ? party : p))
          : [...prev.parties, party],
        auditLogs: appendAudit(prev.auditLogs, {
          screen: 'masters',
          action: exists ? 'update' : 'create',
          entityType: 'party',
          entityId: party.id,
          summary: `${exists ? 'Updated' : 'Added'} party: ${party.nameEn} (${party.nameTa})`,
        }),
      };
    });
  }, []);

  const updateSettings = useCallback((patch: Partial<AgencySettings>, summary = 'Updated agency settings') => {
    const now = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      updatedAt: now,
      settings: { ...prev.settings, ...patch },
      auditLogs: appendAudit(prev.auditLogs, {
        screen: 'settings',
        action: 'settings',
        entityType: 'settings',
        entityId: 'agency',
        summary,
      }),
    }));
  }, []);

  const changePin = useCallback(
    (currentPin: string, newPin: string): { ok: boolean; error?: string } => {
      if (db.settings.pinEnabled && !verifyPin(currentPin)) {
        return {
          ok: false,
          error: language === 'ta' ? 'தற்போதைய PIN தவறு' : 'Current PIN is incorrect',
        };
      }
      if (!/^\d{4,8}$/.test(newPin.trim())) {
        return {
          ok: false,
          error: language === 'ta' ? '4 முதல் 8 இலக்க எண் PIN உள்ளிடவும்' : 'PIN must be 4 to 8 digits',
        };
      }
      updateSettings({ pinHash: hashPinSync(newPin.trim()), pinEnabled: true }, 'Changed local security PIN.');
      return { ok: true };
    },
    [db.settings.pinEnabled, language, updateSettings, verifyPin]
  );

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
          screen: 'settings',
          action: 'backup',
          entityType: 'backup',
          entityId: snaps[0]?.id ?? 'manual',
          summary: downloadFile ? 'Created manual backup & downloaded JSON.' : 'Created local snapshot backup.',
        }),
      }));
      if (downloadFile) downloadJsonBackup(db, 'manual');
      notify(language === 'ta' ? 'காப்புநகல் சேமிக்கப்பட்டது' : 'Backup saved successfully', 'success');
    },
    [db, language, notify]
  );

  const restoreFromDatabase = useCallback(
    (nextDb: LedgerDatabase, sourceLabel: string) => {
      const preSnaps = localLedgerRepository.createBackup(db, `Pre-restore safety copy`, 'pre_restore');
      setBackups(preSnaps);
      const restored: LedgerDatabase = {
        ...nextDb,
        updatedAt: new Date().toISOString(),
        auditLogs: appendAudit(nextDb.auditLogs, {
          screen: 'settings',
          action: 'restore',
          entityType: 'database',
          entityId: sourceLabel,
          summary: `Restored database from ${sourceLabel}.`,
        }),
      };
      setDb(restored);
      setLanguageState(restored.settings.defaultLanguage);
      setTextScaleState(restored.settings.textScale);
      setUnlockedDates([]);
      notify(language === 'ta' ? 'தரவு மீட்டமைக்கப்பட்டது' : 'Database restored successfully', 'success');
    },
    [db, language, notify]
  );

  const resetToSeedData = useCallback(() => {
    const fresh = createSeedDatabase();
    restoreFromDatabase(fresh, '01-12-2026 Verified Seed');
    setSelectedDate(LEDGER_SEED_DATE);
  }, [restoreFromDatabase]);

  // Global keyboard shortcuts (Alt+1..0 for navigation, Alt+L for language toggle)
  useEffect(() => {
    const screenMap: Record<string, ScreenId> = {
      '1': 'dashboard',
      '2': 'purchase',
      '3': 'supply',
      '4': 'returns',
      '5': 'stock',
      '6': 'bills',
      '7': 'cashbook',
      '8': 'reports',
      '9': 'masters',
      '0': 'settings',
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isAppLocked) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key in screenMap) {
          e.preventDefault();
          setActiveScreen(screenMap[e.key]);
        } else if (e.key.toLowerCase() === 'l') {
          e.preventDefault();
          setLanguage(language === 'ta' ? 'en' : 'ta');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAppLocked, language, setLanguage]);

  const value: AppContextValue = {
    db,
    backups,
    language,
    textScale,
    activeScreen,
    selectedDate,
    isAppLocked,
    isDateLocked,
    unlockedDates,
    toasts,
    setLanguage,
    setTextScale,
    setActiveScreen,
    setSelectedDate,
    unlockAppWithPin,
    lockApp,
    unlockDateWithPin,
    relockDate,
    verifyPin,
    requestUnlockModal: (mode) => setPinModalMode(mode),
    pinModalMode,
    closePinModal: () => setPinModalMode(null),
    notify,
    dismissToast,
    setPurchaseQty,
    copyPurchasesFromDate,
    setSupplyQty,
    batchSetSupplies,
    clearDaySupplies,
    setReturnQty,
    addPayment,
    deletePayment,
    addCashEntry,
    updateCashEntry,
    deleteCashEntry,
    upsertCashHead,
    upsertPublication,
    upsertRateRule,
    deleteRateRule,
    upsertParty,
    updateSettings,
    changePin,
    createManualBackup,
    restoreFromDatabase,
    resetToSeedData,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
