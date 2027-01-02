import { describe, expect, it } from 'vitest';
import {
  buildOrRolloverMonthlyBills,
  buildStandaloneReturnRows,
  clampReturnQty,
  computeAllMonthlyCustomerBills,
  computeCashBookOpeningForDate,
  computeCashBookSummary,
  computeCommissionPartySummary,
  computeDailySummaryReport,
  computeDashboardOverview,
  computeDashboardSummary,
  computeEmployeeCollections,
  computeEmployeeDailySupplyReport,
  computeEmployeeDailyBreakdown,
  computeEmployeeDirectoryStats,
  computeEmployeePendingLedger,
  computeEmployeeSupplySalesComparison,
  computeEmployeeSupplySheet,
  computeMonthlyCustomerBill,
  computePartyBalanceBeforeDate,
  computePartyBill,
  computePartyStatement,
  computeProfitSummary,
  computePublicationSalesRange,
  computePurchaseBillReport,
  computePurchaseRows,
  computeSalarySheet,
  computeStockSummary,
  extraAppliesOnDate,
  getCustomerLastMonthPaymentStatus,
  matchCustomersForEmployee,
  parseWholeNumberInput,
  recalculateMonthlyBillRecord,
  reconcilePurchaseSalesCashEntry,
  resolveAssignedEmployee,
  resolveRateRule,
  validateEmployeeSupplyRow,
  validatePurchaseTally,
} from '../calculations';
import {
  OWNER_ONLY_SCREENS,
  STAFF_ALLOWED_SCREENS,
  canAccessScreen,
  canDeleteCustomerRole,
  canEditNewspapersOrRates,
  canManageEmployees,
} from '../permissions';
import { createUserRecord, normalizeRecoveryCode, verifySecretPBKDF2 } from '../auth';
import { bpsToPercentLabel, formatINR, mulBps, percentToBps, rupeesToPaise } from '../money';
import { createEmptyDatabase } from '../seed';
import { TEST_LEDGER_DATE, createTestLedgerFixture } from './ledger-fixture';
import { deduplicateBackups, deduplicateDatabase } from '../deduplicate';
import {
  BACKUPS_STORAGE_KEY,
  DB_STORAGE_KEY,
  PRE_MIGRATION_BACKUP_KEY,
  loadDatabaseResultFromStorage,
  runMigrations,
  saveDatabaseResultToStorage,
  validateBackupPayload,
} from '../../db/storage';

