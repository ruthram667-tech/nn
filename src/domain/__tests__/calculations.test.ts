import { describe, expect, it } from 'vitest';
import {
  computeCashBookSummary,
  computePartyBill,
  computePartyStatement,
  computeStockSummary,
  resolveRateRule,
} from '../calculations';
import { bpsToPercentLabel, formatINR, mulBps, percentToBps, rupeesToPaise } from '../money';
import { LEDGER_SEED_DATE, createSeedDatabase } from '../seed';
import { runMigrations, validateBackupPayload } from '../../db/storage';

describe('Real Ledger Acceptance Tests (01-12-2026)', () => {
  it('matches supply, received, balance quantities, values, and ₹1,241 total exactly', () => {
    const db = createSeedDatabase();
    const summary = computeStockSummary(
      LEDGER_SEED_DATE,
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
    const db = createSeedDatabase();
    const neelakandan = db.parties.find((p) => p.id === 'neelakandan');
    expect(neelakandan).toBeDefined();

    const bill = computePartyBill(neelakandan!, LEDGER_SEED_DATE, db);
    expect(bill.grossPaise).toBe(177000); // 20*8 + 90*9 + 100*8 = 1770
    expect(bill.commissionPaise).toBe(17700); // 10% = 177
    expect(bill.netPaise).toBe(159300); // 1593
    expect(bill.previousBalancePaise).toBe(140200); // 1402
    expect(bill.totalDuePaise).toBe(299500); // 2995
    expect(bill.paidPaise).toBe(150000); // 1500
    expect(bill.newBalancePaise).toBe(149500); // 1495
    expect(formatINR(bill.newBalancePaise)).toBe('₹1,495');
  });

  it('marks News and Theekkathir rates as unconfirmed by default', () => {
    const db = createSeedDatabase();
    const newsRule = resolveRateRule('news', LEDGER_SEED_DATE, db.rateRules);
    const theekRule = resolveRateRule('theekkathir', LEDGER_SEED_DATE, db.rateRules);
    expect(newsRule.rule?.isConfirmed).toBe(false);
    expect(theekRule.rule?.isConfirmed).toBe(false);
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
    const db = createSeedDatabase();
    // 2026-12-06 is Sunday (0)
    db.rateRules.push({
      id: 'rate-dinamalar-sun',
      publicationId: 'dinamalar',
      effectiveFrom: '2026-12-01',
      weekday: 0,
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
    const db = createSeedDatabase();
    db.returns.push({
      id: 'ret-1',
      date: LEDGER_SEED_DATE,
      partyId: 'neelakandan',
      publicationId: 'dinakaran',
      quantity: 5,
      updatedAt: '2026-12-01T09:00:00Z',
    });
    const neel = db.parties.find((p) => p.id === 'neelakandan')!;

    // Default: credit_and_restock, credit basis net_after_commission
    db.settings.returnMode = 'credit_and_restock';
    db.settings.returnCreditBasis = 'net_after_commission';
    const stock1 = computeStockSummary(LEDGER_SEED_DATE, db.publications, db.purchases, db.supplies, db.returns, db.parties, db.rateRules, db.settings);
    const din1 = stock1.rows.find((r) => r.publication.id === 'dinakaran')!;
    expect(din1.balanceQty).toBe(17); // 90 - 78 + 5
    const bill1 = computePartyBill(neel, LEDGER_SEED_DATE, db);
    expect(bill1.returnCreditPaise).toBe(3600); // 5 * 8 * 0.9 = ₹36
    expect(bill1.netPaise).toBe(159300 - 3600);

    // credit_only: stock does not restock, bill still credits
    db.settings.returnMode = 'credit_only';
    db.settings.returnCreditBasis = 'gross_rate';
    const stock2 = computeStockSummary(LEDGER_SEED_DATE, db.publications, db.purchases, db.supplies, db.returns, db.parties, db.rateRules, db.settings);
    expect(stock2.rows.find((r) => r.publication.id === 'dinakaran')!.balanceQty).toBe(12);
    const bill2 = computePartyBill(neel, LEDGER_SEED_DATE, db);
    expect(bill2.returnCreditPaise).toBe(4000); // 5 * 8 = ₹40 gross

    // restock_only: stock restocks, bill does not credit
    db.settings.returnMode = 'restock_only';
    const stock3 = computeStockSummary(LEDGER_SEED_DATE, db.publications, db.purchases, db.supplies, db.returns, db.parties, db.rateRules, db.settings);
    expect(stock3.rows.find((r) => r.publication.id === 'dinakaran')!.balanceQty).toBe(17);
    const bill3 = computePartyBill(neel, LEDGER_SEED_DATE, db);
    expect(bill3.returnCreditPaise).toBe(0);
  });

  it('supports per-publication commission overrides when enabled', () => {
    const db = createSeedDatabase();
    const neel = db.parties.find((p) => p.id === 'neelakandan')!;
    neel.publicationCommissionBps = { dinamalar: 1500 }; // 15% on Malar

    db.settings.commissionScope = 'per_party';
    const perParty = computePartyBill(neel, LEDGER_SEED_DATE, db);
    expect(perParty.commissionPaise).toBe(17700); // 10% across all

    db.settings.commissionScope = 'per_party_publication';
    const perPub = computePartyBill(neel, LEDGER_SEED_DATE, db);
    // 20*8*0.10 (16) + 90*9*0.15 (121.50) + 100*8*0.10 (80) = ₹217.50
    expect(perPub.commissionPaise).toBe(21750);
  });

  it('rolls party running balance forward into statement & next day bill', () => {
    const db = createSeedDatabase();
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
    const db = createSeedDatabase();
    const summary = computeCashBookSummary(db.cashEntries, db.cashHeads, db.settings.cashBookOpeningBalancePaise);
    expect(summary.totalIncomePaise).toBe(150000);
    expect(summary.totalExpensePaise).toBe(33000);
    expect(summary.closingBalancePaise).toBe(500000 + 150000 - 33000);

    const validated = validateBackupPayload({ data: db });
    expect(validated.ok).toBe(true);
    const bad = validateBackupPayload({ foo: 'bar' });
    expect(bad.ok).toBe(false);
    const migrated = runMigrations(db);
    expect(migrated.schemaVersion).toBe(1);
  });
});
