import type {
  AgencySettings,
  CashBookEntry,
  CashBookHead,
  LedgerDatabase,
  Party,
  PaymentEntry,
  Publication,
  PurchaseEntry,
  RateRule,
  SupplyEntry,
} from './types';

export const LEDGER_SEED_DATE = '2026-12-01';
export const CURRENT_SCHEMA_VERSION = 1;

/**
 * Simple deterministic non-cryptographic fallback hash for PIN storage when WebCrypto
 * is unavailable (e.g., restricted environments). In browsers with SubtleCrypto we still
 * use a salted SHA-256 hex digest helper for updates; default PIN "1234" uses deterministic hash
 * so it works synchronously and identically offline everywhere.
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

export const DEFAULT_DEMO_PIN = '1234';

export function createDefaultSettings(): AgencySettings {
  return {
    agencyNameTa: 'ஸ்ரீ முருகன் நாளிதழ் முகமை',
    agencyNameEn: 'Sri Murugan Newspaper Agency',
    address: 'தமிழ்நாடு / Tamil Nadu (Editable in Settings)',
    phone: '',
    pinEnabled: true,
    pinHash: hashPinSync(DEFAULT_DEMO_PIN),
    lockPastDays: true,
    referenceDateMode: 'ledger',
    platformTarget: 'web_pwa',
    billingCycle: 'daily',
    returnMode: 'credit_and_restock',
    returnCreditBasis: 'net_after_commission',
    commissionScope: 'per_party',
    includeHomeInStock: true,
    billIndividualHouseCustomers: false,
    printerMode: 'a4',
    cashBookOpeningBalancePaise: 500000, // ₹5,000 sample opening cash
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

export function createSeedDatabase(): LedgerDatabase {
  const now = '2026-12-01T06:00:00.000Z';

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

  // Rates observed on 01-12-2026. News & Theekkathir marked isConfirmed: false ([CONFIRM]).
  const rateRules: RateRule[] = [
    { id: 'rate-dinakaran-base', publicationId: 'dinakaran', effectiveFrom: LEDGER_SEED_DATE, weekday: null, ratePaise: 800, isConfirmed: true },
    { id: 'rate-dinamalar-base', publicationId: 'dinamalar', effectiveFrom: LEDGER_SEED_DATE, weekday: null, ratePaise: 900, isConfirmed: true },
    { id: 'rate-dinathanthi-base', publicationId: 'dinathanthi', effectiveFrom: LEDGER_SEED_DATE, weekday: null, ratePaise: 800, isConfirmed: true },
    { id: 'rate-hindu_tamil-base', publicationId: 'hindu_tamil', effectiveFrom: LEDGER_SEED_DATE, weekday: null, ratePaise: 800, isConfirmed: true },
    { id: 'rate-the_hindu-base', publicationId: 'the_hindu', effectiveFrom: LEDGER_SEED_DATE, weekday: null, ratePaise: 800, isConfirmed: true },
    { id: 'rate-dinamani-base', publicationId: 'dinamani', effectiveFrom: LEDGER_SEED_DATE, weekday: null, ratePaise: 900, isConfirmed: true },
    { id: 'rate-express-base', publicationId: 'express', effectiveFrom: LEDGER_SEED_DATE, weekday: null, ratePaise: 900, isConfirmed: true },
    { id: 'rate-news-base', publicationId: 'news', effectiveFrom: LEDGER_SEED_DATE, weekday: null, ratePaise: 0, isConfirmed: false, label: 'CONFIRM rate' },
    { id: 'rate-theekkathir-base', publicationId: 'theekkathir', effectiveFrom: LEDGER_SEED_DATE, weekday: null, ratePaise: 0, isConfirmed: false, label: 'CONFIRM rate' },
  ];

  // Neelakandan is verified EXACT from real ledger (01-12-2026).
  // Remaining lines + Home (வீட்டில்) are clearly flagged sample breakdowns summing
  // to the EXACT real ledger supply totals: 78, 531, 422, 41, 46, 13, 8.
  const parties: Party[] = [
    {
      id: 'neelakandan',
      nameTa: 'நீலகண்டன்',
      nameEn: 'Neelakandan',
      phone: '',
      area: 'Main Line',
      isHome: false,
      isIndividualHouse: false,
      commissionBps: 1000, // 10%
      publicationCommissionBps: {},
      openingBalancePaise: 140200, // ₹1,402
      openingBalanceDate: LEDGER_SEED_DATE,
      defaultQty: { dinakaran: 20, dinamalar: 90, dinathanthi: 100 },
      sortOrder: 1,
      active: true,
      isDemoSample: false,
    },
    {
      id: 'bus_stand',
      nameTa: 'பேருந்து நிலையம் (மாதிரி)',
      nameEn: 'Bus Stand Line (Sample)',
      phone: '',
      area: 'Bus Stand',
      isHome: false,
      isIndividualHouse: false,
      commissionBps: 1000,
      publicationCommissionBps: {},
      openingBalancePaise: 245000, // ₹2,450 sample
      openingBalanceDate: LEDGER_SEED_DATE,
      defaultQty: { dinakaran: 18, dinamalar: 160, dinathanthi: 120, hindu_tamil: 15, the_hindu: 16, dinamani: 4, express: 3 },
      sortOrder: 2,
      active: true,
      isDemoSample: true,
    },
    {
      id: 'bazaar_shop',
      nameTa: 'கடைவீதி (மாதிரி)',
      nameEn: 'Bazaar Shops Line (Sample)',
      phone: '',
      area: 'Bazaar',
      isHome: false,
      isIndividualHouse: false,
      commissionBps: 1000,
      publicationCommissionBps: {},
      openingBalancePaise: 180000, // ₹1,800 sample
      openingBalanceDate: LEDGER_SEED_DATE,
      defaultQty: { dinakaran: 15, dinamalar: 115, dinathanthi: 95, hindu_tamil: 10, the_hindu: 12, dinamani: 4, express: 2 },
      sortOrder: 3,
      active: true,
      isDemoSample: true,
    },
    {
      id: 'colony_line',
      nameTa: 'காலனி ஏரியா (மாதிரி)',
      nameEn: 'Colony Line (Sample)',
      phone: '',
      area: 'Colony',
      isHome: false,
      isIndividualHouse: false,
      commissionBps: 1000,
      publicationCommissionBps: {},
      openingBalancePaise: 96000, // ₹960 sample
      openingBalanceDate: LEDGER_SEED_DATE,
      defaultQty: { dinakaran: 14, dinamalar: 98, dinathanthi: 64, hindu_tamil: 9, the_hindu: 10, dinamani: 3, express: 2 },
      sortOrder: 4,
      active: true,
      isDemoSample: true,
    },
    {
      id: 'hospital_rd',
      nameTa: 'மருத்துவமனை சாலை (மாதிரி)',
      nameEn: 'Hospital Rd Line (Sample)',
      phone: '',
      area: 'Hospital Rd',
      isHome: false,
      isIndividualHouse: false,
      commissionBps: 1000,
      publicationCommissionBps: {},
      openingBalancePaise: 72000, // ₹720 sample
      openingBalanceDate: LEDGER_SEED_DATE,
      defaultQty: { dinakaran: 9, dinamalar: 64, dinathanthi: 39, hindu_tamil: 5, the_hindu: 6, dinamani: 1, express: 1 },
      sortOrder: 5,
      active: true,
      isDemoSample: true,
    },
    {
      id: 'home',
      nameTa: 'வீட்டில் (மாதிரி)',
      nameEn: 'Home / Own Use (Sample)',
      phone: '',
      area: 'Own',
      isHome: true,
      isIndividualHouse: true,
      commissionBps: 0,
      publicationCommissionBps: {},
      openingBalancePaise: 0,
      openingBalanceDate: LEDGER_SEED_DATE,
      defaultQty: { dinakaran: 2, dinamalar: 4, dinathanthi: 4, hindu_tamil: 2, the_hindu: 2, dinamani: 1 },
      sortOrder: 99,
      active: true,
      isDemoSample: true,
    },
  ];

  // Exact received quantities from 01-12-2026 ledger: 90, 590, 483, 46, 50, 17, 10
  const purchaseMap: Record<string, number> = {
    dinakaran: 90,
    dinamalar: 590,
    dinathanthi: 483,
    hindu_tamil: 46,
    the_hindu: 50,
    dinamani: 17,
    express: 10,
    news: 0,
    theekkathir: 0,
  };

  const purchases: PurchaseEntry[] = Object.entries(purchaseMap)
    .filter(([, qty]) => qty > 0)
    .map(([publicationId, quantity]) => ({
      id: `pur-${LEDGER_SEED_DATE}-${publicationId}`,
      date: LEDGER_SEED_DATE,
      publicationId,
      quantity,
      updatedAt: now,
    }));

  const supplies: SupplyEntry[] = [];
  for (const party of parties) {
    for (const [publicationId, quantity] of Object.entries(party.defaultQty)) {
      if (quantity > 0) {
        supplies.push({
          id: `sup-${LEDGER_SEED_DATE}-${party.id}-${publicationId}`,
          date: LEDGER_SEED_DATE,
          partyId: party.id,
          publicationId,
          quantity,
          updatedAt: now,
        });
      }
    }
  }

  // Verified Neelakandan payment on 01-12-2026: ₹1,500
  const payments: PaymentEntry[] = [
    {
      id: `pay-${LEDGER_SEED_DATE}-neelakandan-1`,
      date: LEDGER_SEED_DATE,
      partyId: 'neelakandan',
      amountPaise: 150000,
      mode: 'cash',
      note: 'Verified ledger payment (01-12-2026)',
      createdAt: now,
    },
  ];

  const cashHeads: CashBookHead[] = [
    { id: 'head-collection', nameTa: 'வசூல்', nameEn: 'Party Collection', category: 'collection', defaultType: 'income', active: true },
    { id: 'head-bank', nameTa: 'வங்கி', nameEn: 'Bank', category: 'bank', defaultType: 'expense', active: true },
    { id: 'head-handloan', nameTa: 'கைக்கடன்', nameEn: 'Hand Loan', category: 'hand_loan', defaultType: 'expense', active: true },
    { id: 'head-person', nameTa: 'நபர்', nameEn: 'Person', category: 'person', defaultType: 'income', active: true },
    { id: 'head-place', nameTa: 'இடம் / வழி', nameEn: 'Place / Route', category: 'place', defaultType: 'expense', active: true },
    { id: 'head-expense', nameTa: 'முகமை செலவு', nameEn: 'Agency Expense', category: 'expense', defaultType: 'expense', active: true },
  ];

  // Sample Cash Book entries clearly marked isDemoSample until Section 9's 2nd-page mapping is confirmed.
  // cb-seed-1 links to Neelakandan's verified payment to prevent orphaned duplicate records.
  const cashEntries: CashBookEntry[] = [
    {
      id: 'cb-seed-1',
      date: LEDGER_SEED_DATE,
      type: 'income',
      headId: 'head-collection',
      description: 'நீலகண்டன் வசூல் / Neelakandan cash',
      amountPaise: 150000,
      createdAt: now,
      linkedPaymentId: `pay-${LEDGER_SEED_DATE}-neelakandan-1`,
      isDemoSample: false,
    },
    {
      id: 'cb-seed-2',
      date: LEDGER_SEED_DATE,
      type: 'expense',
      headId: 'head-expense',
      description: 'ஆட்டோ வாடகை (மாதிரி) / Bundle transport (Sample)',
      amountPaise: 25000,
      createdAt: now,
      isDemoSample: true,
    },
    {
      id: 'cb-seed-3',
      date: LEDGER_SEED_DATE,
      type: 'expense',
      headId: 'head-place',
      description: 'பஸ் ஸ்டாண்ட் டீ / பேப்பர் செலவு (மாதிரி)',
      amountPaise: 8000,
      createdAt: now,
      isDemoSample: true,
    },
  ];

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    publications,
    rateRules,
    parties,
    purchases,
    supplies,
    returns: [],
    payments,
    cashHeads,
    cashEntries,
    auditLogs: [
      {
        id: 'audit-init',
        timestamp: now,
        screen: 'system',
        action: 'create',
        entityType: 'database',
        entityId: 'seed-2026-12-01',
        summary: 'Seeded ledger data for 01-12-2026 (Neelakandan & stock totals verified).',
      },
    ],
    settings: createDefaultSettings(),
  };
}
