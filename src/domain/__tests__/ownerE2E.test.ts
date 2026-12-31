import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import {
  computeAllMonthlyCustomerBills,
  computeCashBookOpeningForDate,
  computeCashBookSummary,
  computeDashboardOverview,
  computeEmployeeCollections,
  computeEmployeeDailySupplyReport,
  computeEmployeeSupplySheet,
  computeExtrasSummary,
  computeMonthlyCustomerBill,
  computeProfitSummary,
  computePublicationSalesRange,
  computePurchaseRows,
  computeSalarySheet,
  validateEmployeeSupplyRow,
  validatePurchaseTally,
} from '../calculations';
import {
  buildCustomerTemplateRows,
  canDeleteCustomer,
  createCustomerWorkbookBuffer,
  parseCustomerWorkbook,
} from '../customerImport';
import { canAccessScreen, canDeleteCustomerRole, canEditNewspapersOrRates } from '../permissions';
import { createUserRecord, normalizeRecoveryCode, verifySecretPBKDF2 } from '../auth';
import { createEmptyDatabase } from '../seed';
import { deduplicateDatabase } from '../deduplicate';
import { createIndexedDbAdapter } from '../../db/indexedDb';
import { validateBackupPayload } from '../../db/storage';
import type { LedgerDatabase } from '../types';

function createMockStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
  };
}

