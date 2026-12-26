import { describe, expect, it } from 'vitest';
import {
  clampReturnQty,
  computeCashBookSummary,
  computeDashboardSummary,
  computePartyBill,
  computePartyStatement,
  computeProfitSummary,
  computePurchaseRows,
  computeSalarySheet,
  computeStockSummary,
  resolveRateRule,
} from '../calculations';
import { createUserRecord, normalizeRecoveryCode, verifySecretPBKDF2 } from '../auth';
import { bpsToPercentLabel, formatINR, mulBps, percentToBps, rupeesToPaise } from '../money';
import { createEmptyDatabase } from '../seed';
import { TEST_LEDGER_DATE, createTestLedgerFixture } from './ledger-fixture';
import { deduplicateBackups, deduplicateDatabase } from '../deduplicate';
import { runMigrations, validateBackupPayload } from '../../db/storage';

describe('Real Ledger Acceptance Tests (01-12-2026 fixture)', () => {
  it('starts a brand-new install completely empty (zero newspapers, rates, parties, users, or records)', () => {
    const empty = createEmptyDatabase();
    expect(empty.schemaVersion).toBe(3);
    expect(empty.setupCompleted).toBe(false);
    expect(empty.users).toHaveLength(0);
    expect(empty.publications).toHaveLength(0);
    expect(empty.rateRules).toHaveLength(0);
    expect(empty.employees).toHaveLength(0);
    expect(empty.extras).toHaveLength(0);
    expect(empty.cashHeads).toHaveLength(0);
    expect(empty.parties).toHaveLength(0);
    expect(empty.partyNameHistory).toHaveLength(0);
    expect(empty.purchases).toHaveLength(0);
    expect(empty.supplies).toHaveLength(0);
    expect(empty.returns).toHaveLength(0);
    expect(empty.payments).toHaveLength(0);
    expect(empty.cashEntries).toHaveLength(0);
    expect(empty.auditLogs).toHaveLength(0);
    expect(empty.settings.cashBookOpeningBalancePaise).toBe(0);
    expect(deduplicateDatabase(empty).totalRemoved).toBe(0);
  });

  it('matches supply, received, balance quantities, values, and ₹1,241 total exactly', () => {
    const db = createTestLedgerFixture();
    const summary = computeStockSummary(
      TEST_LEDGER_DATE,
      db.publications,
      db.purchases,
      db.supplies,
      db.returns,
      db.parties,
      db.rateRules,
      db.settings
    );

    const expectedOrder = [
      { id: 'dinakaran', received: 90, supplied: 78, balance: 12, valuePaise: 9600 },
      { id: 'dinamalar', received: 590, supplied: 531, balance: 59, valuePaise: 53100 },
      { id: 'dinathanthi', received: 483, supplied: 422, balance: 61, valuePaise: 48800 },
      { id: 'hindu_tamil', received: 46, supplied: 41, balance: 5, valuePaise: 4000 },
      { id: 'the_hindu', received: 50, supplied: 46, balance: 4, valuePaise: 3200 },
      { id: 'dinamani', received: 17, supplied: 13, balance: 4, valuePaise: 3600 },
      { id: 'express', received: 10, supplied: 8, balance: 2, valuePaise: 1800 },
    ];

    for (const exp of expectedOrder) {
      const row = summary.rows.find((r) => r.publication.id === exp.id);
      expect(row, `row for ${exp.id}`).toBeDefined();
      expect(row!.receivedQty).toBe(exp.received);
      expect(row!.suppliedQty).toBe(exp.supplied);
      expect(row!.balanceQty).toBe(exp.balance);
      expect(row!.balanceValuePaise).toBe(exp.valuePaise);
      expect(row!.hasDiscrepancy).toBe(false);
    }

    expect(summary.totalReceivedQty).toBe(1286);
    expect(summary.totalSuppliedQty).toBe(1139);
    expect(summary.totalBalanceQty).toBe(147);
    expect(summary.totalBalanceValuePaise).toBe(124100);
    expect(formatINR(summary.totalBalanceValuePaise)).toBe('₹1,241');
  });

  it('matches Party Neelakandan bill calculation exactly', () => {
    const db = createTestLedgerFixture();
    const neelakandan = db.parties.find((p) => p.id === 'neelakandan');
    expect(neelakandan).toBeDefined();

    const bill = computePartyBill(neelakandan!, TEST_LEDGER_DATE, db);
    expect(bill.grossPaise).toBe(177000); // 20*8 + 90*9 + 100*8 = 1770
    expect(bill.commissionPaise).toBe(17700); // 10% = 177
    expect(bill.netPaise).toBe(159300); // 1593
    expect(bill.previousBalancePaise).toBe(140200); // 1402
    expect(bill.totalDuePaise).toBe(299500); // 2995
    expect(bill.paidPaise).toBe(150000); // 1500
    expect(bill.newBalancePaise).toBe(149500); // 1495
    expect(formatINR(bill.newBalancePaise)).toBe('₹1,495');
  });

  it('defaults News and Theekkathir rates to 0 with no confirm badges', () => {
    const db = createTestLedgerFixture();
    const newsRule = resolveRateRule('news', TEST_LEDGER_DATE, db.rateRules);
    const theekRule = resolveRateRule('theekkathir', TEST_LEDGER_DATE, db.rateRules);
    expect(newsRule.rule?.ratePaise).toBe(0);
    expect(theekRule.rule?.ratePaise).toBe(0);
    expect(newsRule.rule?.isConfirmed).toBe(true);
    expect(theekRule.rule?.isConfirmed).toBe(true);
  });
});