describe('Real Ledger Acceptance Tests (01-12-2026 fixture)', () => {
  it('starts a brand-new install completely empty (zero newspapers, rates, parties, users, or records)', () => {
    const empty = createEmptyDatabase();
    expect(empty.schemaVersion).toBe(6);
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
    expect(migrated.schemaVersion).toBe(6);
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

  it('computes Profit = (Purchase Direct Sales + Customer Monthly Billed) - Purchases - Salaries - Expenses + Cash Book Extra Income (zero double-counting)', () => {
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
    // Employee Supply Sheet has 60 copies (₹600 display-only) — MUST NOT be added to profit revenue!
    db.employeeSupplies.push({
      id: 'es-1',
      date: '2026-12-01',
      employeeId: 'e-1',
      publicationId: 'pub-1',
      quantity: 60,
      updatedAt: '',
    });
    // Purchase: Received 100 (cost ₹600), Supplied 60 (auto), Balance 10 -> Direct Sales 30 × ₹10 = ₹300
    db.purchases.push({
      id: 'pur-1',
      date: '2026-12-01',
      publicationId: 'pub-1',
      quantity: 100,
      suppliedOverride: null,
      balanceOverride: 10,
      updatedAt: '',
    });
    // Customer: 2 copies/day for Dec (31 days × 2 = 62 copies × ₹10 = ₹620) + bill-targeted extra ₹40 -> ₹660 billed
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
      defaultQty: { 'pub-1': 2 },
      sortOrder: 1,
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
    db.extras.push(
      {
        id: 'ex-bill',
        name: 'Delivery Charge',
        amountPaise: 4000, // ₹40 (already inside Customer Monthly Billed — MUST NOT be double-counted!)
        type: 'income',
        target: 'bill',
        frequency: 'one_time',
        date: '2026-12-01',
        partyId: 'p-1',
        active: true,
      },
      {
        id: 'ex-cash',
        name: 'Scrap Paper Sale',
        amountPaise: 3000, // ₹30 cashbook extra income
        type: 'income',
        target: 'cashbook',
        frequency: 'one_time',
        date: '2026-12-10',
        active: true,
      }
    );

    const profit = computeProfitSummary('2026-12-01', '2026-12-31', db);
    // Purchase Direct Sales ₹300 + Customer Monthly Billed ₹660 = ₹960 (excl. Employee Sheet ₹600!)
    expect(profit.purchaseDirectSalesPaise).toBe(30000);
    expect(profit.customerMonthlyBilledPaise).toBe(66000);
    expect(profit.salesPaise).toBe(96000);
    expect(profit.purchasesPaise).toBe(60000); // 100 × ₹6
    expect(profit.salariesPaise).toBe(10000); // ₹100
    expect(profit.expensesPaise).toBe(5000); // ₹50
    expect(profit.extraIncomePaise).toBe(3000); // ₹30 (bill extra NOT double-counted)
    // 960 - 600 - 100 - 50 + 30 = ₹240
    expect(profit.profitPaise).toBe(24000);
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

  it('enforces Phase 3 Purchase tally (Received = Supplied + Sales + Balance), Sales Amount, auto/manual Supplied, validation, and date independence', () => {
    const db = createEmptyDatabase();
    db.publications.push({
      id: 'pub-a',
      nameTa: 'Dinakaran',
      nameEn: 'Dinakaran',
      shortName: 'Dina',
      sortOrder: 1,
      active: true,
      rateConfirmed: true,
    });
    db.rateRules.push({
      id: 'rate-a',
      publicationId: 'pub-a',
      effectiveFrom: '2026-12-01',
      weekday: null,
      purchaseRatePaise: 600,
      ratePaise: 800, // ₹8 selling rate
      isConfirmed: true,
    });
    // Employee Supply Sheet auto-populates Supplied = 70 on 2026-12-01 (40 + 30)
    db.employeeSupplies.push(
      {
        id: 'es-1',
        date: '2026-12-01',
        employeeId: 'emp-1',
        publicationId: 'pub-a',
        quantity: 40,
        updatedAt: '2026-12-01T06:00:00Z',
      },
      {
        id: 'es-2',
        date: '2026-12-01',
        employeeId: 'emp-2',
        publicationId: 'pub-a',
        quantity: 30,
        updatedAt: '2026-12-01T06:05:00Z',
      }
    );
    db.purchases.push({
      id: 'pur-a-1',
      date: '2026-12-01',
      publicationId: 'pub-a',
      quantity: 80,
      suppliedOverride: null,
      balanceOverride: null,
      updatedAt: '2026-12-01T06:10:00Z',
    });

    // Exact example 1: Received=80, Rate=₹8, Supplied=70 (auto), Balance=0 -> Sales=10, Sales Amount=₹80
    const row1 = computePurchaseRows('2026-12-01', db)[0];
    expect(row1.receivedQty).toBe(80);
    expect(row1.computedSuppliedQty).toBe(70);
    expect(row1.suppliedQty).toBe(70);
    expect(row1.isSuppliedEdited).toBe(false);
    expect(row1.balanceQty).toBe(0);
    expect(row1.salesQty).toBe(10);
    expect(row1.salesAmountPaise).toBe(8000); // ₹80 (strictly Sales × Rate, NOT Supplied)
    expect(row1.isInvalid).toBe(false);

    // Exact example 2: Balance=5 -> Sales=5, Sales Amount=₹40
    db.purchases[0].balanceOverride = 5;
    const row2 = computePurchaseRows('2026-12-01', db)[0];
    expect(row2.balanceQty).toBe(5);
    expect(row2.salesQty).toBe(5);
    expect(row2.salesAmountPaise).toBe(4000); // ₹40

    // Manual override on Supplied + reset back to auto
    db.purchases[0].suppliedOverride = 65;
    const rowManual = computePurchaseRows('2026-12-01', db)[0];
    expect(rowManual.isSuppliedEdited).toBe(true);
    expect(rowManual.suppliedQty).toBe(65);
    expect(rowManual.computedSuppliedQty).toBe(70);
    expect(rowManual.salesQty).toBe(10); // 80 - 65 - 5 = 10
    expect(rowManual.salesAmountPaise).toBe(8000);

    db.purchases[0].suppliedOverride = null;
    const rowReset = computePurchaseRows('2026-12-01', db)[0];
    expect(rowReset.isSuppliedEdited).toBe(false);
    expect(rowReset.suppliedQty).toBe(70);

    // Block Supplied + Balance > Received
    db.purchases[0].balanceOverride = 15; // 70 + 15 = 85 > 80
    const rowInvalid = computePurchaseRows('2026-12-01', db)[0];
    expect(rowInvalid.isInvalid).toBe(true);
    expect(rowInvalid.validationError).toContain('cannot exceed Received');
    expect(rowInvalid.salesQty).toBe(0);
    expect(rowInvalid.salesAmountPaise).toBe(0);

    // Tally validator & whole-number parser reject invalid inputs
    expect(validatePurchaseTally({ receivedQty: 80, suppliedQty: 70, balanceQty: 5 })).toEqual({
      ok: true,
      salesQty: 5,
    });
    expect(validatePurchaseTally({ receivedQty: 80, suppliedQty: 70, balanceQty: 15 }).ok).toBe(false);
    expect(validatePurchaseTally({ receivedQty: 80, suppliedQty: -1, balanceQty: 0 }).ok).toBe(false);
    expect(validatePurchaseTally({ receivedQty: 80.5, suppliedQty: 70, balanceQty: 0 }).ok).toBe(false);

    expect(parseWholeNumberInput('80')).toEqual({ ok: true, value: 80 });
    expect(parseWholeNumberInput('')).toEqual({ ok: true, value: 0 });
    expect(parseWholeNumberInput('-5').ok).toBe(false);
    expect(parseWholeNumberInput('12.5').ok).toBe(false);
    expect(parseWholeNumberInput('1e2').ok).toBe(false);
    expect(parseWholeNumberInput('abc').ok).toBe(false);

    // Date independence: 2026-12-02 has zero rows carried over from 2026-12-01
    const day2 = computePurchaseRows('2026-12-02', db)[0];
    expect(day2.receivedQty).toBe(0);
    expect(day2.suppliedQty).toBe(0);
    expect(day2.balanceQty).toBe(0);
    expect(day2.salesQty).toBe(0);
    expect(day2.salesAmountPaise).toBe(0);
    expect(day2.isInvalid).toBe(false);

    // Restored Party Supply Sheet fallback: when employeeSupplies is empty on a date,
    // Purchase Supplied auto-populates from db.supplies!
    db.supplies.push({
      id: 'sup-party-day2',
      date: '2026-12-02',
      partyId: 'p-1',
      publicationId: 'pub-a',
      quantity: 35,
      updatedAt: '2026-12-02T06:00:00Z',
    });
    db.purchases.push({
      id: 'pur-a-day2',
      date: '2026-12-02',
      publicationId: 'pub-a',
      quantity: 50,
      suppliedOverride: null,
      balanceOverride: 5,
      updatedAt: '2026-12-02T06:05:00Z',
    });
    const day2WithPartySupply = computePurchaseRows('2026-12-02', db)[0];
    expect(day2WithPartySupply.computedSuppliedQty).toBe(35);
    expect(day2WithPartySupply.suppliedQty).toBe(35);
    expect(day2WithPartySupply.salesQty).toBe(10); // 50 - 35 - 5 = 10
    expect(day2WithPartySupply.salesAmountPaise).toBe(8000);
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
    expect(migrated.schemaVersion).toBe(6);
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

function createMockLocalStorage(failSet = false) {
  const store = new Map<string, string>();
  return {
    store,
    api: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (failSet) throw new Error('QuotaExceededError: Storage full');
        store.set(key, String(value));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => store.clear(),
    },
  };
}

describe('Phase 1: Schema v4 safety & calculation bug fixes', () => {
  it('never overwrites corrupt saved data and returns ok: false with rawData', () => {
    const prevWindow = (globalThis as Record<string, unknown>).window;
    const mock = createMockLocalStorage();
    mock.store.set(DB_STORAGE_KEY, '{corrupt json!!!');
    (globalThis as Record<string, unknown>).window = { localStorage: mock.api };
    try {
      const res = loadDatabaseResultFromStorage();
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.rawData).toBe('{corrupt json!!!');
      }
      // Original raw corrupt payload must remain untouched!
      expect(mock.store.get(DB_STORAGE_KEY)).toBe('{corrupt json!!!');
    } finally {
      if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = prevWindow;
    }
  });

  it('returns save failure error instead of claiming saved when storage throws', () => {
    const prevWindow = (globalThis as Record<string, unknown>).window;
    const mock = createMockLocalStorage(true);
    (globalThis as Record<string, unknown>).window = { localStorage: mock.api };
    try {
      const res = saveDatabaseResultToStorage(createEmptyDatabase());
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain('QuotaExceededError');
      }
    } finally {
      if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = prevWindow;
    }
  });

  it('saves a pre-migration backup before upgrading v3 -> v4 and preserves all balances', () => {
    const prevWindow = (globalThis as Record<string, unknown>).window;
    const mock = createMockLocalStorage();
    const v3Db = {
      ...createTestLedgerFixture(),
      schemaVersion: 3,
      setupCompleted: true,
    };
    const rawV3 = JSON.stringify(v3Db);
    mock.store.set(DB_STORAGE_KEY, rawV3);
    (globalThis as Record<string, unknown>).window = { localStorage: mock.api };
    try {
      const res = loadDatabaseResultFromStorage();
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.migratedFromVersion).toBe(3);
      expect(res.preMigrationBackupSaved).toBe(true);
      expect(res.db.schemaVersion).toBe(6);
      expect(res.db.employeeSupplies).toEqual([]);
      expect(res.db.employeeReturns).toEqual([]);
      expect(res.db.skippedDeliveries).toEqual([]);

      // Pre-migration backup recorded in dedicated key and backups list
      const rawBackup = mock.store.get(PRE_MIGRATION_BACKUP_KEY);
      expect(rawBackup).toBeDefined();
      expect(JSON.parse(rawBackup!).fromSchemaVersion).toBe(3);
      expect(JSON.parse(rawBackup!).rawJson).toBe(rawV3);

      const snaps = JSON.parse(mock.store.get(BACKUPS_STORAGE_KEY) ?? '[]');
      expect(snaps.some((s: { reason: string }) => s.reason === 'pre_migration')).toBe(true);

      // Customer balance unchanged after v3 -> v4 migration
      const neel = res.db.parties.find((p) => p.id === 'neelakandan')!;
      expect(computePartyBill(neel, TEST_LEDGER_DATE, res.db).newBalancePaise).toBe(149500);
    } finally {
      if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = prevWindow;
    }
  });

  it('applies monthly extras dated 29-31 on min(day, lastDayOfMonth) and carries them forward', () => {
    const db = createEmptyDatabase();
    db.parties.push({
      id: 'p-1',
      nameTa: 'Customer',
      nameEn: 'Customer',
      phone: '',
      area: '',
      isHome: false,
      isIndividualHouse: true,
      commissionBps: 0,
      publicationCommissionBps: {},
      openingBalancePaise: 0,
      openingBalanceDate: '2026-01-01',
      defaultQty: {},
      sortOrder: 1,
      active: true,
    });
    const monthly31 = {
      id: 'ex-m31',
      name: 'Monthly Service Fee',
      amountPaise: 5000, // ₹50
      type: 'income' as const,
      target: 'bill' as const,
      frequency: 'monthly' as const,
      date: '2026-01-31',
      partyId: 'p-1',
      active: true,
    };
    db.extras.push(monthly31);

    expect(extraAppliesOnDate(monthly31, 'p-1', '2026-01-31')).toBe(true);
    expect(extraAppliesOnDate(monthly31, 'p-1', '2026-02-28')).toBe(true);
    expect(extraAppliesOnDate(monthly31, 'p-1', '2026-02-27')).toBe(false);
    expect(extraAppliesOnDate(monthly31, 'p-1', '2026-03-31')).toBe(true);
    expect(extraAppliesOnDate(monthly31, 'p-1', '2026-04-30')).toBe(true);
    expect(extraAppliesOnDate(monthly31, 'p-1', '2028-02-29')).toBe(true); // Leap year!
    expect(extraAppliesOnDate(monthly31, 'p-1', '2028-02-28')).toBe(false);

    // Even with zero supplies/returns/payments, Jan 31 + Feb 28 + Mar 31 = 3 × ₹50 = ₹150 carried into Apr 1
    expect(computePartyBalanceBeforeDate(db.parties[0], '2026-04-01', db)).toBe(15000);
  });

  it('keeps Party Statement closing balance identical to Party Bill with one-time and monthly extras', () => {
    const db = createTestLedgerFixture();
    db.extras.push(
      {
        id: 'ex-once',
        name: 'Festival Delivery',
        amountPaise: 10000, // ₹100
        type: 'income',
        target: 'bill',
        frequency: 'one_time',
        date: '2026-12-03',
        partyId: 'neelakandan',
        active: true,
      },
      {
        id: 'ex-month-31',
        name: 'Monthly Handling',
        amountPaise: 5000, // ₹50
        type: 'income',
        target: 'bill',
        frequency: 'monthly',
        date: '2026-12-31',
        partyId: 'neelakandan',
        active: true,
      },
      {
        id: 'ex-discount',
        name: 'Goodwill Discount',
        amountPaise: 2500, // -₹25
        type: 'expense',
        target: 'bill',
        frequency: 'one_time',
        date: '2027-02-10',
        partyId: 'neelakandan',
        active: true,
      }
    );
    const neel = db.parties.find((p) => p.id === 'neelakandan')!;
    const endDate = '2027-02-28'; // Triggers Jan 31 and Feb 28 monthly extras too
    const stmt = computePartyStatement(neel, '2026-12-01', endDate, db);
    const bill = computePartyBill(neel, endDate, db);

    expect(stmt.closingBalancePaise).toBe(bill.newBalancePaise);
    // 100 (Dec 3) + 50 (Dec 31) + 50 (Jan 31) - 25 (Feb 10) + 50 (Feb 28) = ₹225
    expect(stmt.totalExtrasPaise).toBe(22500);
    // Base closing 1495 + 225 extras = ₹1,720
    expect(stmt.closingBalancePaise).toBe(149500 + 22500);
  });

  it('includes all prior cash entries strictly before fromDate in Cash Book opening balance', () => {
    const entries = [
      { id: 'c1', date: '2026-11-10', type: 'income' as const, headId: 'h1', description: 'Old in', amountPaise: 200000, createdAt: '' },
      { id: 'c2', date: '2026-11-25', type: 'expense' as const, headId: 'h2', description: 'Old out', amountPaise: 50000, createdAt: '' },
      { id: 'c3', date: '2026-12-01', type: 'income' as const, headId: 'h1', description: 'Range in', amountPaise: 30000, createdAt: '' },
      { id: 'c4', date: '2026-12-05', type: 'expense' as const, headId: 'h2', description: 'Range out', amountPaise: 10000, createdAt: '' },
    ];
    // Base ₹5,000 + ₹2,000 - ₹500 = ₹6,500 opening on 2026-12-01
    expect(computeCashBookOpeningForDate('2026-12-01', 500000, entries)).toBe(650000);
    const inRange = entries.filter((e) => e.date >= '2026-12-01' && e.date <= '2026-12-31');
    const summary = computeCashBookSummary(
      inRange,
      [],
      computeCashBookOpeningForDate('2026-12-01', 500000, entries)
    );
    expect(summary.openingBalancePaise).toBe(650000);
    expect(summary.closingBalancePaise).toBe(650000 + 30000 - 10000);
  });
});

describe('Phase 4: Employee Supply Sheet redesign', () => {
  it('lists active employees only (plus inactive with historical entries), never customers, and computes Sales and 5 summary rows', () => {
    const db = createTestLedgerFixture(); // Has customers & legacy db.supplies/db.returns
    const legacySuppliesBefore = JSON.stringify(db.supplies);
    const legacyReturnsBefore = JSON.stringify(db.returns);
    const cashEntriesBefore = JSON.stringify(db.cashEntries);

    db.employees.push(
      {
        id: 'emp-active-1',
        name: 'Arun',
        phone: '',
        role: 'delivery',
        area: 'North',
        salaryType: 'monthly',
        salaryPaise: 900000,
        joiningDate: '2026-11-01',
        active: true,
      },
      {
        id: 'emp-active-2',
        name: 'Bala',
        phone: '',
        role: 'delivery',
        area: 'South',
        salaryType: 'monthly',
        salaryPaise: 900000,
        joiningDate: '2026-11-01',
        active: true,
      },
      {
        id: 'emp-active-3',
        name: 'Chitra',
        phone: '',
        role: 'collection',
        area: 'East',
        salaryType: 'monthly',
        salaryPaise: 900000,
        joiningDate: '2026-11-01',
        active: true,
      },
      {
        id: 'emp-inactive-no-entry',
        name: 'Former No Entry',
        phone: '',
        role: 'delivery',
        area: '',
        salaryType: 'monthly',
        salaryPaise: 800000,
        joiningDate: '2026-01-01',
        active: false,
      },
      {
        id: 'emp-inactive-with-entry',
        name: 'Former With History',
        phone: '',
        role: 'delivery',
        area: '',
        salaryType: 'monthly',
        salaryPaise: 800000,
        joiningDate: '2026-01-01',
        active: false,
      }
    );

    db.employeeSupplies.push(
      { id: 'es-1', date: TEST_LEDGER_DATE, employeeId: 'emp-active-1', publicationId: 'dinakaran', quantity: 40, updatedAt: '' },
      { id: 'es-2', date: TEST_LEDGER_DATE, employeeId: 'emp-active-2', publicationId: 'dinakaran', quantity: 20, updatedAt: '' },
      { id: 'es-3', date: TEST_LEDGER_DATE, employeeId: 'emp-inactive-with-entry', publicationId: 'dinakaran', quantity: 10, updatedAt: '' }
    );
    db.employeeReturns.push(
      { id: 'er-1', date: TEST_LEDGER_DATE, employeeId: 'emp-active-1', publicationId: 'dinakaran', quantity: 5, updatedAt: '' },
      { id: 'er-2', date: TEST_LEDGER_DATE, employeeId: 'emp-inactive-with-entry', publicationId: 'dinakaran', quantity: 2, updatedAt: '' }
    );

    const sheet = computeEmployeeSupplySheet(TEST_LEDGER_DATE, 'dinakaran', db)!;
    // Active employees + inactive employee with historical entry on this date; NO customers, NO inactive without entries
    expect(sheet.rows.map((r) => r.employee.id)).toEqual([
      'emp-active-1',
      'emp-active-2',
      'emp-active-3',
      'emp-inactive-with-entry',
    ]);
    expect(sheet.rows.some((r) => r.employee.id === 'neelakandan')).toBe(false);

    // Individual Sales = Supplied - Return
    expect(sheet.rows.find((r) => r.employee.id === 'emp-active-1')?.salesQty).toBe(35);
    expect(sheet.rows.find((r) => r.employee.id === 'emp-active-2')?.salesQty).toBe(20);
    expect(sheet.rows.find((r) => r.employee.id === 'emp-active-3')?.salesQty).toBe(0);
    expect(sheet.rows.find((r) => r.employee.id === 'emp-inactive-with-entry')?.salesQty).toBe(8);

    // Exact 5 summary rows: 3 employees with entries (Chitra has 0/0), Supplied 70, Return 7, Net 63, Sales Amount 63 * ₹8 = ₹504
    expect(sheet.totalEmployees).toBe(3);
    expect(sheet.totalSuppliedQty).toBe(70);
    expect(sheet.totalReturnQty).toBe(7);
    expect(sheet.netSuppliedBalanceQty).toBe(63);
    expect(sheet.salesAmountPaise).toBe(63 * 800);

    // Purchase screen auto-populates Supplied = 70 and auto-populates Balance = 7 from Returns
    const purchaseRow = computePurchaseRows(TEST_LEDGER_DATE, db).find(
      (r) => r.publication.id === 'dinakaran'
    )!;
    expect(purchaseRow.computedSuppliedQty).toBe(70);
    expect(purchaseRow.suppliedQty).toBe(70);
    expect(purchaseRow.computedBalanceQty).toBe(7);
    expect(purchaseRow.balanceQty).toBe(7);

    // Legacy customer supplies/returns and Cash Book stay untouched
    expect(JSON.stringify(db.supplies)).toBe(legacySuppliesBefore);
    expect(JSON.stringify(db.returns)).toBe(legacyReturnsBefore);
    expect(JSON.stringify(db.cashEntries)).toBe(cashEntriesBefore);
  });

  it('blocks Return > Supplied, negative numbers, and non-integers on Employee Supply Sheet', () => {
    expect(validateEmployeeSupplyRow({ suppliedQty: 10, returnQty: 4 })).toEqual({
      ok: true,
      salesQty: 6,
    });
    expect(validateEmployeeSupplyRow({ suppliedQty: 10, returnQty: 10 })).toEqual({
      ok: true,
      salesQty: 0,
    });
    const over = validateEmployeeSupplyRow({ suppliedQty: 10, returnQty: 12 });
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error).toContain('cannot exceed Supplied');

    expect(validateEmployeeSupplyRow({ suppliedQty: -1, returnQty: 0 }).ok).toBe(false);
    expect(validateEmployeeSupplyRow({ suppliedQty: 5, returnQty: -2 }).ok).toBe(false);
    expect(validateEmployeeSupplyRow({ suppliedQty: 5.5, returnQty: 1 }).ok).toBe(false);

    const db = createEmptyDatabase();
    db.publications.push({
      id: 'p1',
      nameTa: 'Paper',
      nameEn: 'Paper',
      shortName: 'P',
      sortOrder: 1,
      active: true,
      rateConfirmed: true,
    });
    db.employees.push({
      id: 'e1',
      name: 'Ravi',
      phone: '',
      role: 'delivery',
      area: '',
      salaryType: 'monthly',
      salaryPaise: 500000,
      joiningDate: '2026-12-01',
      active: true,
    });
    db.employeeSupplies.push({
      id: 'es1',
      date: '2026-12-01',
      employeeId: 'e1',
      publicationId: 'p1',
      quantity: 5,
      updatedAt: '',
    });
    db.employeeReturns.push({
      id: 'er1',
      date: '2026-12-01',
      employeeId: 'e1',
      publicationId: 'p1',
      quantity: 8,
      updatedAt: '',
    });
    const sheet = computeEmployeeSupplySheet('2026-12-01', 'p1', db)!;
    expect(sheet.rows[0].isInvalid).toBe(true);
    expect(sheet.rows[0].validationError).toContain('cannot exceed Supplied');
    expect(sheet.rows[0].salesQty).toBe(0);
  });
});

describe('Phase 6: Customers-only monthly billing, skip toggles & Dashboard overview', () => {
  it('excludes employees from billing, handles mid-month rate changes, skips (day & paper), extras (day 29-31), commission, and payments', () => {
    const db = createEmptyDatabase();
    db.publications.push(
      {
        id: 'pub-a',
        nameTa: 'Paper A',
        nameEn: 'Paper A',
        shortName: 'PA',
        sortOrder: 1,
        active: true,
        rateConfirmed: true,
      },
      {
        id: 'pub-b',
        nameTa: 'Paper B',
        nameEn: 'Paper B',
        shortName: 'PB',
        sortOrder: 2,
        active: true,
        rateConfirmed: true,
      }
    );
    // Paper A: ₹8 from Jan 1-15, ₹10 from Jan 16-31
    // Paper B: ₹5 all month
    db.rateRules.push(
      { id: 'r-a-1', publicationId: 'pub-a', effectiveFrom: '2026-01-01', weekday: null, purchaseRatePaise: 600, ratePaise: 800, isConfirmed: true },
      { id: 'r-a-2', publicationId: 'pub-a', effectiveFrom: '2026-01-16', weekday: null, purchaseRatePaise: 700, ratePaise: 1000, isConfirmed: true },
      { id: 'r-b-1', publicationId: 'pub-b', effectiveFrom: '2026-01-01', weekday: null, purchaseRatePaise: 400, ratePaise: 500, isConfirmed: true }
    );
    // Employee must NEVER appear in billing!
    db.employees.push({
      id: 'emp-1',
      name: 'Ravi Supplier',
      phone: '',
      role: 'delivery',
      area: 'North',
      salaryType: 'monthly',
      salaryPaise: 900000,
      joiningDate: '2026-01-01',
      active: true,
    });
    // Customer: Paper A × 1, Paper B × 2, 10% commission, opening ₹100 on 2026-01-01
    db.parties.push({
      id: 'cust-1',
      nameTa: 'Karthik',
      nameEn: 'Karthik',
      phone: '',
      area: 'Main',
      assignedEmployeeId: 'emp-1',
      isHome: false,
      isIndividualHouse: true,
      commissionBps: 1000, // 10%
      publicationCommissionBps: {},
      openingBalancePaise: 10000, // ₹100
      openingBalanceDate: '2026-01-01',
      defaultQty: { 'pub-a': 1, 'pub-b': 2 },
      sortOrder: 1,
      active: true,
    });

    // Skip modes:
    // - Whole day skip on 2026-01-10 (skips Paper A × 1 @ ₹8 + Paper B × 2 @ ₹5 = ₹18)
    // - Paper-only skip on 2026-01-20 for Paper A (skips Paper A × 1 @ ₹10 = ₹10)
    db.skippedDeliveries.push(
      { id: 'sk-1', date: '2026-01-10', partyId: 'cust-1', updatedAt: '' },
      { id: 'sk-2', date: '2026-01-20', partyId: 'cust-1', publicationId: 'pub-a', updatedAt: '' }
    );

    // Extras: monthly day 31 fee (₹50) + one-time discount (-₹20)
    db.extras.push(
      { id: 'ex-m31', name: 'Service Fee', amountPaise: 5000, type: 'income', target: 'bill', frequency: 'monthly', date: '2026-01-31', partyId: 'cust-1', active: true },
      { id: 'ex-disc', name: 'Promo Discount', amountPaise: 2000, type: 'expense', target: 'bill', frequency: 'one_time', date: '2026-01-25', partyId: 'cust-1', active: true }
    );

    // Payment in Jan: ₹200
    db.payments.push({
      id: 'pay-jan',
      date: '2026-01-28',
      partyId: 'cust-1',
      amountPaise: 20000,
      mode: 'upi',
      createdAt: '',
    });

    const allBills = computeAllMonthlyCustomerBills('2026-01', db);
    expect(allBills).toHaveLength(1);
    expect(allBills[0].party.id).toBe('cust-1');
    expect(allBills.some((b) => b.party.id === 'emp-1')).toBe(false);

    const jan = allBills[0];
    // Paper A: 14 days @ ₹8 (=112) + 15 days @ ₹10 (=150) = ₹262
    // Paper B: 30 days × 2 = 60 copies @ ₹5 = ₹300
    // Gross = ₹562 (56200), Commission 10% = ₹56.20 (5620)
    // Extras = +₹50 - ₹20 = +₹30 (3000)
    // Net Bill = 56200 - 5620 + 3000 = 53580 (₹535.80)
    // Previous = 10000 (₹100), Paid = 20000 (₹200) -> Closing = 43580 (₹435.80)
    expect(jan.lines).toHaveLength(3); // PA@8, PA@10, PB@5
    expect(jan.totalBilledCopies).toBe(14 + 15 + 60);
    expect(jan.totalSkippedCopies).toBe(1 + 2 + 1);
    expect(jan.skippedDeductionPaise).toBe(800 + 1000 + 1000); // ₹28
    expect(jan.grossPaise).toBe(56200);
    expect(jan.commissionPaise).toBe(5620);
    expect(jan.extrasTotalPaise).toBe(3000);
    expect(jan.netBillPaise).toBe(53580);
    expect(jan.previousBalancePaise).toBe(10000);
    expect(jan.paidPaise).toBe(20000);
    expect(jan.closingBalancePaise).toBe(43580);

    // February carries Jan closing (₹435.80) forward AND fires day-31 monthly extra on Feb 28!
    const feb = computeMonthlyCustomerBill(db.parties[0], '2026-02', db);
    expect(feb.previousBalancePaise).toBe(43580);
    expect(feb.extraLines.some((xl) => xl.date === '2026-02-28' && xl.extra.id === 'ex-m31')).toBe(true);
    // Feb: 28 * (1*10 + 2*5) = ₹560 gross, -10% comm (₹56), +₹50 monthly fee = ₹554 net bill
    expect(feb.netBillPaise).toBe(55400);
    expect(feb.closingBalancePaise).toBe(43580 + 55400);
  });

  it('computes the exact 6 Dashboard cards without double-counting Employee Supply Sheet amounts', () => {
    const db = createEmptyDatabase();
    db.publications.push({
      id: 'pub-a',
      nameTa: 'Dinakaran',
      nameEn: 'Dinakaran',
      shortName: 'DK',
      sortOrder: 1,
      active: true,
      rateConfirmed: true,
    });
    db.rateRules.push({
      id: 'r-a',
      publicationId: 'pub-a',
      effectiveFrom: '2026-12-01',
      weekday: null,
      purchaseRatePaise: 600,
      ratePaise: 800, // ₹8
      isConfirmed: true,
    });
    db.employees.push({
      id: 'emp-1',
      name: 'Ravi',
      phone: '',
      role: 'delivery',
      area: '',
      salaryType: 'monthly',
      salaryPaise: 500000,
      joiningDate: '2026-12-01',
      active: true,
    });
    // Employee Supply Sheet has 70 copies (₹560 display-only) — MUST NOT be double-counted!
    db.employeeSupplies.push({
      id: 'es-1',
      date: '2026-12-01',
      employeeId: 'emp-1',
      publicationId: 'pub-a',
      quantity: 70,
      updatedAt: '',
    });
    // Purchase on 2026-12-01: Received 80, Supplied 70 (auto), Balance 5 -> Direct Sales = 5 × ₹8 = ₹40
    db.purchases.push({
      id: 'pur-1',
      date: '2026-12-01',
      publicationId: 'pub-a',
      quantity: 80,
      suppliedOverride: null,
      balanceOverride: 5,
      updatedAt: '',
    });
    // Customer: 1 copy/day for Dec (31 × ₹8 = ₹248), opening ₹50, payment ₹100
    db.parties.push({
      id: 'cust-1',
      nameTa: 'Meena',
      nameEn: 'Meena',
      phone: '',
      area: 'East',
      isHome: false,
      isIndividualHouse: true,
      commissionBps: 0,
      publicationCommissionBps: {},
      openingBalancePaise: 5000,
      openingBalanceDate: '2026-12-01',
      defaultQty: { 'pub-a': 1 },
      sortOrder: 1,
      active: true,
    });
    db.payments.push({
      id: 'pay-1',
      date: '2026-12-10',
      partyId: 'cust-1',
      amountPaise: 10000,
      mode: 'cash',
      createdAt: '',
    });

    const ov = computeDashboardOverview('2026-12-01', db);
    expect(ov.purchaseReceivedMonthQty).toBe(80);
    expect(ov.purchaseReceivedDayQty).toBe(80);
    expect(ov.purchaseDirectSalesPaise).toBe(4000); // ₹40 (NOT ₹560 from employee sheet!)
    expect(ov.customerMonthlyBilledPaise).toBe(24800); // 31 × ₹8 = ₹248
    expect(ov.totalRevenuePaise).toBe(28800); // ₹40 + ₹248 = ₹288
    expect(ov.openingBalancePaise).toBe(5000); // ₹50
    expect(ov.totalPaise).toBe(33800); // ₹50 + ₹288 = ₹338
    expect(ov.currentCollectionPaise).toBe(10000); // ₹100
    expect(ov.closingBalancePaise).toBe(23800); // ₹338 - ₹100 = ₹238
  });
});

describe('Phase 7: Reports update, Stock/Masters removal & Staff permissions', () => {
  it('computes daily_supply (Employee Daily Supply Sheet) and publication_sales with zero double-counting', () => {
    const db = createEmptyDatabase();
    db.publications.push({
      id: 'pub-dk',
      nameTa: 'Dinakaran',
      nameEn: 'Dinakaran',
      shortName: 'DK',
      sortOrder: 1,
      active: true,
      rateConfirmed: true,
    });
    db.rateRules.push({
      id: 'r-dk',
      publicationId: 'pub-dk',
      effectiveFrom: '2026-12-01',
      weekday: null,
      purchaseRatePaise: 600,
      ratePaise: 800,
      isConfirmed: true,
    });
    db.employees.push(
      { id: 'emp-1', name: 'Arun', phone: '', role: 'delivery', area: '', salaryType: 'monthly', salaryPaise: 900000, joiningDate: '2026-12-01', active: true },
      { id: 'emp-2', name: 'Bala', phone: '', role: 'delivery', area: '', salaryType: 'monthly', salaryPaise: 900000, joiningDate: '2026-12-01', active: true }
    );
    // Customer must NEVER appear in Employee Daily Supply Sheet report
    db.parties.push({
      id: 'cust-1',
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
    db.employeeSupplies.push(
      { id: 'es1', date: '2026-12-01', employeeId: 'emp-1', publicationId: 'pub-dk', quantity: 40, updatedAt: '' },
      { id: 'es2', date: '2026-12-01', employeeId: 'emp-2', publicationId: 'pub-dk', quantity: 30, updatedAt: '' }
    );
    db.employeeReturns.push(
      { id: 'er1', date: '2026-12-01', employeeId: 'emp-1', publicationId: 'pub-dk', quantity: 5, updatedAt: '' }
    );
    // Purchase: Received 80, Supplied 70 (auto), Balance 5 -> Purchase Direct Sales = 5 (₹40)
    db.purchases.push({
      id: 'pur-1',
      date: '2026-12-01',
      publicationId: 'pub-dk',
      quantity: 80,
      suppliedOverride: null,
      balanceOverride: 5,
      updatedAt: '',
    });

    const daily = computeEmployeeDailySupplyReport('2026-12-01', db);
    expect(daily.rows.map((r) => r.employee.id)).toEqual(['emp-1', 'emp-2']);
    expect(daily.totalSuppliedQty).toBe(70);
    expect(daily.totalReturnQty).toBe(5);
    expect(daily.totalSalesQty).toBe(65);
    expect(daily.totalNetQty).toBe(65);

    const pubSales = computePublicationSalesRange('2026-12-01', '2026-12-31', db);
    expect(pubSales).toHaveLength(1);
    expect(pubSales[0].receivedQty).toBe(80);
    expect(pubSales[0].purchaseDirectSalesQty).toBe(5);
    expect(pubSales[0].purchaseDirectSalesPaise).toBe(4000); // ₹40
    expect(pubSales[0].employeeSupplySalesQty).toBe(65);
    expect(pubSales[0].totalSoldQty).toBe(70); // 5 direct + 65 employee net = 70 (zero double-counting!)
  });

  it('enforces final Staff permission matrix and removes stock & masters from active screens', () => {
    const activeScreens = [...STAFF_ALLOWED_SCREENS, ...OWNER_ONLY_SCREENS];
    expect(activeScreens).not.toContain('stock');
    expect(activeScreens).not.toContain('masters');
    expect(activeScreens).not.toContain('supply');

    // Allowed for Staff
    for (const s of ['dashboard', 'purchase', 'customers', 'parties', 'returns', 'bills', 'cashbook'] as const) {
      expect(canAccessScreen('staff', s)).toBe(true);
      expect(canAccessScreen('owner', s)).toBe(true);
    }

    // Blocked for Staff
    for (const s of ['employees', 'reports', 'setup', 'backup'] as const) {
      expect(canAccessScreen('staff', s)).toBe(false);
      expect(canAccessScreen('owner', s)).toBe(true);
    }

    // Unauthenticated blocked everywhere
    expect(canAccessScreen(undefined, 'dashboard')).toBe(false);

    // Owner-only action guards
    expect(canEditNewspapersOrRates('staff')).toBe(false);
    expect(canEditNewspapersOrRates('owner')).toBe(true);
    expect(canDeleteCustomerRole('staff')).toBe(false);
    expect(canDeleteCustomerRole('owner')).toBe(true);
    expect(canManageEmployees('staff')).toBe(false);
    expect(canManageEmployees('owner')).toBe(true);
    expect(canAccessScreen('staff', 'parties')).toBe(true);
    expect(canAccessScreen('staff', 'returns')).toBe(true);
  });
});

describe('Schema v6 Upgrade: Location Match, Bulk Parties, Returns, Monthly Rollover & Purchase->CashBook Sync', () => {
  function setupAgencyFixture() {
    const db = createEmptyDatabase();
    db.setupCompleted = true;
    db.publications.push(
      {
        id: 'pub-dt',
        nameTa: 'Dinathanthi',
        nameEn: 'Dinathanthi',
        shortName: 'DT',
        sortOrder: 1,
        active: true,
        rateConfirmed: true,
      },
      {
        id: 'pub-dm',
        nameTa: 'Dinamalar',
        nameEn: 'Dinamalar',
        shortName: 'DM',
        sortOrder: 2,
        active: true,
        rateConfirmed: true,
      }
    );
    db.rateRules.push(
      {
        id: 'r-dt',
        publicationId: 'pub-dt',
        effectiveFrom: '2026-01-01',
        weekday: null,
        purchaseRatePaise: 600,
        ratePaise: 800, // ₹8
        isConfirmed: true,
      },
      {
        id: 'r-dm',
        publicationId: 'pub-dm',
        effectiveFrom: '2026-01-01',
        weekday: null,
        purchaseRatePaise: 700,
        ratePaise: 1000, // ₹10
        isConfirmed: true,
      }
    );
    db.employees.push({
      id: 'emp-rudra',
      name: 'Rudramoorthy',
      phone: '9999999999',
      role: 'delivery',
      area: 'Thirunagar, ByePass',
      salaryType: 'monthly',
      salaryPaise: 1200000,
      joiningDate: '2026-01-01',
      active: true,
    });
    db.parties.push(
      {
        id: 'cust-1',
        nameTa: 'Senthil',
        nameEn: 'Senthil',
        phone: '9000011111',
        area: 'Thirunagar',
        // Notice: no explicit assignedEmployeeId -> auto-matched via "Thirunagar"!
        billingType: 'monthly',
        isHome: false,
        isIndividualHouse: true,
        commissionBps: 0,
        publicationCommissionBps: {},
        openingBalancePaise: 0,
        openingBalanceDate: '2026-01-01',
        defaultQty: { 'pub-dt': 1, 'pub-dm': 1 },
        sortOrder: 1,
        active: true,
      },
      {
        id: 'cust-2',
        nameTa: 'Meena',
        nameEn: 'Meena',
        phone: '9000022222',
        area: 'Anna Nagar',
        assignedEmployeeId: 'emp-rudra',
        billingType: 'weekly',
        isHome: false,
        isIndividualHouse: true,
        commissionBps: 0,
        publicationCommissionBps: {},
        openingBalancePaise: 0,
        openingBalanceDate: '2026-01-01',
        defaultQty: { 'pub-dt': 2 },
        sortOrder: 2,
        active: true,
      }
    );
    return db;
  }

  it('auto-matches customers by employee location, segregates by newspaper, and supports individual bill generation', () => {
    const db = setupAgencyFixture();
    const matchedEmp = resolveAssignedEmployee(db.parties[0], db.employees);
    expect(matchedEmp?.id).toBe('emp-rudra');

    const view = matchCustomersForEmployee(db.employees[0], '2026-02', db);
    expect(view.totalCustomers).toBe(2);
    expect(view.groups.map((g) => g.publicationName)).toEqual(['Dinathanthi', 'Dinamalar']);
    // Dinathanthi has both Senthil (auto-matched by Thirunagar) and Meena (explicit)
    expect(view.groups[0].customers).toHaveLength(2);
    expect(view.groups[0].customers.find((c) => c.customer.id === 'cust-1')?.matchedBy).toBe('location');
    expect(view.groups[0].customers.find((c) => c.customer.id === 'cust-2')?.billingFrequency).toBe('weekly');
    // Dinamalar has only Senthil
    expect(view.groups[1].customers).toHaveLength(1);

    const dirStats = computeEmployeeDirectoryStats('2026-02-01', db);
    expect(dirStats[0].locations).toEqual(['Thirunagar', 'ByePass']);
    expect(dirStats[0].customerCount).toBe(2);
  });

  it('handles monthly billing (28/29/30/31 days), editable service charge, PAID->employee sync, and unpaid ROLLED_OVER without double-counting', () => {
    const db = setupAgencyFixture();
    db.parties = db.parties.map((p) => ({ ...p, openingBalanceDate: '2028-02-01' }));
    // Month 1 = February 2028 (leap year = 29 days) for cust-1 (₹8 + ₹10 = ₹18/day -> ₹522 = 52,200 paise)
    const m1 = buildOrRolloverMonthlyBills({
      monthISO: '2028-02',
      db,
      nowISO: '2028-02-01T08:00:00Z',
    });
    expect(m1.createdCount).toBe(2);
    db.monthlyBills = m1.monthlyBills;

    const c1Feb = db.monthlyBills.find((b) => b.customerId === 'cust-1' && b.monthISO === '2028-02')!;
    expect(c1Feb.daysInMonth).toBe(29);
    expect(c1Feb.status).toBe('PENDING');
    expect(c1Feb.paperTotalPaise).toBe(29 * (800 + 1000)); // 52,200 paise

    // Edit Service Charge (+₹30 = 3000 paise) -> immediate recalculation
    const editedFeb = recalculateMonthlyBillRecord(c1Feb, { serviceChargePaise: 3000 });
    expect(editedFeb.currentMonthChargePaise).toBe(52200 + 3000);
    expect(editedFeb.totalAmountDuePaise).toBe(55200);
    expect(editedFeb.balanceDuePaise).toBe(55200);
    db.monthlyBills = db.monthlyBills.map((b) => (b.id === editedFeb.id ? editedFeb : b));

    // Mark Meena (cust-2) PAID -> closes bill as PAID and reflects in Rudramoorthy's collection summary
    const c2Feb = db.monthlyBills.find((b) => b.customerId === 'cust-2' && b.monthISO === '2028-02')!;
    expect(c2Feb.paperTotalPaise).toBe(29 * 2 * 800); // 46,400 paise
    const paidC2 = recalculateMonthlyBillRecord(c2Feb, {
      paidAmountPaise: c2Feb.totalAmountDuePaise,
      status: 'PAID',
      paidAt: '2028-02-28T10:00:00Z',
      collectedByEmployeeId: 'emp-rudra',
    });
    db.monthlyBills = db.monthlyBills.map((b) => (b.id === paidC2.id ? paidC2 : b));

    const collections = computeEmployeeCollections('2028-02-01', '2028-02-29', db);
    expect(collections.find((c) => c.employeeId === 'emp-rudra')?.totalPaise).toBe(46400);

    // Month 2 = March 2028 (31 days): cust-1's unpaid ₹552 rolls over & Month 1 bill marks ROLLED_OVER!
    const m2 = buildOrRolloverMonthlyBills({
      monthISO: '2028-03',
      db,
      nowISO: '2028-03-01T08:00:00Z',
    });
    expect(m2.rolledOverCount).toBe(1);
    db.monthlyBills = m2.monthlyBills;

    const febAfterRoll = db.monthlyBills.find((b) => b.customerId === 'cust-1' && b.monthISO === '2028-02')!;
    const marC1 = db.monthlyBills.find((b) => b.customerId === 'cust-1' && b.monthISO === '2028-03')!;
    expect(febAfterRoll.status).toBe('ROLLED_OVER');
    expect(marC1.daysInMonth).toBe(31);
    expect(marC1.previousUnpaidCarryOverPaise).toBe(55200);
    expect(marC1.rolledOverFromMonth).toBe('2028-02');
    expect(marC1.totalAmountDuePaise).toBe(31 * 1800 + 55200);

    const lastStatus = getCustomerLastMonthPaymentStatus(db.parties[0], '2028-03', db);
    expect(lastStatus.status).toBe('Unpaid');
    expect(lastStatus.rolledOverLabel).toBe('2028-02 Unpaid');

    // Unified Single Source of Truth across Dashboard and Profit: March revenue = March current charges ONLY (no double-counting Feb carryover!)
    const marOverview = computeDashboardOverview('2028-03-15', db);
    const marProfit = computeProfitSummary('2028-03-01', '2028-03-31', db);
    const expectedMarCustomerCharges = 31 * 1800 + 31 * 2 * 800; // Senthil + Meena March charges
    expect(marOverview.customerMonthlyBilledPaise).toBe(expectedMarCustomerCharges);
    expect(marProfit.customerMonthlyBilledPaise).toBe(expectedMarCustomerCharges);
    expect(marOverview.openingBalancePaise).toBe(55200); // Only unpaid arrears carried forward
  });

  it('tracks bulk Commission Parties (no salary), integrates standalone Returns, compares Employee Actual vs Fixed Sales, and auto-syncs Purchase->CashBook in place with continuous daily Opening Balance', () => {
    const db = setupAgencyFixture();

    // 1. Supply Sheet Actual vs Fixed Sales Amount comparison
    db.employeeSupplies.push({
      id: 'es-1',
      date: '2026-12-01',
      employeeId: 'emp-rudra',
      publicationId: 'pub-dt',
      quantity: 70,
      updatedAt: '',
    });
    db.employeeReturns.push({
      id: 'er-1',
      date: '2026-12-01',
      employeeId: 'emp-rudra',
      publicationId: 'pub-dt',
      quantity: 5,
      updatedAt: '',
    });
    // Sales = 65 copies × ₹8 = ₹520 (52,000 paise); employee handed over ₹500 (50,000 paise) -> −₹20 shortfall
    db.employeeSalesLogs.push({
      id: 'esales-1',
      date: '2026-12-01',
      employeeId: 'emp-rudra',
      publicationId: 'pub-dt',
      actualSalesPaise: 50000,
      updatedAt: '',
    });
    const cmp = computeEmployeeSupplySalesComparison('2026-12-01', 'pub-dt', db);
    expect(cmp.totalFixedSalesPaise).toBe(52000);
    expect(cmp.totalActualSalesPaise).toBe(50000);
    expect(cmp.totalPendingAmountPaise).toBe(2000); // Auto Expected ₹520 − Actual ₹500 = ₹20 Pending
    expect(cmp.totalDifferencePaise).toBe(-2000);

    // Moving to next day (2026-12-02): Monday's ₹20 Pending automatically carries forward!
    const nextDayCmp = computeEmployeeSupplySalesComparison('2026-12-02', 'pub-dt', db);
    expect(nextDayCmp.byEmployeeId['emp-rudra'].prevPendingAmountPaise).toBe(2000);
    expect(nextDayCmp.byEmployeeId['emp-rudra'].pendingAmountPaise).toBe(2000);
    expect(nextDayCmp.totalPendingAmountPaise).toBe(2000);

    // Paying ₹20 on next day settles carried Pending to ₹0
    db.employeeSalesLogs.push({
      id: 'esales-day2',
      date: '2026-12-02',
      employeeId: 'emp-rudra',
      publicationId: 'pub-dt',
      actualSalesPaise: 2000,
      updatedAt: '',
    });
    const settledDay2 = computeEmployeeSupplySalesComparison('2026-12-02', 'pub-dt', db);
    expect(settledDay2.byEmployeeId['emp-rudra'].pendingAmountPaise).toBe(0);
    db.employeeSalesLogs = db.employeeSalesLogs.filter((l) => l.id !== 'esales-day2');

    // 2. Purchase Direct Sales -> Cash Book Income auto-sync (idempotent in-place update + continuous daily opening)
    db.settings.cashBookOpeningBalancePaise = 50000; // Base ₹500
    db.purchases.push({
      id: 'pur-1',
      date: '2026-12-01',
      publicationId: 'pub-dt',
      quantity: 80, // Auto supplied = 70 -> Direct Sales = 10 × ₹8 = ₹80 (8,000 paise)
      suppliedOverride: null,
      balanceOverride: 0,
      updatedAt: '',
    });
    const sync1 = reconcilePurchaseSalesCashEntry('2026-12-01', db, '2026-12-01T08:00:00Z');
    expect(sync1.changed).toBe(true);
    db.cashEntries = sync1.cashEntries;
    expect(db.cashEntries).toHaveLength(1);
    expect(db.cashEntries[0].amountPaise).toBe(8000);
    expect(db.cashEntries[0].source).toBe('purchase_sales');

    // Update Purchase Balance = 5 -> Direct Sales becomes 5 × ₹8 = ₹40 (4,000 paise) updating SAME entry in place (no duplicate!)
    db.purchases[0] = { ...db.purchases[0], balanceOverride: 5 };
    const sync2 = reconcilePurchaseSalesCashEntry('2026-12-01', db, '2026-12-01T09:00:00Z');
    expect(sync2.changed).toBe(true);
    db.cashEntries = sync2.cashEntries;
    expect(db.cashEntries).toHaveLength(1);
    expect(db.cashEntries[0].amountPaise).toBe(4000);

    // Manual Cash Book free-text expense on Day 1: ₹10 Tea -> Day 1 Closing = ₹500 + ₹40 - ₹10 = ₹530 -> Day 2 Auto Opening = ₹530!
    db.cashEntries.push({
      id: 'cb-tea',
      date: '2026-12-01',
      type: 'expense',
      headId: '',
      headName: 'Office Tea',
      source: 'manual',
      description: 'Evening tea',
      amountPaise: 1000,
      createdAt: '2026-12-01T17:00:00Z',
    });
    const day1Summary = computeCashBookSummary(
      db.cashEntries.filter((c) => c.date === '2026-12-01'),
      db.cashHeads,
      computeCashBookOpeningForDate('2026-12-01', db.settings.cashBookOpeningBalancePaise, db.cashEntries)
    );
    expect(day1Summary.closingBalancePaise).toBe(53000);
    expect(
      computeCashBookOpeningForDate('2026-12-02', db.settings.cashBookOpeningBalancePaise, db.cashEntries)
    ).toBe(53000);

    // 3. Dedicated Bulk Commission Party + Standalone Return Logs
    db.commissionParties.push({
      id: 'cp-stall',
      name: 'Central Bus Stand Stall',
      phone: '9888877777',
      location: 'Bus Stand',
      commissionBps: 1000, // 10%
      openingBalancePaise: 0,
      openingBalanceDate: '2026-12-01',
      defaultQty: { 'pub-dt': 50 },
      active: true,
    });
    db.partySupplies.push({
      id: 'ps-1',
      date: '2026-12-01',
      partyId: 'cp-stall',
      publicationId: 'pub-dt',
      quantity: 50, // Gross ₹400, Comm 10% ₹40 -> Net ₹360
      updatedAt: '',
    });
    db.returnLogs.push({
      id: 'rlog-1',
      date: '2026-12-01',
      sourceType: 'party',
      sourceId: 'cp-stall',
      publicationId: 'pub-dt',
      quantity: 5, // Return credit net_after_commission: 5 × ₹8 × 90% = ₹36
      notes: 'Evening unsold',
      updatedAt: '',
    });
    db.partyPayments.push({
      id: 'ppay-1',
      date: '2026-12-01',
      partyId: 'cp-stall',
      amountPaise: 20000, // ₹200
      mode: 'cash',
      createdAt: '2026-12-01T18:00:00Z',
    });

    const cpSummary = computeCommissionPartySummary(
      db.commissionParties[0],
      '2026-12-01',
      '2026-12-31',
      db,
      '2026-12-01'
    );
    expect(cpSummary.dailySupplyQty).toBe(50);
    expect(cpSummary.totalReturnedQty).toBe(5);
    expect(cpSummary.grossPaise).toBe(40000);
    expect(cpSummary.commissionPaise).toBe(4000);
    expect(cpSummary.returnCreditPaise).toBe(3600);
    expect(cpSummary.netPayablePaise).toBe(32400); // ₹324
    expect(cpSummary.totalPaidPaise).toBe(20000);
    expect(cpSummary.pendingBalancePaise).toBe(12400); // ₹124
    expect(buildStandaloneReturnRows('2026-12-01', 'party', db)).toHaveLength(1);
    const allReturns = buildStandaloneReturnRows('2026-12-01', 'all', db);
    expect(allReturns).toHaveLength(2); // Party return + auto-synced Supply Sheet Employee return
    const syncedEmpRet = allReturns.find((r) => r.entry.sourceType === 'employee');
    expect(syncedEmpRet?.isFromSupplySheet).toBe(true);
    expect(syncedEmpRet?.entry.quantity).toBe(5);

    // 4. Paper-wise Purchase Bill & All-in-One Daily Summary Reports
    const pb = computePurchaseBillReport('2026-12-01', '2026-12-01', db);
    const dtPurchaseRow = pb.rows.find((r) => r.publication.id === 'pub-dt')!;
    expect(dtPurchaseRow.receivedQty).toBe(80);
    expect(dtPurchaseRow.unitPurchaseRatePaise).toBe(600); // ₹6 buy rate
    expect(dtPurchaseRow.purchaseBillAmountPaise).toBe(48000); // 80 × ₹6 = ₹480 purchase bill
    expect(pb.totalPurchaseBillAmountPaise).toBe(48000);

    const ds = computeDailySummaryReport('2026-12-01', db);
    expect(ds.purchaseBill.totalPurchaseBillAmountPaise).toBe(48000);
    expect(ds.totalSuppliedQty).toBe(70);
    expect(ds.totalActualSalesPaise).toBe(50000);
    expect(ds.totalPendingAmountPaise).toBe(2000);
    expect(ds.cashBook.openingBalancePaise).toBe(50000);
    expect(ds.cashBook.totalIncomePaise).toBe(4000);
    expect(ds.cashBook.totalExpensePaise).toBe(1000);
    expect(ds.cashBook.closingBalancePaise).toBe(53000);
    expect(ds.totalReturnedQty).toBe(10); // 5 party + 5 supply sheet employee

    // 5. Purchase Balance auto-fills from Supply Sheet Returns + Returns Screen (5 + 5 = 10; clearing override keeps auto)
    db.purchases[0] = { ...db.purchases[0], balanceOverride: null };
    const purWithAutoBalance = computePurchaseRows('2026-12-01', db)[0];
    expect(purWithAutoBalance.computedBalanceQty).toBe(10);
    expect(purWithAutoBalance.balanceQty).toBe(10);
    expect(purWithAutoBalance.isBalanceEdited).toBe(false);
    expect(purWithAutoBalance.salesQty).toBe(0); // 80 - 70 - 10 = 0
  });

  it('tracks Employee Pending Amount entries with Pending/Paid status and auto-removes from Pending when marked Paid', () => {
    const db = setupAgencyFixture();
    db.parties = []; // isolate shortfall calculation without monthly customer deduction

    // Day 1 shortfall on Dinathanthi (₹8/copy): Supplied 10 (₹80 expected), collected ₹50 -> ₹30 Pending
    db.employeeSupplies.push({
      id: 'es-1',
      date: '2026-12-01',
      employeeId: 'emp-rudra',
      publicationId: 'pub-dt',
      quantity: 10,
      updatedAt: '',
    });
    db.employeeSalesLogs.push({
      id: 'esale-1',
      date: '2026-12-01',
      employeeId: 'emp-rudra',
      publicationId: 'pub-dt',
      actualSalesPaise: 5000, // ₹50
      pendingAmountPaise: null,
      updatedAt: '',
    });
    // Separate manual Pending entry: ₹22 on Dinamalar
    db.employeeSalesLogs.push({
      id: 'esale-2',
      date: '2026-12-01',
      employeeId: 'emp-rudra',
      publicationId: 'pub-dm',
      actualSalesPaise: 0,
      pendingAmountPaise: 2200, // ₹22
      updatedAt: '',
    });

    const beforePaid = computeEmployeePendingLedger(db);
    expect(beforePaid.pendingRows).toHaveLength(2);
    expect(beforePaid.paidRows).toHaveLength(0);
    expect(beforePaid.totalPendingPaise).toBe(5200); // ₹30 + ₹22 = ₹52

    // Mark the Dinathanthi shortfall Paid (settling pendingAmountPaise = 0 & actualSalesPaise = expected)
    db.employeeSalesLogs[0] = {
      ...db.employeeSalesLogs[0],
      actualSalesPaise: 8000,
      pendingAmountPaise: 0,
    };

    const afterOnePaid = computeEmployeePendingLedger(db);
    expect(afterOnePaid.pendingRows).toHaveLength(1);
    expect(afterOnePaid.pendingRows[0].publication.id).toBe('pub-dm');
    expect(afterOnePaid.paidRows).toHaveLength(1);
    expect(afterOnePaid.paidRows[0].publication.id).toBe('pub-dt');
    expect(afterOnePaid.paidRows[0].status).toBe('paid');
    expect(afterOnePaid.paidRows[0].pendingPaise).toBe(0);
    expect(afterOnePaid.totalPendingPaise).toBe(2200);

    // Mark the manual Dinamalar entry Paid too -> automatically deleted from pendingRows
    db.employeeSalesLogs[1] = {
      ...db.employeeSalesLogs[1],
      actualSalesPaise: 2200,
      pendingAmountPaise: 0,
    };
    const afterAllPaid = computeEmployeePendingLedger(db);
    expect(afterAllPaid.pendingRows).toHaveLength(0);
    expect(afterAllPaid.paidRows).toHaveLength(2);
    expect(afterAllPaid.totalPendingPaise).toBe(0);
    expect(afterAllPaid.totalPaidPaise).toBe(10200); // ₹80 + ₹22 = ₹102

    // Day 2 comparison has ₹0 carryover for the paid Dinathanthi entry
    db.employeeSupplies.push({
      id: 'es-2',
      date: '2026-12-02',
      employeeId: 'emp-rudra',
      publicationId: 'pub-dt',
      quantity: 5,
      updatedAt: '',
    });
    const day2Cmp = computeEmployeeSupplySalesComparison('2026-12-02', 'pub-dt', db);
    expect(day2Cmp.byEmployeeId['emp-rudra'].prevPendingAmountPaise).toBe(0);
  });

  it('deducts monthly customer supply from Employee Supplied and computes Sales & Amount automatically', () => {
    const db = setupAgencyFixture();
    const emp = db.employees[0]; // Rudramoorthy, Thirunagar, ByePass

    // Monthly customer (25 Dinathanthi/day) — MUST be deducted from Employee Supplied
    db.parties.push({
      id: 'cust-mon',
      nameEn: 'Ravi Monthly',
      nameTa: 'Ravi Monthly',
      phone: '',
      area: 'Thirunagar',
      billingType: 'monthly',
      isHome: false,
      isIndividualHouse: true,
      commissionBps: 0,
      publicationCommissionBps: {},
      openingBalancePaise: 0,
      openingBalanceDate: '2026-01-01',
      defaultQty: { 'pub-dt': 25 },
      sortOrder: 1,
      active: true,
    });
    // Weekly customer (10 Dinathanthi/day) — NOT monthly, MUST NOT be deducted
    db.parties.push({
      id: 'cust-wk',
      nameEn: 'Mani Weekly',
      nameTa: 'Mani Weekly',
      phone: '',
      area: 'Thirunagar',
      billingType: 'weekly',
      isHome: false,
      isIndividualHouse: true,
      commissionBps: 0,
      publicationCommissionBps: {},
      openingBalancePaise: 0,
      openingBalanceDate: '2026-01-01',
      defaultQty: { 'pub-dt': 10 },
      sortOrder: 2,
      active: true,
    });

    // Supplied 60 copies of Dinathanthi (rate ₹8 = 800 paise), Paid ₹200 (20,000 paise)
    db.employeeSupplies.push({
      id: 'es-m1',
      date: '2026-12-01',
      employeeId: emp.id,
      publicationId: 'pub-dt',
      quantity: 60,
      updatedAt: '',
    });
    db.employeeSalesLogs.push({
      id: 'esl-m1',
      date: '2026-12-01',
      employeeId: emp.id,
      publicationId: 'pub-dt',
      actualSalesPaise: 20000, // ₹200
      pendingAmountPaise: null,
      updatedAt: '',
    });

    const b1 = computeEmployeeDailyBreakdown(emp, '2026-12-01', db);
    const dt1 = b1.rows.find((r) => r.publication.id === 'pub-dt')!;
    expect(dt1.suppliedQty).toBe(60);
    // setupAgencyFixture already includes 1 monthly customer (Senthil, 1 pub-dt/day) + 25 above = 26
    // Weekly customers (Meena & Mani Weekly) are NOT deducted!
    expect(dt1.monthlyQty).toBe(26);
    expect(dt1.monthlyCustomerCount).toBe(2);
    expect(dt1.returnQty).toBe(0);
    expect(dt1.salesQty).toBe(34); // 60 - 26 = 34
    expect(dt1.amountPaise).toBe(27200); // 34 × ₹8 = ₹272
    expect(dt1.paidPaise).toBe(20000);
    expect(dt1.pendingPaise).toBe(7200); // ₹272 - ₹200 = ₹72

    // Pending ledger uses the exact same monthly deduction formula
    const ledger = computeEmployeePendingLedger(db);
    expect(ledger.pendingRows).toHaveLength(1);
    expect(ledger.pendingRows[0].monthlyQty).toBe(26);
    expect(ledger.pendingRows[0].salesQty).toBe(34);
    expect(ledger.pendingRows[0].expectedSalesPaise).toBe(27200);
    expect(ledger.pendingRows[0].pendingPaise).toBe(7200);

    // Optional Return of 5 reduces Sales further: 60 - 26 - 5 = 29, Amount = 29 × ₹8 = ₹232
    db.employeeReturns.push({
      id: 'er-m1',
      date: '2026-12-01',
      employeeId: emp.id,
      publicationId: 'pub-dt',
      quantity: 5,
      updatedAt: '',
    });
    const b1WithRet = computeEmployeeDailyBreakdown(emp, '2026-12-01', db);
    const dt1Ret = b1WithRet.rows.find((r) => r.publication.id === 'pub-dt')!;
    expect(dt1Ret.salesQty).toBe(29);
    expect(dt1Ret.amountPaise).toBe(23200); // 29 × ₹8 = ₹232
    expect(dt1Ret.pendingPaise).toBe(3200); // ₹232 - ₹200 = ₹32

    // Skipped monthly customer (cust-mon) on 2026-12-02 -> only Senthil's 1 copy remains
    db.skippedDeliveries.push({
      id: 'sk-m2',
      date: '2026-12-02',
      partyId: 'cust-mon',
      updatedAt: '',
    });
    db.employeeSupplies.push({
      id: 'es-m2',
      date: '2026-12-02',
      employeeId: emp.id,
      publicationId: 'pub-dt',
      quantity: 40,
      updatedAt: '',
    });
    const b2 = computeEmployeeDailyBreakdown(emp, '2026-12-02', db);
    const dt2 = b2.rows.find((r) => r.publication.id === 'pub-dt')!;
    expect(dt2.monthlyQty).toBe(1);
    expect(dt2.salesQty).toBe(39);
    expect(dt2.amountPaise).toBe(31200); // 39 × ₹8 = ₹312
  });
});
