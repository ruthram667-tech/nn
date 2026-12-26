import type {
  CashBookEntry,
  LedgerDatabase,
  Party,
  PaymentEntry,
  PurchaseEntry,
  SupplyEntry,
} from '../types';
import { createEmptyDatabase } from '../seed';

export const TEST_LEDGER_DATE = '2026-12-01';

/**
 * Test-only fixture matching the exact 01-12-2026 acceptance numbers from the spec.
 * Never imported by the production application bundle.
 */
export function createTestLedgerFixture(): LedgerDatabase {
  const db = createEmptyDatabase();
  const now = '2026-12-01T06:00:00.000Z';

  db.setupCompleted = true;
  db.settings.agencyNameEn = 'Test Agency';
  db.settings.cashBookOpeningBalancePaise = 500000;

  db.publications = [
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

  db.rateRules = [
    { id: 'rate-dinakaran-base', publicationId: 'dinakaran', effectiveFrom: TEST_LEDGER_DATE, weekday: null, purchaseRatePaise: 600, ratePaise: 800, isConfirmed: true },
    { id: 'rate-dinamalar-base', publicationId: 'dinamalar', effectiveFrom: TEST_LEDGER_DATE, weekday: null, purchaseRatePaise: 700, ratePaise: 900, isConfirmed: true },
    { id: 'rate-dinathanthi-base', publicationId: 'dinathanthi', effectiveFrom: TEST_LEDGER_DATE, weekday: null, purchaseRatePaise: 600, ratePaise: 800, isConfirmed: true },
    { id: 'rate-hindu_tamil-base', publicationId: 'hindu_tamil', effectiveFrom: TEST_LEDGER_DATE, weekday: null, purchaseRatePaise: 600, ratePaise: 800, isConfirmed: true },
    { id: 'rate-the_hindu-base', publicationId: 'the_hindu', effectiveFrom: TEST_LEDGER_DATE, weekday: null, purchaseRatePaise: 600, ratePaise: 800, isConfirmed: true },
    { id: 'rate-dinamani-base', publicationId: 'dinamani', effectiveFrom: TEST_LEDGER_DATE, weekday: null, purchaseRatePaise: 700, ratePaise: 900, isConfirmed: true },
    { id: 'rate-express-base', publicationId: 'express', effectiveFrom: TEST_LEDGER_DATE, weekday: null, purchaseRatePaise: 700, ratePaise: 900, isConfirmed: true },
    { id: 'rate-news-base', publicationId: 'news', effectiveFrom: TEST_LEDGER_DATE, weekday: null, purchaseRatePaise: 0, ratePaise: 0, isConfirmed: true },
    { id: 'rate-theekkathir-base', publicationId: 'theekkathir', effectiveFrom: TEST_LEDGER_DATE, weekday: null, purchaseRatePaise: 0, ratePaise: 0, isConfirmed: true },
  ];

  db.cashHeads = [
    { id: 'head-collection', nameTa: 'Party Collection', nameEn: 'Party Collection', category: 'collection', defaultType: 'income', active: true },
    { id: 'head-bank', nameTa: 'Bank', nameEn: 'Bank', category: 'bank', defaultType: 'expense', active: true },
    { id: 'head-handloan', nameTa: 'Hand Loan', nameEn: 'Hand Loan', category: 'hand_loan', defaultType: 'expense', active: true },
    { id: 'head-person', nameTa: 'Person', nameEn: 'Person', category: 'person', defaultType: 'income', active: true },
    { id: 'head-place', nameTa: 'Place / Route', nameEn: 'Place / Route', category: 'place', defaultType: 'expense', active: true },
    { id: 'head-expense', nameTa: 'Agency Expense', nameEn: 'Agency Expense', category: 'expense', defaultType: 'expense', active: true },
  ];

  const parties: Party[] = [
    {
      id: 'neelakandan',
      nameTa: 'நீலகண்டன்',
      nameEn: 'Neelakandan',
      phone: '',
      area: 'Main Line',
      isHome: false,
      isIndividualHouse: false,
      commissionBps: 1000,
      publicationCommissionBps: {},
      openingBalancePaise: 140200,
      openingBalanceDate: TEST_LEDGER_DATE,
      defaultQty: { dinakaran: 20, dinamalar: 90, dinathanthi: 100 },
      sortOrder: 1,
      active: true,
    },
    {
      id: 'bus_stand',
      nameTa: 'பேருந்து நிலையம்',
      nameEn: 'Bus Stand Line',
      phone: '',
      area: 'Bus Stand',
      isHome: false,
      isIndividualHouse: false,
      commissionBps: 1000,
      publicationCommissionBps: {},
      openingBalancePaise: 245000,
      openingBalanceDate: TEST_LEDGER_DATE,
      defaultQty: { dinakaran: 18, dinamalar: 160, dinathanthi: 120, hindu_tamil: 15, the_hindu: 16, dinamani: 4, express: 3 },
      sortOrder: 2,
      active: true,
    },
    {
      id: 'bazaar_shop',
      nameTa: 'கடைவீதி',
      nameEn: 'Bazaar Shops Line',
      phone: '',
      area: 'Bazaar',
      isHome: false,
      isIndividualHouse: false,
      commissionBps: 1000,
      publicationCommissionBps: {},
      openingBalancePaise: 180000,
      openingBalanceDate: TEST_LEDGER_DATE,
      defaultQty: { dinakaran: 15, dinamalar: 115, dinathanthi: 95, hindu_tamil: 10, the_hindu: 12, dinamani: 4, express: 2 },
      sortOrder: 3,
      active: true,
    },
    {
      id: 'colony_line',
      nameTa: 'காலனி ஏரியா',
      nameEn: 'Colony Line',
      phone: '',
      area: 'Colony',
      isHome: false,
      isIndividualHouse: false,
      commissionBps: 1000,
      publicationCommissionBps: {},
      openingBalancePaise: 96000,
      openingBalanceDate: TEST_LEDGER_DATE,
      defaultQty: { dinakaran: 14, dinamalar: 98, dinathanthi: 64, hindu_tamil: 9, the_hindu: 10, dinamani: 3, express: 2 },
      sortOrder: 4,
      active: true,
    },
    {
      id: 'hospital_rd',
      nameTa: 'மருத்துவமனை சாலை',
      nameEn: 'Hospital Rd Line',
      phone: '',
      area: 'Hospital Rd',
      isHome: false,
      isIndividualHouse: false,
      commissionBps: 1000,
      publicationCommissionBps: {},
      openingBalancePaise: 72000,
      openingBalanceDate: TEST_LEDGER_DATE,
      defaultQty: { dinakaran: 9, dinamalar: 64, dinathanthi: 39, hindu_tamil: 5, the_hindu: 6, dinamani: 1, express: 1 },
      sortOrder: 5,
      active: true,
    },
    {
      id: 'home',
      nameTa: 'வீட்டில்',
      nameEn: 'Home / Own Use',
      phone: '',
      area: 'Own',
      isHome: true,
      isIndividualHouse: true,
      commissionBps: 0,
      publicationCommissionBps: {},
      openingBalancePaise: 0,
      openingBalanceDate: TEST_LEDGER_DATE,
      defaultQty: { dinakaran: 2, dinamalar: 4, dinathanthi: 4, hindu_tamil: 2, the_hindu: 2, dinamani: 1 },
      sortOrder: 99,
      active: true,
    },
  ];

  const purchaseMap: Record<string, number> = {
    dinakaran: 90,
    dinamalar: 590,
    dinathanthi: 483,
    hindu_tamil: 46,
    the_hindu: 50,
    dinamani: 17,
    express: 10,
  };

  const purchases: PurchaseEntry[] = Object.entries(purchaseMap).map(([publicationId, quantity]) => ({
    id: `pur-${TEST_LEDGER_DATE}-${publicationId}`,
    date: TEST_LEDGER_DATE,
    publicationId,
    quantity,
    updatedAt: now,
  }));

  const supplies: SupplyEntry[] = [];
  for (const party of parties) {
    for (const [publicationId, quantity] of Object.entries(party.defaultQty)) {
      if (quantity > 0) {
        supplies.push({
          id: `sup-${TEST_LEDGER_DATE}-${party.id}-${publicationId}`,
          date: TEST_LEDGER_DATE,
          partyId: party.id,
          publicationId,
          quantity,
          updatedAt: now,
        });
      }
    }
  }

  const payments: PaymentEntry[] = [
    {
      id: `pay-${TEST_LEDGER_DATE}-neelakandan-1`,
      date: TEST_LEDGER_DATE,
      partyId: 'neelakandan',
      amountPaise: 150000,
      mode: 'cash',
      note: 'Verified ledger payment (01-12-2026)',
      createdAt: now,
    },
  ];

  const cashEntries: CashBookEntry[] = [
    {
      id: 'cb-1',
      date: TEST_LEDGER_DATE,
      type: 'income',
      headId: 'head-collection',
      description: 'Neelakandan cash',
      amountPaise: 150000,
      createdAt: now,
      linkedPaymentId: payments[0].id,
    },
    {
      id: 'cb-2',
      date: TEST_LEDGER_DATE,
      type: 'expense',
      headId: 'head-expense',
      description: 'Transport',
      amountPaise: 25000,
      createdAt: now,
    },
    {
      id: 'cb-3',
      date: TEST_LEDGER_DATE,
      type: 'expense',
      headId: 'head-place',
      description: 'Route expense',
      amountPaise: 8000,
      createdAt: now,
    },
  ];

  return {
    ...db,
    parties,
    purchases,
    supplies,
    payments,
    cashEntries,
    auditLogs: [
      {
        id: 'audit-init',
        timestamp: now,
        screen: 'system',
        action: 'create',
        entityType: 'database',
        entityId: 'fixture-2026-12-01',
        summary: 'Test fixture created.',
      },
    ],
  };
}
