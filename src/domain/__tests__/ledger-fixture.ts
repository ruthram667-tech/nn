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

  db.settings.cashBookOpeningBalancePaise = 500000;
  db.rateRules = db.rateRules.map((r) => ({ ...r, effectiveFrom: TEST_LEDGER_DATE }));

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
