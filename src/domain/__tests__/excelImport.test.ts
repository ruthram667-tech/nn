import { describe, expect, it } from 'vitest';
import {
  buildCustomerTemplateRows,
  canDeleteCustomer,
  createCustomerWorkbookBuffer,
  parseCustomerWorkbook,
} from '../customerImport';
import { deduplicateDatabase } from '../deduplicate';
import { createEmptyDatabase } from '../seed';
import type { LedgerDatabase } from '../types';

function makeBaseDb(): LedgerDatabase {
  const db = createEmptyDatabase();
  db.publications.push(
    {
      id: 'pub-dina',
      nameTa: 'தினகரன்',
      nameEn: 'Dinakaran',
      shortName: 'DK',
      sortOrder: 1,
      active: true,
      rateConfirmed: true,
    },
    {
      id: 'pub-malar',
      nameTa: 'தினமலர்',
      nameEn: 'Dinamalar',
      shortName: 'DM',
      sortOrder: 2,
      active: true,
      rateConfirmed: true,
    },
    {
      id: 'pub-hindu',
      nameTa: 'The Hindu',
      nameEn: 'The Hindu',
      shortName: 'TH',
      sortOrder: 3,
      active: true,
      rateConfirmed: true,
    }
  );
  db.employees.push(
    {
      id: 'emp-ravi',
      name: 'Ravi',
      phone: '9000011111',
      role: 'delivery',
      area: 'North',
      salaryType: 'monthly',
      salaryPaise: 900000,
      joiningDate: '2026-11-01',
      active: true,
    },
    {
      id: 'emp-kumar',
      name: 'Kumar',
      phone: '9000022222',
      role: 'delivery',
      area: 'South',
      salaryType: 'monthly',
      salaryPaise: 900000,
      joiningDate: '2026-11-01',
      active: true,
    }
  );
  return db;
}