describe('Owner End-to-End Agency Inventory Simulation ("Sri Murugan News Agency")', () => {
  it('runs a full realistic month across auth, masters, employees, customers, Excel, supply sheet, purchase, billing, cash book, dashboard, 12 reports, persistence & Staff RBAC', async () => {
    const TODAY = '2026-12-08'; // Tuesday
    const SUNDAY = '2026-12-06'; // Sunday
    const MONTH = '2026-12';
    const MONTH_START = '2026-12-01';
    const MONTH_END = '2026-12-31';

    // 1. Auth: Owner + Staff creation + recovery code verification
    const { user: owner, recoveryCode } = await createUserRecord({
      username: 'owner',
      displayName: 'Murugan',
      password: 'owner1234',
      role: 'owner',
      phone: '9840012345',
      withRecoveryCode: true,
    });
    const { user: staff } = await createUserRecord({
      username: 'staff1',
      displayName: 'Ravi Staff',
      password: 'staff1234',
      role: 'staff',
      phone: '9840099999',
      withRecoveryCode: false,
    });
    expect(await verifySecretPBKDF2('owner1234', owner.password)).toBe(true);
    expect(await verifySecretPBKDF2(normalizeRecoveryCode(recoveryCode!), owner.recovery!)).toBe(true);

    // 2. Setup Wizard: 3 Newspapers + dated rates + Sunday override on Dinamalar
    const db: LedgerDatabase = {
      ...createEmptyDatabase(),
      setupCompleted: true,
      users: [owner, staff],
      settings: {
        ...createEmptyDatabase().settings,
        agencyNameEn: 'Sri Murugan News Agency',
        agencyNameTa: 'Sri Murugan News Agency',
        ownerName: 'Murugan',
        phone: '9840012345',
        address: '12 Main Road, Madurai',
        cashBookOpeningBalancePaise: 200000, // ₹2,000 opening cash
      },
      publications: [
        { id: 'pub-dml', nameTa: 'Dinamalar', nameEn: 'Dinamalar', shortName: 'DML', sortOrder: 1, active: true, rateConfirmed: true },
        { id: 'pub-dnt', nameTa: 'Dinathanthi', nameEn: 'Dinathanthi', shortName: 'DNT', sortOrder: 2, active: true, rateConfirmed: true },
        { id: 'pub-th', nameTa: 'The Hindu', nameEn: 'The Hindu', shortName: 'TH', sortOrder: 3, active: true, rateConfirmed: true },
      ],
      rateRules: [
        { id: 'r-dml', publicationId: 'pub-dml', effectiveFrom: '2026-12-01', weekday: null, purchaseRatePaise: 550, ratePaise: 900, isConfirmed: true },
        { id: 'r-dml-sun', publicationId: 'pub-dml', effectiveFrom: '2026-12-01', weekday: 0, label: 'Sunday', purchaseRatePaise: 600, ratePaise: 1000, isConfirmed: true },
        { id: 'r-dnt', publicationId: 'pub-dnt', effectiveFrom: '2026-12-01', weekday: null, purchaseRatePaise: 500, ratePaise: 800, isConfirmed: true },
        { id: 'r-th', publicationId: 'pub-th', effectiveFrom: '2026-12-01', weekday: null, purchaseRatePaise: 550, ratePaise: 800, isConfirmed: true },
      ],
      // 3. Employees + Attendance + Advance
      employees: [
        { id: 'emp-karthik', name: 'Karthik', phone: '9840011111', role: 'delivery', area: 'North Route', salaryType: 'monthly', salaryPaise: 900000, joiningDate: '2026-01-01', active: true },
        { id: 'emp-suresh', name: 'Suresh', phone: '9840022222', role: 'collection', area: 'South Route', salaryType: 'monthly', salaryPaise: 800000, joiningDate: '2026-01-01', active: true },
      ],
      attendance: [
        { id: 'att-1', date: TODAY, employeeId: 'emp-karthik', status: 'present', updatedAt: `${TODAY}T06:00:00Z` },
        { id: 'att-2', date: TODAY, employeeId: 'emp-suresh', status: 'present', updatedAt: `${TODAY}T06:00:00Z` },
      ],
      salaryAdvances: [
        { id: 'adv-1', date: TODAY, employeeId: 'emp-karthik', amountPaise: 100000, note: 'Mid-month advance', createdAt: `${TODAY}T07:00:00Z` },
      ],
      // 4. Customers (assigned suppliers, multiple papers)
      parties: [
        {
          id: 'cust-ravi', nameTa: 'Ravi Tea Shop', nameEn: 'Ravi Tea Shop', phone: '9000000001', area: 'North Route',
          assignedEmployeeId: 'emp-karthik', isHome: false, isIndividualHouse: false, commissionBps: 0, publicationCommissionBps: {},
          openingBalancePaise: 50000, openingBalanceDate: MONTH_START, defaultQty: { 'pub-dml': 2, 'pub-dnt': 1 }, sortOrder: 1, active: true,
        },
        {
          id: 'cust-kumar', nameTa: 'Kumar Stores', nameEn: 'Kumar Stores', phone: '9000000002', area: 'South Route',
          assignedEmployeeId: 'emp-suresh', isHome: false, isIndividualHouse: false, commissionBps: 0, publicationCommissionBps: {},
          openingBalancePaise: 0, openingBalanceDate: MONTH_START, defaultQty: { 'pub-dml': 1, 'pub-th': 2 }, sortOrder: 2, active: true,
        },
        {
          id: 'cust-lakshmi', nameTa: 'Lakshmi Bakery', nameEn: 'Lakshmi Bakery', phone: '9000000003', area: 'North Route',
          assignedEmployeeId: 'emp-karthik', isHome: false, isIndividualHouse: false, commissionBps: 0, publicationCommissionBps: {},
          openingBalancePaise: 0, openingBalanceDate: MONTH_START, defaultQty: { 'pub-dnt': 3 }, sortOrder: 3, active: true,
        },
      ],
      // 5. Employee Supply Sheet (employees ONLY, zero customers)
      employeeSupplies: [
        { id: 'es-1', date: TODAY, employeeId: 'emp-karthik', publicationId: 'pub-dml', quantity: 40, updatedAt: `${TODAY}T06:00:00Z` },
        { id: 'es-2', date: TODAY, employeeId: 'emp-suresh', publicationId: 'pub-dml', quantity: 30, updatedAt: `${TODAY}T06:00:00Z` },
        { id: 'es-3', date: TODAY, employeeId: 'emp-karthik', publicationId: 'pub-dnt', quantity: 50, updatedAt: `${TODAY}T06:00:00Z` },
      ],
      employeeReturns: [
        { id: 'er-1', date: TODAY, employeeId: 'emp-karthik', publicationId: 'pub-dml', quantity: 5, updatedAt: `${TODAY}T09:00:00Z` },
        { id: 'er-2', date: TODAY, employeeId: 'emp-karthik', publicationId: 'pub-dnt', quantity: 2, updatedAt: `${TODAY}T09:00:00Z` },
      ],
      // 6. Purchase entries (Tuesday 80/auto70/bal5 -> Sales 5, Sunday override verified separately)
      purchases: [
        { id: 'pur-dml', date: TODAY, publicationId: 'pub-dml', quantity: 80, suppliedOverride: null, balanceOverride: 5, updatedAt: `${TODAY}T06:00:00Z` },
        { id: 'pur-dnt', date: TODAY, publicationId: 'pub-dnt', quantity: 60, suppliedOverride: null, balanceOverride: 2, updatedAt: `${TODAY}T06:00:00Z` },
        { id: 'pur-sun', date: SUNDAY, publicationId: 'pub-dml', quantity: 10, suppliedOverride: 0, balanceOverride: 0, updatedAt: `${SUNDAY}T06:00:00Z` },
      ],
      // 7. Skipped deliveries: paper-only skip on Ravi Tea Shop for Dinamalar on TODAY
      skippedDeliveries: [
        { id: 'sk-1', date: TODAY, partyId: 'cust-ravi', publicationId: 'pub-dml', note: 'No DML today', updatedAt: `${TODAY}T05:00:00Z` },
      ],
      // 8. Customer Payment
      payments: [
        { id: 'pay-1', date: TODAY, partyId: 'cust-ravi', amountPaise: 20000, mode: 'cash', note: 'Morning cash', createdAt: `${TODAY}T10:00:00Z` },
      ],
      // 9. Cash Book Income & Expense
      cashHeads: [
        { id: 'h-inc', nameTa: 'Counter Sales', nameEn: 'Counter Sales', category: 'collection', defaultType: 'income', active: true },
        { id: 'h-exp', nameTa: 'Fuel', nameEn: 'Fuel', category: 'expense', defaultType: 'expense', active: true },
      ],
      cashEntries: [
        { id: 'cb-1', date: TODAY, type: 'income', headId: 'h-inc', description: 'Counter cash', amountPaise: 50000, createdAt: `${TODAY}T10:00:00Z` },
        { id: 'cb-2', date: TODAY, type: 'expense', headId: 'h-exp', description: 'Delivery bike fuel', amountPaise: 18000, createdAt: `${TODAY}T11:00:00Z` },
      ],
      // 10. Monthly extra fee on bill
      extras: [
        { id: 'ext-1', name: 'Delivery Fee', amountPaise: 5000, type: 'income', target: 'bill', frequency: 'monthly', date: MONTH_START, partyId: 'cust-ravi', active: true },
      ],
    };

    // --- Excel template & bulk import round-trip ---
    const templateRows = buildCustomerTemplateRows(db);
    const xlsxBuf = createCustomerWorkbookBuffer(templateRows);
    const importPreview = parseCustomerWorkbook(xlsxBuf, db, TODAY);
    expect(importPreview.headerErrors).toHaveLength(0);
    expect(importPreview.errors).toHaveLength(0);

    // --- Salary Sheet check ---
    const salaryRows = computeSalarySheet(MONTH, db);
    const karthikSalary = salaryRows.find((r) => r.employee.id === 'emp-karthik')!;
    expect(karthikSalary.baseSalaryPaise).toBe(900000);
    expect(karthikSalary.advancesPaise).toBe(100000);
    expect(karthikSalary.netPayablePaise).toBe(800000);

    // --- Supply Sheet check (Employees only, validation, 5 summary rows) ---
    expect(validateEmployeeSupplyRow({ suppliedQty: 40, returnQty: 45 }).ok).toBe(false);
    const dmlSheet = computeEmployeeSupplySheet(TODAY, 'pub-dml', db);
    expect(dmlSheet).not.toBeNull();
    expect(dmlSheet!.rows.map((r) => r.employee.name)).toEqual(['Karthik', 'Suresh']);
    expect(dmlSheet!.totalEmployees).toBe(2);
    expect(dmlSheet!.totalSuppliedQty).toBe(70);
    expect(dmlSheet!.totalReturnQty).toBe(5);
    expect(dmlSheet!.netSuppliedBalanceQty).toBe(65);
    expect(dmlSheet!.salesAmountPaise).toBe(65 * 900); // ₹585 display-only

    // --- Purchase tally check (80 / auto 70 / balance 5 -> Sales 5 = ₹45) + Sunday ₹10 rate ---
    expect(validatePurchaseTally({ receivedQty: 80, suppliedQty: 70, balanceQty: 15 }).ok).toBe(false);
    const tuePurchase = computePurchaseRows(TODAY, db);
    const dmlPurchase = tuePurchase.find((r) => r.publication.id === 'pub-dml')!;
    expect(dmlPurchase.suppliedQty).toBe(70);
    expect(dmlPurchase.salesQty).toBe(5);
    expect(dmlPurchase.salesAmountPaise).toBe(4500);
    const dntPurchase = tuePurchase.find((r) => r.publication.id === 'pub-dnt')!;
    expect(dntPurchase.suppliedQty).toBe(50);
    expect(dntPurchase.salesQty).toBe(8);
    expect(dntPurchase.salesAmountPaise).toBe(6400);
    const sunPurchase = computePurchaseRows(SUNDAY, db).find((r) => r.publication.id === 'pub-dml')!;
    expect(sunPurchase.ratePaise).toBe(1000);
    expect(sunPurchase.salesAmountPaise).toBe(10000); // 10 × ₹10 = ₹100

    // --- Customer Monthly Bill (paper skip deducted, payment applied, extras included) ---
    const ravi = db.parties.find((p) => p.id === 'cust-ravi')!;
    const raviBill = computeMonthlyCustomerBill(ravi, MONTH, db);
    expect(raviBill.previousBalancePaise).toBe(50000);
    expect(raviBill.paidPaise).toBe(20000);
    expect(raviBill.extrasTotalPaise).toBe(5000);
    // Dec 2026 has 31 days; 4 Sundays (6, 13, 20, 27) & 27 weekdays; Ravi skipped DML on Tue Dec 8!
    // So DML billed = 4×2×₹10 + (27×2 - 2)×₹9 = 80 + 468 = ₹548; DNT billed = 31×1×₹8 = ₹248
    const raviDmlLines = raviBill.lines.filter((l) => l.publication.id === 'pub-dml');
    expect(raviDmlLines.reduce((s, l) => s + l.billedCopies, 0)).toBe(60); // 4×2 Sun + 26×2 weekday (1 Tue skipped)
    expect(raviDmlLines.reduce((s, l) => s + l.netPaise, 0)).toBe(54800); // ₹80 Sun + ₹468 weekday
    expect(raviBill.netBillPaise).toBe(54800 + 24800 + 5000); // ₹846
    expect(raviBill.closingBalancePaise).toBe(50000 + raviBill.netBillPaise - 20000);

    // Zero employees appear in billing
    const allMonthlyBills = computeAllMonthlyCustomerBills(MONTH, db);
    expect(allMonthlyBills).toHaveLength(3);
    expect(allMonthlyBills.some((b) => b.party.id === 'emp-karthik')).toBe(false);

    // --- Cash Book check ---
    const openCash = computeCashBookOpeningForDate(MONTH_START, db.settings.cashBookOpeningBalancePaise, db.cashEntries);
    const cbSummary = computeCashBookSummary(db.cashEntries, db.cashHeads, openCash);
    expect(cbSummary.openingBalancePaise).toBe(200000);
    expect(cbSummary.totalIncomePaise).toBe(50000);
    expect(cbSummary.totalExpensePaise).toBe(18000);
    expect(cbSummary.closingBalancePaise).toBe(232000); // ₹2,320

    // --- Dashboard 6 cards check (zero NaN, zero Supply Sheet double-counting) ---
    const overview = computeDashboardOverview(TODAY, db);
    expect(overview.totalRevenuePaise).toBe(overview.purchaseDirectSalesPaise + overview.customerMonthlyBilledPaise);
    expect(overview.purchaseDirectSalesPaise).toBe(4500 + 6400 + 10000); // ₹209
    expect(overview.purchaseReceivedMonthQty).toBe(80 + 60 + 10);
    expect(overview.closingBalancePaise).toBe(overview.openingBalancePaise + overview.totalRevenuePaise - overview.currentCollectionPaise);
    expect(Number.isFinite(overview.totalPaise)).toBe(true);

    // --- Key Reports checks (no double-counting, no NaN) ---
    const dailySupply = computeEmployeeDailySupplyReport(TODAY, db);
    expect(dailySupply.rows).toHaveLength(2);
    expect(dailySupply.totalSuppliedQty).toBe(120); // 40+30+50
    expect(dailySupply.totalReturnQty).toBe(7); // 5+2

    const pubSales = computePublicationSalesRange(MONTH_START, MONTH_END, db);
    const dmlSales = pubSales.find((r) => r.publication.id === 'pub-dml')!;
    expect(dmlSales.purchaseDirectSalesQty).toBe(15); // Tue 5 + Sun 10
    expect(dmlSales.employeeSupplySalesQty).toBe(65); // 70 - 5
    expect(dmlSales.totalSoldQty).toBe(80);

    const empCol = computeEmployeeCollections(MONTH_START, MONTH_END, db);
    expect(empCol.find((e) => e.employeeId === 'emp-karthik')?.totalPaise).toBe(20000);

    const extrasSum = computeExtrasSummary(MONTH_START, MONTH_END, db);
    expect(extrasSum.items).toHaveLength(1);

    const profit = computeProfitSummary(MONTH_START, MONTH_END, db);
    expect(profit.purchaseDirectSalesPaise).toBe(20900);
    expect(profit.salesPaise).toBe(profit.purchaseDirectSalesPaise + profit.customerMonthlyBilledPaise);
    expect(Number.isFinite(profit.profitPaise)).toBe(true);

    // --- Deduplicate & Backup / IndexedDB persistence round-trip ---
    expect(deduplicateDatabase(db).totalRemoved).toBe(0);
    const adapter = createIndexedDbAdapter({
      dbName: `owner-e2e-${Date.now()}`,
      getIndexedDB: () => new IDBFactory(),
      getLocalStorage: () => createMockStorage(),
    });
    await adapter.loadDatabaseResult();
    expect((await adapter.saveDatabase(db)).ok).toBe(true);
    const reloaded = await adapter.loadDatabaseResult();
    expect(reloaded.ok).toBe(true);
    if (reloaded.ok) {
      expect(reloaded.db.parties).toHaveLength(3);
      expect(reloaded.db.purchases).toHaveLength(3);
      expect(reloaded.db.payments[0].amountPaise).toBe(20000);
    }
    const backupCheck = validateBackupPayload(JSON.parse(JSON.stringify({ data: db })));
    expect(backupCheck.ok).toBe(true);
    adapter.close();

    // --- Staff RBAC & Safe Delete guards ---
    expect(canAccessScreen('staff', 'dashboard')).toBe(true);
    expect(canAccessScreen('staff', 'purchase')).toBe(true);
    expect(canAccessScreen('staff', 'supply')).toBe(true);
    expect(canAccessScreen('staff', 'customers')).toBe(true);
    expect(canAccessScreen('staff', 'bills')).toBe(true);
    expect(canAccessScreen('staff', 'cashbook')).toBe(true);
    expect(canAccessScreen('staff', 'employees')).toBe(false);
    expect(canAccessScreen('staff', 'reports')).toBe(false);
    expect(canAccessScreen('staff', 'setup')).toBe(false);
    expect(canAccessScreen('staff', 'backup')).toBe(false);
    expect(canEditNewspapersOrRates('staff')).toBe(false);
    expect(canDeleteCustomerRole('staff')).toBe(false);
    expect(canDeleteCustomer('staff', 'cust-ravi', db).ok).toBe(false);
    expect(canDeleteCustomer('owner', 'cust-ravi', db).ok).toBe(false); // has payment/skip history
  });
});