describe('Integer paise math and configurable rules', () => {
  it('handles rupees/paise and basis-point commission with zero floating-point drift', () => {
    expect(rupeesToPaise('1402')).toBe(140200);
    expect(rupeesToPaise('9.50')).toBe(950);
    expect(rupeesToPaise('₹1,241.05')).toBe(124105);
    expect(percentToBps('10')).toBe(1000);
    expect(percentToBps('7.5')).toBe(750);
    expect(bpsToPercentLabel(750)).toBe('7.5');
    expect(mulBps(177000, 1000)).toBe(17700);
    expect(mulBps(10005, 750)).toBe(750); // 100.05 * 7.5% = 7.50375 -> 750 paise
    expect(formatINR(124150)).toBe('₹1,241.50');
    expect(formatINR(-15000)).toBe('-₹150');
  });

  it('applies weekday overrides (e.g. Sunday special rate) and effective date history', () => {
    const db = createTestLedgerFixture();
    // 2026-12-06 is Sunday (0)
    db.rateRules.push({
      id: 'rate-dinamalar-sun',
      publicationId: 'dinamalar',
      effectiveFrom: '2026-12-01',
      weekday: 0,
      purchaseRatePaise: 900,
      ratePaise: 1200,
      isConfirmed: true,
      label: 'Sunday Supplement',
    });
    const tuesday = resolveRateRule('dinamalar', '2026-12-01', db.rateRules);
    const sunday = resolveRateRule('dinamalar', '2026-12-06', db.rateRules);
    expect(tuesday.rule?.ratePaise).toBe(900);
    expect(tuesday.isWeekdayOverride).toBe(false);
    expect(sunday.rule?.ratePaise).toBe(1200);
    expect(sunday.isWeekdayOverride).toBe(true);
  });

  it('honors configurable return modes (credit_and_restock, credit_only, restock_only)', () => {
    const db = createTestLedgerFixture();
    db.returns.push({
      id: 'ret-1',
      date: TEST_LEDGER_DATE,
      partyId: 'neelakandan',
      publicationId: 'dinakaran',
      quantity: 5,
      updatedAt: '2026-12-01T09:00:00Z',
    });
    const neel = db.parties.find((p) => p.id === 'neelakandan')!;

    // Default: credit_and_restock, credit basis net_after_commission
    db.settings.returnMode = 'credit_and_restock';
    db.settings.returnCreditBasis = 'net_after_commission';
    const stock1 = computeStockSummary(TEST_LEDGER_DATE, db.publications, db.purchases, db.supplies, db.returns, db.parties, db.rateRules, db.settings);
    const din1 = stock1.rows.find((r) => r.publication.id === 'dinakaran')!;
    expect(din1.balanceQty).toBe(17); // 90 - 78 + 5
    const bill1 = computePartyBill(neel, TEST_LEDGER_DATE, db);
    expect(bill1.returnCreditPaise).toBe(3600); // 5 * 8 * 0.9 = ₹36
    expect(bill1.netPaise).toBe(159300 - 3600);

    // credit_only: stock does not restock, bill still credits
    db.settings.returnMode = 'credit_only';
    db.settings.returnCreditBasis = 'gross_rate';
    const stock2 = computeStockSummary(TEST_LEDGER_DATE, db.publications, db.purchases, db.supplies, db.returns, db.parties, db.rateRules, db.settings);
    expect(stock2.rows.find((r) => r.publication.id === 'dinakaran')!.balanceQty).toBe(12);
    const bill2 = computePartyBill(neel, TEST_LEDGER_DATE, db);
    expect(bill2.returnCreditPaise).toBe(4000); // 5 * 8 = ₹40 gross

    // restock_only: stock restocks, bill does not credit
    db.settings.returnMode = 'restock_only';
    const stock3 = computeStockSummary(TEST_LEDGER_DATE, db.publications, db.purchases, db.supplies, db.returns, db.parties, db.rateRules, db.settings);
    expect(stock3.rows.find((r) => r.publication.id === 'dinakaran')!.balanceQty).toBe(17);
    const bill3 = computePartyBill(neel, TEST_LEDGER_DATE, db);
    expect(bill3.returnCreditPaise).toBe(0);
  });

  it('supports per-publication commission overrides when enabled', () => {
    const db = createTestLedgerFixture();
    const neel = db.parties.find((p) => p.id === 'neelakandan')!;
    neel.publicationCommissionBps = { dinamalar: 1500 }; // 15% on Malar

    db.settings.commissionScope = 'per_party';
    const perParty = computePartyBill(neel, TEST_LEDGER_DATE, db);
    expect(perParty.commissionPaise).toBe(17700); // 10% across all

    db.settings.commissionScope = 'per_party_publication';
    const perPub = computePartyBill(neel, TEST_LEDGER_DATE, db);
    // 20*8*0.10 (16) + 90*9*0.15 (121.50) + 100*8*0.10 (80) = ₹217.50
    expect(perPub.commissionPaise).toBe(21750);
  });

  it('rolls party running balance forward into statement & next day bill', () => {
    const db = createTestLedgerFixture();
    db.supplies.push({
      id: 'sup-next-1',
      date: '2026-12-02',
      partyId: 'neelakandan',
      publicationId: 'dinakaran',
      quantity: 10,
      updatedAt: '2026-12-02T06:00:00Z',
    });
    const neel = db.parties.find((p) => p.id === 'neelakandan')!;
    const day2 = computePartyBill(neel, '2026-12-02', db);
    expect(day2.previousBalancePaise).toBe(149500); // carried from 01-12-2026
    expect(day2.netPaise).toBe(7200); // 10 * 8 - 10% = 72
    expect(day2.newBalancePaise).toBe(156700);

    const stmt = computePartyStatement(neel, '2026-12-01', '2026-12-02', db);
    expect(stmt.rows).toHaveLength(2);
    expect(stmt.closingBalancePaise).toBe(156700);
  });

  it('computes cash book totals and validates backup migration payloads', () => {
    const db = createTestLedgerFixture();
    const summary = computeCashBookSummary(db.cashEntries, db.cashHeads, db.settings.cashBookOpeningBalancePaise);
    expect(summary.totalIncomePaise).toBe(150000);
    expect(summary.totalExpensePaise).toBe(33000);
    expect(summary.closingBalancePaise).toBe(500000 + 150000 - 33000);

    const validated = validateBackupPayload({ data: db });
    expect(validated.ok).toBe(true);
    const bad = validateBackupPayload({ foo: 'bar' });
    expect(bad.ok).toBe(false);
    const migrated = runMigrations(db);
    expect(migrated.schemaVersion).toBe(3);
  });

  it('hashes owner passwords and one-time recovery codes using salted PBKDF2', async () => {
    const { user, recoveryCode } = await createUserRecord({
      username: 'Owner',
      displayName: 'Agency Owner',
      password: 'secret-password',
      role: 'owner',
      withRecoveryCode: true,
    });
    expect(user.username).toBe('owner');
    expect(recoveryCode).toBeDefined();
    expect(user.password.saltHex.length).toBe(32);
    expect(user.password.hashHex).not.toContain('secret-password');
    expect(await verifySecretPBKDF2('secret-password', user.password)).toBe(true);
    expect(await verifySecretPBKDF2('wrong-password', user.password)).toBe(false);
    expect(
      await verifySecretPBKDF2(normalizeRecoveryCode(recoveryCode!), user.recovery)
    ).toBe(true);
  });

  it('keeps past bills unchanged when a new rate takes effect on a later date', () => {
    const db = createTestLedgerFixture();
    const neel = db.parties.find((p) => p.id === 'neelakandan')!;
    const before = computePartyBill(neel, TEST_LEDGER_DATE, db);

    // Rate increase effective 2026-12-05
    db.rateRules.push({
      id: 'rate-dinakaran-new',
      publicationId: 'dinakaran',
      effectiveFrom: '2026-12-05',
      weekday: null,
      purchaseRatePaise: 900,
      ratePaise: 1200,
      isConfirmed: true,
    });

    const after = computePartyBill(neel, TEST_LEDGER_DATE, db);
    expect(after.grossPaise).toBe(before.grossPaise);
    expect(after.newBalancePaise).toBe(before.newBalancePaise);
    expect(resolveRateRule('dinakaran', '2026-12-05', db.rateRules).rule?.ratePaise).toBe(1200);
    expect(resolveRateRule('dinakaran', TEST_LEDGER_DATE, db.rateRules).rule?.ratePaise).toBe(800);
  });

  it('calculates monthly salary minus advances with optional absence deduction', () => {
    const db = createEmptyDatabase();
    db.employees.push({
      id: 'emp-1',
      name: 'Ravi',
      phone: '',
      role: 'delivery',
      area: 'Main',
      salaryType: 'monthly',
      salaryPaise: 900000, // ₹9,000 for 30-day month
      joiningDate: '2026-11-01',
      active: true,
    });
    db.attendance.push(
      { id: 'a1', date: '2026-11-01', employeeId: 'emp-1', status: 'present', updatedAt: '' },
      { id: 'a2', date: '2026-11-02', employeeId: 'emp-1', status: 'absent', updatedAt: '' }
    );
    db.salaryAdvances.push({
      id: 'adv-1',
      date: '2026-11-10',
      employeeId: 'emp-1',
      amountPaise: 100000, // ₹1,000
      createdAt: '',
    });

    // Without absence deduction: 9000 - 1000 = 8000
    db.settings.deductAbsenceFromSalary = false;
    const sheetNoDed = computeSalarySheet('2026-11', db);
    expect(sheetNoDed[0].absenceDeductionPaise).toBe(0);
    expect(sheetNoDed[0].netPayablePaise).toBe(800000);

    // With absence deduction: 9000 - (9000*1/30=300) - 1000 = 7700
    db.settings.deductAbsenceFromSalary = true;
    const sheetDed = computeSalarySheet('2026-11', db);
    expect(sheetDed[0].absenceDeductionPaise).toBe(30000);
    expect(sheetDed[0].netPayablePaise).toBe(770000);
  });

  it('computes Profit = Sales - Purchases - Salaries - Expenses + Extra Income', () => {
    const db = createEmptyDatabase();
    db.publications.push({
      id: 'pub-1',
      nameTa: 'Paper',
      nameEn: 'Paper',
      shortName: 'P',
      sortOrder: 1,
      active: true,
      rateConfirmed: true,
    });
    db.rateRules.push({
      id: 'r-1',
      publicationId: 'pub-1',
      effectiveFrom: '2026-12-01',
      weekday: null,
      purchaseRatePaise: 600, // ₹6 buy
      ratePaise: 1000, // ₹10 sell
      isConfirmed: true,
    });
    db.parties.push({
      id: 'p-1',
      nameTa: 'Shop',
      nameEn: 'Shop',
      phone: '',
      area: '',
      isHome: false,
      isIndividualHouse: false,
      commissionBps: 0,
      publicationCommissionBps: {},
      openingBalancePaise: 0,
      openingBalanceDate: '2026-12-01',
      defaultQty: {},
      sortOrder: 1,
      active: true,
    });
    db.purchases.push({
      id: 'pur-1',
      date: '2026-12-01',
      publicationId: 'pub-1',
      quantity: 100, // ₹600 purchase cost
      updatedAt: '',
    });
    db.supplies.push({
      id: 'sup-1',
      date: '2026-12-01',
      partyId: 'p-1',
      publicationId: 'pub-1',
      quantity: 90, // ₹900 sales
      updatedAt: '',
    });
    db.employees.push({
      id: 'e-1',
      name: 'Sam',
      phone: '',
      role: 'delivery',
      area: '',
      salaryType: 'monthly',
      salaryPaise: 10000, // ₹100 salary
      joiningDate: '2026-12-01',
      active: true,
    });
    db.cashEntries.push({
      id: 'c-1',
      date: '2026-12-01',
      type: 'expense',
      headId: 'h-1',
      description: 'Fuel',
      amountPaise: 5000, // ₹50 expense
      createdAt: '',
    });
    db.extras.push({
      id: 'ex-1',
      name: 'Delivery Charge',
      amountPaise: 4000, // ₹40 extra income
      type: 'income',
      target: 'bill',
      frequency: 'one_time',
      date: '2026-12-01',
      active: true,
    });

    const profit = computeProfitSummary('2026-12-01', '2026-12-31', db);
    // 900 - 600 - 100 - 50 + 40 = ₹190
    expect(profit.salesPaise).toBe(90000);
    expect(profit.purchasesPaise).toBe(60000);
    expect(profit.salariesPaise).toBe(10000);
    expect(profit.expensesPaise).toBe(5000);
    expect(profit.extraIncomePaise).toBe(4000);
    expect(profit.profitPaise).toBe(19000);
  });

  it('round-trips Backup & Restore identically via JSON', () => {
    const db = createTestLedgerFixture();
    const json = JSON.parse(JSON.stringify({ data: db }));
    const res = validateBackupPayload(json);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.db.parties).toEqual(db.parties);
      expect(res.db.purchases).toEqual(db.purchases);
      expect(res.db.supplies).toEqual(db.supplies);
      expect(res.db.payments).toEqual(db.payments);
      expect(res.db.rateRules).toEqual(db.rateRules);
    }
  });

  it('computes all 6 Dashboard cards and carries balance forward when editing an older date', () => {
    const db = createTestLedgerFixture();

    const day1 = computeDashboardSummary(TEST_LEDGER_DATE, db);
    expect(day1.totalResourcesQty).toBe(1286); // total received
    expect(day1.totalPaise).toBe(day1.openingBalancePaise + day1.totalRevenuePaise);
    expect(day1.closingBalancePaise).toBe(day1.totalPaise - day1.currentCollectionPaise);
    expect(day1.currentCollectionPaise).toBe(150000);

    // Day 2 starts with Day 1's closing balance as Opening Balance
    const day2Before = computeDashboardSummary('2026-12-02', db);
    expect(day2Before.openingBalancePaise).toBe(day1.closingBalancePaise);
    expect(day2Before.totalResourcesQty).toBe(0);
    expect(day2Before.totalRevenuePaise).toBe(0);
    expect(day2Before.closingBalancePaise).toBe(day1.closingBalancePaise);

    // Edit Day 1: add 10 copies of Dinakaran (₹8, 10% comm -> net ₹72) for Neelakandan
    db.supplies.push({
      id: 'sup-edit-yesterday',
      date: TEST_LEDGER_DATE,
      partyId: 'neelakandan',
      publicationId: 'dinakaran',
      quantity: 30, // total 20 -> 50 (+30 * 8 * 0.9 = +₹216 net)
      updatedAt: '2026-12-02T08:00:00Z',
    });
    const day2After = computeDashboardSummary('2026-12-02', db);
    expect(day2After.openingBalancePaise).toBe(day1.closingBalancePaise + 21600);
    expect(day2After.totalPaise).toBe(day2After.openingBalancePaise);
  });

  it('clamps returns so returns never exceed supplied copies', () => {
    expect(clampReturnQty(10, 4)).toBe(4);
    expect(clampReturnQty(10, 15)).toBe(10);
    expect(clampReturnQty(0, 5)).toBe(0);
    expect(clampReturnQty(8, -3)).toBe(0);
  });

  it('handles Purchase balance and supplied overrides with edited flag and reset', () => {
    const db = createTestLedgerFixture();
    const initial = computePurchaseRows(TEST_LEDGER_DATE, db).find(
      (r) => r.publication.id === 'dinakaran'
    )!;
    expect(initial.receivedQty).toBe(90);
    expect(initial.suppliedQty).toBe(78);
    expect(initial.balanceQty).toBe(12);
    expect(initial.isBalanceEdited).toBe(false);
    expect(initial.isSuppliedEdited).toBe(false);

    // Apply balance override
    const pur = db.purchases.find((p) => p.publicationId === 'dinakaran')!;
    pur.balanceOverride = 15;
    const overridden = computePurchaseRows(TEST_LEDGER_DATE, db).find(
      (r) => r.publication.id === 'dinakaran'
    )!;
    expect(overridden.balanceQty).toBe(15);
    expect(overridden.computedBalanceQty).toBe(12);
    expect(overridden.isBalanceEdited).toBe(true);

    // Reset override
    pur.balanceOverride = null;
    const reset = computePurchaseRows(TEST_LEDGER_DATE, db).find(
      (r) => r.publication.id === 'dinakaran'
    )!;
    expect(reset.balanceQty).toBe(12);
    expect(reset.isBalanceEdited).toBe(false);
  });

  it('migrates v1/v2 storage cleanly to v3 without losing returns, home entries, or existing records', () => {
    const v1Raw = {
      ...createTestLedgerFixture(),
      schemaVersion: 1,
      returns: [
        {
          id: 'ret-legacy-1',
          date: TEST_LEDGER_DATE,
          partyId: 'neelakandan',
          publicationId: 'dinakaran',
          quantity: 3,
          updatedAt: '2026-12-01T08:00:00Z',
        },
      ],
      settings: {
        ...createTestLedgerFixture().settings,
        pinEnabled: true,
        pinHash: 'pin_legacy',
        lockPastDays: true,
        referenceDateMode: 'ledger',
        defaultLanguage: 'ta',
      },
    };
    const migrated = runMigrations(v1Raw);
    expect(migrated.schemaVersion).toBe(3);
    expect(migrated.setupCompleted).toBe(true); // Existing agency skips wizard!
    expect(migrated.users).toHaveLength(0); // Only prompts to create Owner account
    expect(migrated.returns).toHaveLength(1);
    expect(migrated.returns[0].quantity).toBe(3);
    expect(migrated.rateRules[0].purchaseRatePaise).toBeDefined();
    expect(migrated.parties.some((p) => p.isHome)).toBe(true);
    expect(migrated.partyNameHistory.length).toBeGreaterThan(0);
    const settingsRec = migrated.settings as unknown as Record<string, unknown>;
    expect('pinEnabled' in settingsRec).toBe(false);
    expect('lockPastDays' in settingsRec).toBe(false);
    expect('defaultLanguage' in settingsRec).toBe(false);
  });

  it('has zero duplicate rows in the fixture and deduplicates all tables + remaps foreign keys', () => {
    const clean = createTestLedgerFixture();
    const seedCheck = deduplicateDatabase(clean);
    expect(seedCheck.totalRemoved).toBe(0);

    // Inject duplicates across every table
    const dirty = createTestLedgerFixture();
    dirty.publications.push({ ...dirty.publications[0], id: 'dinakaran-dup' });
    dirty.rateRules.push({ ...dirty.rateRules[0], id: 'rate-dup-1', ratePaise: 800 });
    dirty.parties.push({ ...dirty.parties[0], id: 'neel-dup' });
    dirty.purchases.push({
      id: 'pur-dup',
      date: TEST_LEDGER_DATE,
      publicationId: 'dinakaran-dup',
      quantity: 90,
      updatedAt: '2026-12-01T12:00:00.000Z',
    });
    dirty.supplies.push({
      id: 'sup-dup',
      date: TEST_LEDGER_DATE,
      partyId: 'neel-dup',
      publicationId: 'dinakaran-dup',
      quantity: 20,
      updatedAt: '2026-12-01T12:00:00.000Z',
    });
    dirty.returns.push(
      { id: 'ret-1', date: TEST_LEDGER_DATE, partyId: 'neelakandan', publicationId: 'dinakaran', quantity: 2, updatedAt: '2026-12-01T08:00:00.000Z' },
      { id: 'ret-2', date: TEST_LEDGER_DATE, partyId: 'neel-dup', publicationId: 'dinakaran-dup', quantity: 4, updatedAt: '2026-12-01T09:00:00.000Z' }
    );
    dirty.payments.push({ ...dirty.payments[0], id: 'pay-dup' });
    dirty.cashHeads.push({ ...dirty.cashHeads[0], id: 'head-dup' });
    dirty.cashEntries.push({ ...dirty.cashEntries[0], id: 'cb-dup' });
    dirty.auditLogs.push({ ...dirty.auditLogs[0], id: 'audit-dup' });

    const res = deduplicateDatabase(dirty);
    expect(res.stats.publications).toBe(1);
    expect(res.stats.rateRules).toBe(1);
    expect(res.stats.parties).toBe(1);
    expect(res.stats.purchases).toBe(1);
    expect(res.stats.supplies).toBe(1);
    expect(res.stats.returns).toBe(1);
    expect(res.stats.payments).toBe(1);
    expect(res.stats.cashHeads).toBe(1);
    expect(res.stats.cashEntries).toBe(1);
    expect(res.stats.auditLogs).toBe(1);
    expect(res.totalRemoved).toBe(10);

    // Latest return row wins and FK IDs are remapped cleanly
    expect(res.db.returns).toHaveLength(1);
    expect(res.db.returns[0].quantity).toBe(4);
    expect(res.db.returns[0].partyId).toBe('neelakandan');
    expect(res.db.returns[0].publicationId).toBe('dinakaran');

    // Exact ledger acceptance totals remain intact after deduplication
    const stock = computeStockSummary(
      TEST_LEDGER_DATE,
      res.db.publications,
      res.db.purchases,
      res.db.supplies,
      [],
      res.db.parties,
      res.db.rateRules,
      res.db.settings
    );
    expect(stock.totalBalanceValuePaise).toBe(124100);
    const neel = res.db.parties.find((p) => p.id === 'neelakandan')!;
    expect(computePartyBill(neel, TEST_LEDGER_DATE, { ...res.db, returns: [] }).newBalancePaise).toBe(149500);

    // Duplicate backup snapshots collapsed
    const bakCheck = deduplicateBackups([
      { id: 'b1', createdAt: '2026-12-01T10:00:00Z', label: 'A', reason: 'manual', schemaVersion: 1, data: clean },
      { id: 'b2', createdAt: '2026-12-01T11:00:00Z', label: 'B', reason: 'manual', schemaVersion: 1, data: createTestLedgerFixture() },
    ]);
    expect(bakCheck.snapshots).toHaveLength(1);
    expect(bakCheck.removed).toBe(1);
  });
});
