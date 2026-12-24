import type {
  AgencySettings,
  CashBookHead,
  LedgerDatabase,
  Publication,
  RateRule,
} from './types';

export const CURRENT_SCHEMA_VERSION = 2;

export function createDefaultSettings(): AgencySettings {
  return {
    agencyNameTa: 'Newspaper Agency',
    agencyNameEn: 'Newspaper Agency',
    address: '',
    phone: '',
    platformTarget: 'web_pwa',
    billingCycle: 'daily',
    returnMode: 'credit_and_restock',
    returnCreditBasis: 'net_after_commission',
    commissionScope: 'per_party',
    includeHomeInStock: true,
    billIndividualHouseCustomers: false,
    printerMode: 'a4',
    cashBookOpeningBalancePaise: 0,
    cashBookSecondPageConfirmed: true,
    sundayRateConfirmed: true,
    usersCount: 1,
    pcsCount: 1,
    textScale: 'normal',
    autoBackupEnabled: true,
    lastAutoBackupDate: null,
  };
}

/**
 * Clean empty database with NO pre-filled party names or ledger entries.
 * Keeps only the publication master list, base rates, and standard cash-book heads.
 */
export function createEmptyDatabase(): LedgerDatabase {
  const now = new Date().toISOString();
  const baseEffectiveDate = '2026-01-01';

  const publications: Publication[] = [
    { id: 'dinakaran', nameTa: 'Dinakaran', nameEn: 'Dinakaran', shortName: 'DNK', sortOrder: 1, active: true, rateConfirmed: true },
    { id: 'dinamalar', nameTa: 'Dinamalar', nameEn: 'Dinamalar (Malar)', shortName: 'MLR', sortOrder: 2, active: true, rateConfirmed: true },
    { id: 'dinathanthi', nameTa: 'Daily Thanthi', nameEn: 'Daily Thanthi', shortName: 'THT', sortOrder: 3, active: true, rateConfirmed: true },
    { id: 'hindu_tamil', nameTa: 'Hindu Tamil', nameEn: 'Hindu Tamil', shortName: 'HT', sortOrder: 4, active: true, rateConfirmed: true },
    { id: 'the_hindu', nameTa: 'The Hindu', nameEn: 'The Hindu', shortName: 'TH', sortOrder: 5, active: true, rateConfirmed: true },
    { id: 'dinamani', nameTa: 'Dinamani', nameEn: 'Dinamani (Mani)', shortName: 'MNI', sortOrder: 6, active: true, rateConfirmed: true },
    { id: 'express', nameTa: 'Indian Express', nameEn: 'Indian Express', shortName: 'EXP', sortOrder: 7, active: true, rateConfirmed: true },
    { id: 'news', nameTa: 'News', nameEn: 'News', shortName: 'NEWS', sortOrder: 8, active: true, rateConfirmed: true },
    { id: 'theekkathir', nameTa: 'Theekkathir', nameEn: 'Theekkathir', shortName: 'THK', sortOrder: 9, active: true, rateConfirmed: true },
  ];

  const rateRules: RateRule[] = [
    { id: 'rate-dinakaran-base', publicationId: 'dinakaran', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 800, isConfirmed: true },
    { id: 'rate-dinamalar-base', publicationId: 'dinamalar', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 900, isConfirmed: true },
    { id: 'rate-dinathanthi-base', publicationId: 'dinathanthi', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 800, isConfirmed: true },
    { id: 'rate-hindu_tamil-base', publicationId: 'hindu_tamil', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 800, isConfirmed: true },
    { id: 'rate-the_hindu-base', publicationId: 'the_hindu', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 800, isConfirmed: true },
    { id: 'rate-dinamani-base', publicationId: 'dinamani', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 900, isConfirmed: true },
    { id: 'rate-express-base', publicationId: 'express', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 900, isConfirmed: true },
    { id: 'rate-news-base', publicationId: 'news', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 0, isConfirmed: true },
    { id: 'rate-theekkathir-base', publicationId: 'theekkathir', effectiveFrom: baseEffectiveDate, weekday: null, ratePaise: 0, isConfirmed: true },
  ];

  const cashHeads: CashBookHead[] = [
    { id: 'head-collection', nameTa: 'Party Collection', nameEn: 'Party Collection', category: 'collection', defaultType: 'income', active: true },
    { id: 'head-bank', nameTa: 'Bank', nameEn: 'Bank', category: 'bank', defaultType: 'expense', active: true },
    { id: 'head-handloan', nameTa: 'Hand Loan', nameEn: 'Hand Loan', category: 'hand_loan', defaultType: 'expense', active: true },
    { id: 'head-person', nameTa: 'Person', nameEn: 'Person', category: 'person', defaultType: 'income', active: true },
    { id: 'head-place', nameTa: 'Place / Route', nameEn: 'Place / Route', category: 'place', defaultType: 'expense', active: true },
    { id: 'head-expense', nameTa: 'Agency Expense', nameEn: 'Agency Expense', category: 'expense', defaultType: 'expense', active: true },
  ];

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    publications,
    rateRules,
    parties: [],
    partyNameHistory: [],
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
