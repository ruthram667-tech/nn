import type {
  AgencySettings,
  CashBookHead,
  LedgerDatabase,
  Publication,
  RateRule,
} from './types';

export const CURRENT_SCHEMA_VERSION = 1;
export const DEFAULT_DEMO_PIN = '1234';

/**
 * Simple deterministic hash for offline local PIN verification (works synchronously
 * in browsers and Node/Vitest without external services).
 */
export function hashPinSync(pin: string): string {
  const salted = `tn-news-agency-v1:${pin.trim()}`;
  let h1 = 0xdeadbeef ^ salted.length;
  let h2 = 0x41c6ce57 ^ salted.length;
  for (let i = 0; i < salted.length; i += 1) {
    const ch = salted.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `pin_${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export function createDefaultSettings(): AgencySettings {
  return {
    agencyNameTa: 'நாளிதழ் முகமை',
    agencyNameEn: 'Newspaper Agency',
    address: '',
    phone: '',
    pinEnabled: true,
    pinHash: hashPinSync(DEFAULT_DEMO_PIN),
    lockPastDays: false,
    referenceDateMode: 'system',
    platformTarget: 'web_pwa',
    billingCycle: 'daily',
    returnMode: 'credit_and_restock',
    returnCreditBasis: 'net_after_commission',
    commissionScope: 'per_party',
    includeHomeInStock: true,
    billIndividualHouseCustomers: false,
    printerMode: 'a4',
    cashBookOpeningBalancePaise: 0,
    cashBookSecondPageConfirmed: false,
    sundayRateConfirmed: false,
    usersCount: 1,
    pcsCount: 1,
    defaultLanguage: 'ta',
    textScale: 'large',
    autoBackupEnabled: true,
    lastAutoBackupDate: null,
  };
}

/**
 * Clean empty database with ZERO ledger entries, ZERO parties, ZERO purchases,
 * ZERO supplies, ZERO returns, ZERO payments, ZERO cash entries, and ZERO audit logs.
 * Keeps only the publication master catalog, spec rates, and standard cash-book heads
 * so the user can start entering real records immediately without re-typing names.
 */
export function createEmptyDatabase(): LedgerDatabase {
  const now = new Date().toISOString();
  const baseEffectiveDate = '2026-01-01';

  const publications: Publication[] = [
    { id: 'dinakaran', nameTa: 'தினகரன்', nameEn: 'Dinakaran', shortName: 'தினக', sortOrder: 1, active: true, rateConfirmed: true },
    { id: 'dinamalar', nameTa: 'தினமலர்', nameEn: 'Dinamalar (Malar)', shortName: 'மலர்', sortOrder: 2, active: true, rateConfirmed: true },
    { id: 'dinathanthi', nameTa: 'தினத்தந்தி', nameEn: 'Daily Thanthi', shortName: 'தந்தி', sortOrder: 3, active: true, rateConfirmed: true },
    { id: 'hindu_tamil', nameTa: 'இந்து', nameEn: 'Hindu Tamil', shortName: 'இந்து', sortOrder: 4, active: true, rateConfirmed: true },
    { id: 'the_hindu', nameTa: 'The Hindu', nameEn: 'The Hindu', shortName: 'TH', sortOrder: 5, active: true, rateConfirmed: true },
    { id: 'dinamani', nameTa: 'தினமணி', nameEn: 'Dinamani (Mani)', shortName: 'மணி', sortOrder: 6, active: true, rateConfirmed: true },
    { id: 'express', nameTa: 'Express', nameEn: 'Indian Express', shortName: 'EXP', sortOrder: 7, active: true, rateConfirmed: true },
    { id: 'news', nameTa: 'News', nameEn: 'News', shortName: 'NEWS', sortOrder: 8, active: true, rateConfirmed: false },
    { id: 'theekkathir', nameTa: 'தீக்கதிர்', nameEn: 'Theekkathir', shortName: 'தீக்', sortOrder: 9, active: true, rateConfirmed: false },
  ];

  const rateRules: RateRule[] = [
    { id: 'rate-dinakaran-base', publicationId: 'dinakaran', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 800, isConfirmed: true },
    { id: 'rate-dinamalar-base', publicationId: 'dinamalar', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 900, isConfirmed: true },
    { id: 'rate-dinathanthi-base', publicationId: 'dinathanthi', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 800, isConfirmed: true },
    { id: 'rate-hindu_tamil-base', publicationId: 'hindu_tamil', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 800, isConfirmed: true },
    { id: 'rate-the_hindu-base', publicationId: 'the_hindu', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 800, isConfirmed: true },
    { id: 'rate-dinamani-base', publicationId: 'dinamani', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 900, isConfirmed: true },
    { id: 'rate-express-base', publicationId: 'express', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 900, isConfirmed: true },
    { id: 'rate-news-base', publicationId: 'news', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 0, isConfirmed: false, label: 'CONFIRM rate' },
    { id: 'rate-theekkathir-base', publicationId: 'theekkathir', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 0, isConfirmed: false, label: 'CONFIRM rate' },
  ];

  const cashHeads: CashBookHead[] = [
    { id: 'head-collection', nameTa: 'வசூல்', nameEn: 'Party Collection', category: 'collection', defaultType: 'income', active: true },
    { id: 'head-bank', nameTa: 'வங்கி', nameEn: 'Bank', category: 'bank', defaultType: 'expense', active: true },
    { id: 'head-handloan', nameTa: 'கைக்கடன்', nameEn: 'Hand Loan', category: 'hand_loan', defaultType: 'expense', active: true },
    { id: 'head-person', nameTa: 'நபர்', nameEn: 'Person', category: 'person', defaultType: 'income', active: true },
    { id: 'head-place', nameTa: 'இடம் / வழி', nameEn: 'Place / Route', category: 'place', defaultType: 'expense', active: true },
    { id: 'head-expense', nameTa: 'முகமை செலவு', nameEn: 'Agency Expense', category: 'expense', defaultType: 'expense', active: true },
  ];

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    publications,
    rateRules,
    parties: [],
    purchases: [],
    supplies: [],
    returns: [],
    payments: [],
    cashHeads,
    cashEntries: [],
    auditLogs: [],
    settings: createDefaultSettings(),
  };
}