describe('Phase 5: Customers Excel import, aliases, safe delete & permissions', () => {
  it('parses a valid .xlsx template workbook with multi-paper comma cells and multi-row grouping', () => {
    const db = makeBaseDb();
    const buf = createCustomerWorkbookBuffer(buildCustomerTemplateRows(db));
    const preview = parseCustomerWorkbook(buf, db, '2026-12-01');

    expect(preview.headerErrors).toEqual([]);
    expect(preview.errors).toEqual([]);
    expect(preview.duplicates).toEqual([]);
    expect(preview.ready).toHaveLength(2);

    const karthik = preview.ready.find((r) => r.party.nameEn === 'Karthik Kumar')!;
    expect(karthik.party.defaultQty).toEqual({ 'pub-dina': 1, 'pub-malar': 1 });
    expect(karthik.party.area).toBe('North Street');
    expect(karthik.party.assignedEmployeeId).toBe('emp-ravi');

    const lakshmi = preview.ready.find((r) => r.party.nameEn === 'Lakshmi Stores')!;
    expect(lakshmi.rowNumbers).toEqual([3, 4]);
    expect(lakshmi.party.defaultQty).toEqual({ 'pub-dina': 1, 'pub-malar': 1 });
  });

  it('supports case-insensitive header aliases (Customer Name, Newspapers, Area/Address, Delivery Boy)', () => {
    const db = makeBaseDb();
    const rows = [
      ['  customer name ', 'NEWSPAPERS', 'Address', 'Delivery Boy'],
      ['Meena', 'dinakaran; the hindu', 'West Colony', 'kumar'],
    ];
    const preview = parseCustomerWorkbook(createCustomerWorkbookBuffer(rows), db, '2026-12-01');
    expect(preview.headerErrors).toEqual([]);
    expect(preview.errors).toEqual([]);
    expect(preview.ready).toHaveLength(1);
    expect(preview.ready[0].party.area).toBe('West Colony');
    expect(preview.ready[0].party.assignedEmployeeId).toBe('emp-kumar');
    expect(preview.ready[0].party.defaultQty).toEqual({ 'pub-dina': 1, 'pub-hindu': 1 });

    // Also accepts "Area" alias and reports missing required headers clearly
    const aliasRows = [
      ['Party', 'Paper', 'Area', 'Staff'],
      ['Suresh', 'DM', 'Market', 'Ravi'],
    ];
    const aliasPreview = parseCustomerWorkbook(
      createCustomerWorkbookBuffer(aliasRows),
      db,
      '2026-12-01'
    );
    expect(aliasPreview.ready).toHaveLength(1);
    expect(aliasPreview.ready[0].party.defaultQty).toEqual({ 'pub-malar': 1 });

    const badHeaders = parseCustomerWorkbook(
      createCustomerWorkbookBuffer([['Foo', 'Bar']]),
      db,
      '2026-12-01'
    );
    expect(badHeaders.headerErrors.length).toBeGreaterThanOrEqual(2);
  });

  it('skips existing duplicates by name+location while keeping same name in a different location', () => {
    const db = makeBaseDb();
    db.parties.push({
      id: 'existing-1',
      nameTa: 'Arun',
      nameEn: 'Arun',
      phone: '',
      area: 'North Street',
      isHome: false,
      isIndividualHouse: true,
      commissionBps: 0,
      publicationCommissionBps: {},
      openingBalancePaise: 0,
      openingBalanceDate: '2026-12-01',
      defaultQty: { 'pub-dina': 1 },
      sortOrder: 1,
      active: true,
    });

    const rows = [
      ['Name', 'Paper', 'Location', 'Supplier'],
      ['arun', 'Dinakaran', 'north street', 'Ravi'], // Duplicate!
      ['Arun', 'Dinakaran', 'South Street', 'Ravi'], // Different location -> Ready!
    ];
    const preview = parseCustomerWorkbook(createCustomerWorkbookBuffer(rows), db, '2026-12-01');
    expect(preview.duplicates).toHaveLength(1);
    expect(preview.duplicates[0].rowNumbers).toEqual([2]);
    expect(preview.ready).toHaveLength(1);
    expect(preview.ready[0].party.area).toBe('South Street');

    // Deduplication engine must ALSO keep both Aruns since their areas differ!
    const combinedDb = { ...db, parties: [...db.parties, preview.ready[0].party] };
    expect(deduplicateDatabase(combinedDb).db.parties).toHaveLength(2);
  });

  it('reports row-level validation errors without silently creating unknown newspapers or suppliers', () => {
    const db = makeBaseDb();
    const pubsBefore = db.publications.length;
    const empsBefore = db.employees.length;

    const rows = [
      ['Name', 'Paper', 'Location', 'Supplier'],
      ['', 'Dinakaran', 'East', 'Ravi'], // Row 2: missing name
      ['Selvam', '', 'East', 'Ravi'], // Row 3: missing paper
      ['Priya', 'Unknown Paper', 'East', 'Ravi'], // Row 4: unknown paper
      ['Mani', 'Dinakaran', 'East', 'Ghost Supplier'], // Row 5: unknown supplier
      ['Deepa', 'Dinakaran', 'East', 'Ravi'], // Row 6: supplier Ravi
      ['Deepa', 'Dinamalar', 'East', 'Kumar'], // Row 7: conflicting supplier Kumar
      ['Valid Cust', 'Dinakaran', 'Central', 'Ravi'], // Row 8: valid!
    ];
    const preview = parseCustomerWorkbook(createCustomerWorkbookBuffer(rows), db, '2026-12-01');

    expect(preview.ready).toHaveLength(1);
    expect(preview.ready[0].party.nameEn).toBe('Valid Cust');
    expect(preview.errors).toHaveLength(5);
    expect(preview.errors.map((e) => e.rowNumber)).toEqual([2, 3, 4, 5, 7]);
    expect(preview.errors[2].reason).toContain('Unknown newspaper');
    expect(preview.errors[3].reason).toContain('Unknown supplier');
    expect(preview.errors[4].reason).toContain('Conflicting supplier');

    // Never silently creates masters
    expect(db.publications).toHaveLength(pubsBefore);
    expect(db.employees).toHaveLength(empsBefore);
  });

  it('enforces Staff delete block and Owner safe-delete history guard', () => {
    const db = makeBaseDb();
    db.parties.push(
      {
        id: 'p-clean',
        nameTa: 'Clean Customer',
        nameEn: 'Clean Customer',
        phone: '',
        area: 'East',
        isHome: false,
        isIndividualHouse: true,
        commissionBps: 0,
        publicationCommissionBps: {},
        openingBalancePaise: 0,
        openingBalanceDate: '2026-12-01',
        defaultQty: {},
        sortOrder: 1,
        active: true,
      },
      {
        id: 'p-with-history',
        nameTa: 'History Customer',
        nameEn: 'History Customer',
        phone: '',
        area: 'West',
        isHome: false,
        isIndividualHouse: true,
        commissionBps: 0,
        publicationCommissionBps: {},
        openingBalancePaise: 0,
        openingBalanceDate: '2026-12-01',
        defaultQty: {},
        sortOrder: 2,
        active: true,
      }
    );
    db.payments.push({
      id: 'pay-1',
      date: '2026-12-01',
      partyId: 'p-with-history',
      amountPaise: 50000,
      mode: 'cash',
      createdAt: '',
    });

    // Staff cannot delete ANY customer (even with zero history)
    expect(canDeleteCustomer('staff', 'p-clean', db).ok).toBe(false);
    expect(canDeleteCustomer('staff', 'p-clean', db).error).toContain('Owner');

    // Owner can delete customer with zero history
    expect(canDeleteCustomer('owner', 'p-clean', db).ok).toBe(true);

    // Owner CANNOT delete customer with existing payment/supply/billing history
    const blocked = canDeleteCustomer('owner', 'p-with-history', db);
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toContain('Deactivate instead');
  });

  it('imports 2,000 rows from an .xlsx buffer cleanly into a single ready batch', () => {
    const db = makeBaseDb();
    const rows: Array<Array<string | number>> = [['Name', 'Paper', 'Location', 'Supplier']];
    for (let i = 1; i <= 2000; i++) {
      rows.push([
        `Customer ${i}`,
        i % 2 === 0 ? 'Dinakaran, Dinamalar' : 'Dinakaran',
        `Area ${(i % 25) + 1}`,
        i % 3 === 0 ? 'Kumar' : 'Ravi',
      ]);
    }
    const buf = createCustomerWorkbookBuffer(rows);
    const preview = parseCustomerWorkbook(buf, db, '2026-12-01');

    expect(preview.headerErrors).toEqual([]);
    expect(preview.errors).toEqual([]);
    expect(preview.duplicates).toEqual([]);
    expect(preview.totalDataRows).toBe(2000);
    expect(preview.ready).toHaveLength(2000);
    expect(preview.ready[1999].party.defaultQty).toEqual({ 'pub-dina': 1, 'pub-malar': 1 });
  });
});
