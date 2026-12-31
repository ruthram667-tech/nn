import type {
  AgencySettings,
  BasisPoints,
  CashBookEntry,
  CashBookHead,
  CashBookSummary,
  DashboardOverview,
  DashboardSummary,
  Employee,
  EmployeeSupplySheetRow,
  EmployeeSupplySheetSummary,
  ExtraItem,
  LedgerDatabase,
  MonthlyCustomerBill,
  MonthlyCustomerBillExtraLine,
  MonthlyCustomerBillLine,
  Paise,
  Party,
  PartyBill,
  PartyBillExtraLine,
  PartyBillLine,
  PaymentEntry,
  ProfitSummary,
  Publication,
  PurchaseRow,
  RateRule,
  ReturnEntry,
  SalarySheetRow,
  SkippedDeliveryEntry,
  StockRow,
  StockSummary,
  SupplyEntry,
  WeekdayIndex,
} from './types';
import { lineTotalPaise, mulBps } from './money';

/** Parse YYYY-MM-DD safely in local timezone and return weekday index 0(Sun)..6(Sat). */
export function getWeekdayFromISO(dateStr: string): WeekdayIndex {
  const parts = dateStr.split('-').map((p) => parseInt(p, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return 0;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.getDay() as WeekdayIndex;
}

/** Shift a YYYY-MM-DD string by deltaDays without UTC timezone off-by-one bugs. */
export function shiftDateISO(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** Format YYYY-MM-DD as DD-MM-YYYY (familiar Tamil Nadu ledger date format). */
export function formatDateIN(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

/** Return real last calendar day of the month for a YYYY-MM-DD string (handles 28/29/30/31 days). */
export function getMonthEndISO(dateStr: string): string {
  const [y, m] = dateStr.split('-').map((n) => parseInt(n, 10));
  if (!y || !m) return dateStr;
  const lastDay = new Date(y, m, 0).getDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

/** Resolve active rate rule for a publication on a given date (weekday override wins over base). */
export function resolveRateRule(
  publicationId: string,
  date: string,
  rateRules: RateRule[]
): { rule: RateRule | null; isWeekdayOverride: boolean } {
  const weekday = getWeekdayFromISO(date);
  const eligible = rateRules.filter(
    (r) => r.publicationId === publicationId && r.effectiveFrom <= date
  );
  if (eligible.length === 0) return { rule: null, isWeekdayOverride: false };

  const byDateDesc = (a: RateRule, b: RateRule) => b.effectiveFrom.localeCompare(a.effectiveFrom);

  const weekdayMatches = eligible.filter((r) => r.weekday === weekday).sort(byDateDesc);
  const baseMatches = eligible.filter((r) => r.weekday === null).sort(byDateDesc);

  const bestWeekday = weekdayMatches[0] ?? null;
  const bestBase = baseMatches[0] ?? null;

  if (bestWeekday && (!bestBase || bestWeekday.effectiveFrom >= bestBase.effectiveFrom)) {
    return { rule: bestWeekday, isWeekdayOverride: true };
  }
  return { rule: bestBase ?? bestWeekday, isWeekdayOverride: false };
}

export function getEffectiveCommissionBps(
  party: Party,
  publicationId: string,
  settings: AgencySettings
): BasisPoints {
  if (settings.commissionScope === 'per_party_publication') {
    const override = party.publicationCommissionBps?.[publicationId];
    if (typeof override === 'number' && Number.isFinite(override)) {
      return override;
    }
  }
  return party.commissionBps || 0;
}

export function computeStockSummary(
  date: string,
  publications: Publication[],
  purchases: Array<{ date: string; publicationId: string; quantity: number }>,
  supplies: SupplyEntry[],
  returns: ReturnEntry[],
  parties: Party[],
  rateRules: RateRule[],
  settings: AgencySettings
): StockSummary {
  const activePubs = [...publications].sort((a, b) => a.sortOrder - b.sortOrder);
  const partyById = new Map(parties.map((p) => [p.id, p]));

  const rows: StockRow[] = activePubs.map((pub) => {
    const { rule, isWeekdayOverride } = resolveRateRule(pub.id, date, rateRules);
    const ratePaise = rule?.ratePaise ?? 0;
    const purchaseRatePaise = rule?.purchaseRatePaise ?? ratePaise;
    const isRateConfirmed = Boolean(pub.rateConfirmed && rule?.isConfirmed);

    const receivedQty = purchases
      .filter((p) => p.date === date && p.publicationId === pub.id)
      .reduce((sum, p) => sum + (p.quantity || 0), 0);

    let agentSuppliedQty = 0;
    let homeQty = 0;
    for (const s of supplies) {
      if (s.date !== date || s.publicationId !== pub.id) continue;
      const party = partyById.get(s.partyId);
      if (party?.isHome) {
        homeQty += s.quantity || 0;
      } else {
        agentSuppliedQty += s.quantity || 0;
      }
    }
    const effectiveSuppliedQty = settings.includeHomeInStock
      ? agentSuppliedQty + homeQty
      : agentSuppliedQty;

    const rawReturnsQty = returns
      .filter((r) => r.date === date && r.publicationId === pub.id)
      .reduce((sum, r) => sum + (r.quantity || 0), 0);

    const restockReturnsQty =
      settings.returnMode === 'credit_only' ? 0 : rawReturnsQty;

    const balanceQty = receivedQty - effectiveSuppliedQty + restockReturnsQty;
    const balanceValuePaise = lineTotalPaise(balanceQty, ratePaise);
    const salesValuePaise = lineTotalPaise(
      Math.max(0, effectiveSuppliedQty - (settings.returnMode === 'restock_only' ? 0 : rawReturnsQty)),
      ratePaise
    );

    return {
      publication: pub,
      purchaseRatePaise,
      ratePaise,
      rateRule: rule,
      isRateConfirmed,
      isWeekdayOverride,
      receivedQty,
      suppliedQty: effectiveSuppliedQty,
      homeQty,
      returnsQty: rawReturnsQty,
      balanceQty,
      balanceValuePaise,
      salesValuePaise,
      hasDiscrepancy: balanceQty < 0,
    };
  });

  return {
    date,
    rows,
    totalReceivedQty: rows.reduce((s, r) => s + r.receivedQty, 0),
    totalSuppliedQty: rows.reduce((s, r) => s + r.suppliedQty, 0),
    totalHomeQty: rows.reduce((s, r) => s + r.homeQty, 0),
    totalReturnsQty: rows.reduce((s, r) => s + r.returnsQty, 0),
    totalBalanceQty: rows.reduce((s, r) => s + r.balanceQty, 0),
    totalBalanceValuePaise: rows.reduce((s, r) => s + r.balanceValuePaise, 0),
    totalSalesValuePaise: rows.reduce((s, r) => s + r.salesValuePaise, 0),
  };
}

/**
 * Determine whether a bill-targeted Extra applies to `partyId` on `date`.
 * Monthly extras dated on day 29–31 apply on the last day of shorter months (min(day, lastDayOfMonth)).
 */
export function extraAppliesOnDate(extra: ExtraItem, partyId: string, date: string): boolean {
  if (!extra.active || extra.target !== 'bill') return false;
  if (extra.partyId && extra.partyId !== partyId) return false;
  if (extra.frequency === 'one_time') return extra.date === date;

  const dateMonth = date.slice(0, 7);
  const startMonth = extra.date.slice(0, 7);
  if (!dateMonth || !startMonth || dateMonth < startMonth) return false;

  const rawDay = parseInt(extra.date.slice(8, 10), 10) || 1;
  const effectiveDay = Math.min(rawDay, getDaysInMonth(dateMonth));
  const actualDay = parseInt(date.slice(8, 10), 10);
  return actualDay === effectiveDay;
}

/** Collect every date in [fromDate, toDate] (inclusive) on which any bill-targeted extra applies. */
export function collectExtraDatesInRange(
  party: Party,
  fromDate: string,
  toDate: string,
  extras: ExtraItem[]
): string[] {
  if (fromDate > toDate || extras.length === 0) return [];
  const result: string[] = [];
  const months = listMonthsInRange(fromDate, toDate);

  for (const ex of extras) {
    if (!ex.active || ex.target !== 'bill') continue;
    if (ex.partyId && ex.partyId !== party.id) continue;

    if (ex.frequency === 'one_time') {
      if (ex.date >= fromDate && ex.date <= toDate) result.push(ex.date);
      continue;
    }

    const startMonth = ex.date.slice(0, 7);
    const rawDay = parseInt(ex.date.slice(8, 10), 10) || 1;
    for (const month of months) {
      if (month < startMonth) continue;
      const effectiveDay = Math.min(rawDay, getDaysInMonth(month));
      const candidate = `${month}-${String(effectiveDay).padStart(2, '0')}`;
      if (candidate >= fromDate && candidate <= toDate) {
        result.push(candidate);
      }
    }
  }
  return result;
}

/**
 * Compute Cash Book opening cash for a date range [fromDate, ...],
 * including the configured base opening balance plus ALL earlier entries (date < fromDate).
 */
export function computeCashBookOpeningForDate(
  fromDate: string,
  baseOpeningPaise: Paise,
  entries: CashBookEntry[]
): Paise {
  let balance = Math.trunc(baseOpeningPaise || 0);
  for (const entry of entries) {
    if (entry.date < fromDate) {
      if (entry.type === 'income') balance += entry.amountPaise || 0;
      else balance -= entry.amountPaise || 0;
    }
  }
  return balance;
}

/**
 * Compute daily net charge for a party (gross - commission - return credit + extras).
 * Reused for both single-day billing and cumulative running balance calculations.
 */
export function computePartyBillForDate(
  party: Party,
  date: string,
  previousBalancePaise: Paise,
  publications: Publication[],
  supplies: SupplyEntry[],
  returns: ReturnEntry[],
  payments: PaymentEntry[],
  rateRules: RateRule[],
  settings: AgencySettings,
  extras: ExtraItem[] = []
): PartyBill {
  const sortedPubs = [...publications].sort((a, b) => a.sortOrder - b.sortOrder);
  const supplyByPub = new Map<string, number>();
  for (const s of supplies) {
    if (s.date === date && s.partyId === party.id) {
      supplyByPub.set(s.publicationId, (supplyByPub.get(s.publicationId) ?? 0) + (s.quantity || 0));
    }
  }
  const returnByPub = new Map<string, number>();
  for (const r of returns) {
    if (r.date === date && r.partyId === party.id) {
      returnByPub.set(r.publicationId, (returnByPub.get(r.publicationId) ?? 0) + (r.quantity || 0));
    }
  }

  const lines: PartyBillLine[] = sortedPubs.map((pub) => {
    const suppliedQty = supplyByPub.get(pub.id) ?? 0;
    const returnedQty = returnByPub.get(pub.id) ?? 0;
    const { rule } = resolveRateRule(pub.id, date, rateRules);
    const ratePaise = rule?.ratePaise ?? 0;
    const isRateConfirmed = Boolean(pub.rateConfirmed && rule?.isConfirmed);
    const commissionBps = getEffectiveCommissionBps(party, pub.id, settings);

    const grossPaise = lineTotalPaise(suppliedQty, ratePaise);
    const commissionPaise = mulBps(grossPaise, commissionBps);

    let returnCreditPaise = 0;
    if (settings.returnMode !== 'restock_only' && returnedQty > 0) {
      const returnGross = lineTotalPaise(returnedQty, ratePaise);
      if (settings.returnCreditBasis === 'net_after_commission') {
        returnCreditPaise = returnGross - mulBps(returnGross, commissionBps);
      } else {
        returnCreditPaise = returnGross;
      }
    }

    const netPaise = grossPaise - commissionPaise - returnCreditPaise;

    return {
      publication: pub,
      suppliedQty,
      returnedQty,
      ratePaise,
      isRateConfirmed,
      commissionBps,
      grossPaise,
      commissionPaise,
      returnCreditPaise,
      netPaise,
    };
  });

  const extraLines: PartyBillExtraLine[] = extras
    .filter((ex) => extraAppliesOnDate(ex, party.id, date))
    .map((extra) => ({
      extra,
      amountPaise: extra.type === 'income' ? extra.amountPaise : -extra.amountPaise,
    }));

  const extrasTotalPaise = extraLines.reduce((s, l) => s + l.amountPaise, 0);
  const grossPaise = lines.reduce((s, l) => s + l.grossPaise, 0);
  const commissionPaise = lines.reduce((s, l) => s + l.commissionPaise, 0);
  const returnCreditPaise = lines.reduce((s, l) => s + l.returnCreditPaise, 0);
  const netPaise = lines.reduce((s, l) => s + l.netPaise, 0) + extrasTotalPaise;

  const dayPayments = payments.filter((p) => p.date === date && p.partyId === party.id);
  const paidPaise = dayPayments.reduce((s, p) => s + (p.amountPaise || 0), 0);

  const totalDuePaise = previousBalancePaise + netPaise;
  const newBalancePaise = totalDuePaise - paidPaise;

  return {
    party,
    date,
    lines,
    extraLines,
    extrasTotalPaise,
    totalSuppliedQty: lines.reduce((s, l) => s + l.suppliedQty, 0),
    totalReturnedQty: lines.reduce((s, l) => s + l.returnedQty, 0),
    grossPaise,
    commissionPaise,
    returnCreditPaise,
    netPaise,
    previousBalancePaise,
    totalDuePaise,
    paidPaise,
    newBalancePaise,
    payments: dayPayments,
  };
}

/**
 * Compute opening balance for a party strictly before `targetDate`
 * by rolling forward all supplies, returns, and payments from `openingBalanceDate` up to `targetDate - 1`.
 */
export function computePartyBalanceBeforeDate(
  party: Party,
  targetDate: string,
  db: LedgerDatabase
): Paise {
  if (targetDate <= party.openingBalanceDate) {
    return party.openingBalancePaise;
  }
  const activeDates = new Set<string>();
  for (const s of db.supplies) {
    if (s.partyId === party.id && s.date >= party.openingBalanceDate && s.date < targetDate) {
      activeDates.add(s.date);
    }
  }
  for (const r of db.returns) {
    if (r.partyId === party.id && r.date >= party.openingBalanceDate && r.date < targetDate) {
      activeDates.add(r.date);
    }
  }
  for (const p of db.payments) {
    if (p.partyId === party.id && p.date >= party.openingBalanceDate && p.date < targetDate) {
      activeDates.add(p.date);
    }
  }
  const endBeforeTarget = shiftDateISO(targetDate, -1);
  for (const d of collectExtraDatesInRange(
    party,
    party.openingBalanceDate,
    endBeforeTarget,
    db.extras ?? []
  )) {
    activeDates.add(d);
  }

  let running = party.openingBalancePaise;
  const sortedDates = [...activeDates].sort();
  for (const d of sortedDates) {
    const bill = computePartyBillForDate(
      party,
      d,
      running,
      db.publications,
      db.supplies,
      db.returns,
      db.payments,
      db.rateRules,
      db.settings,
      db.extras ?? []
    );
    running = bill.newBalancePaise;
  }
  return running;
}

export function computePartyBill(party: Party, date: string, db: LedgerDatabase): PartyBill {
  const prevBalance = computePartyBalanceBeforeDate(party, date, db);
  return computePartyBillForDate(
    party,
    date,
    prevBalance,
    db.publications,
    db.supplies,
    db.returns,
    db.payments,
    db.rateRules,
    db.settings,
    db.extras ?? []
  );
}

export function computeAllPartyBillsForDate(date: string, db: LedgerDatabase): PartyBill[] {
  return [...db.parties]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .filter((p) => p.active && (!p.isHome || db.settings.billIndividualHouseCustomers))
    .map((party) => computePartyBill(party, date, db));
}

export interface PartyStatementRow {
  date: string;
  suppliedQty: number;
  returnedQty: number;
  grossPaise: Paise;
  commissionPaise: Paise;
  returnCreditPaise: Paise;
  extrasTotalPaise: Paise;
  netPaise: Paise;
  paidPaise: Paise;
  runningBalancePaise: Paise;
}

export function computePartyStatement(
  party: Party,
  fromDate: string,
  toDate: string,
  db: LedgerDatabase
): {
  openingBalancePaise: Paise;
  rows: PartyStatementRow[];
  closingBalancePaise: Paise;
  totalNetPaise: Paise;
  totalExtrasPaise: Paise;
  totalPaidPaise: Paise;
  totalSuppliedQty: number;
  totalReturnedQty: number;
} {
  const openingBalancePaise = computePartyBalanceBeforeDate(party, fromDate, db);
  const dates = new Set<string>();
  for (const s of db.supplies) {
    if (s.partyId === party.id && s.date >= fromDate && s.date <= toDate) dates.add(s.date);
  }
  for (const r of db.returns) {
    if (r.partyId === party.id && r.date >= fromDate && r.date <= toDate) dates.add(r.date);
  }
  for (const p of db.payments) {
    if (p.partyId === party.id && p.date >= fromDate && p.date <= toDate) dates.add(p.date);
  }
  for (const d of collectExtraDatesInRange(party, fromDate, toDate, db.extras ?? [])) {
    dates.add(d);
  }

  let running = openingBalancePaise;
  const rows: PartyStatementRow[] = [];
  for (const d of [...dates].sort()) {
    const bill = computePartyBillForDate(
      party,
      d,
      running,
      db.publications,
      db.supplies,
      db.returns,
      db.payments,
      db.rateRules,
      db.settings,
      db.extras ?? []
    );
    running = bill.newBalancePaise;
    rows.push({
      date: d,
      suppliedQty: bill.totalSuppliedQty,
      returnedQty: bill.totalReturnedQty,
      grossPaise: bill.grossPaise,
      commissionPaise: bill.commissionPaise,
      returnCreditPaise: bill.returnCreditPaise,
      extrasTotalPaise: bill.extrasTotalPaise,
      netPaise: bill.netPaise,
      paidPaise: bill.paidPaise,
      runningBalancePaise: running,
    });
  }

  return {
    openingBalancePaise,
    rows,
    closingBalancePaise: running,
    totalNetPaise: rows.reduce((s, r) => s + r.netPaise, 0),
    totalExtrasPaise: rows.reduce((s, r) => s + r.extrasTotalPaise, 0),
    totalPaidPaise: rows.reduce((s, r) => s + r.paidPaise, 0),
    totalSuppliedQty: rows.reduce((s, r) => s + r.suppliedQty, 0),
    totalReturnedQty: rows.reduce((s, r) => s + r.returnedQty, 0),
  };
}

export function computeCashBookSummary(
  entries: CashBookEntry[],
  heads: CashBookHead[],
  openingBalancePaise: Paise
): CashBookSummary {
  let totalIncomePaise = 0;
  let totalExpensePaise = 0;
  const byHeadMap = new Map<
    string,
    { head: CashBookHead; incomePaise: Paise; expensePaise: Paise; count: number }
  >();
  for (const h of heads) {
    byHeadMap.set(h.id, { head: h, incomePaise: 0, expensePaise: 0, count: 0 });
  }

  for (const e of entries) {
    if (e.type === 'income') totalIncomePaise += e.amountPaise || 0;
    else totalExpensePaise += e.amountPaise || 0;

    const bucket = byHeadMap.get(e.headId);
    if (bucket) {
      if (e.type === 'income') bucket.incomePaise += e.amountPaise || 0;
      else bucket.expensePaise += e.amountPaise || 0;
      bucket.count += 1;
    }
  }

  const netChangePaise = totalIncomePaise - totalExpensePaise;
  return {
    openingBalancePaise,
    totalIncomePaise,
    totalExpensePaise,
    netChangePaise,
    closingBalancePaise: openingBalancePaise + netChangePaise,
    byHead: [...byHeadMap.values()].filter((b) => b.count > 0),
  };
}

export interface EmployeeDailySupplyReportRow {
  employee: Employee;
  suppliedQty: number;
  salesQty: number;
  returnQty: number;
  netQty: number;
}

/**
 * Employee Daily Supply Sheet report (aggregated across all active newspapers on `date`).
 * Columns: Employee, Supplied, Sales, Return, Net.
 * Strictly Employees only (active + inactive with recorded entries on `date`).
 */
export function computeEmployeeDailySupplyReport(
  date: string,
  db: LedgerDatabase
): {
  rows: EmployeeDailySupplyReportRow[];
  totalSuppliedQty: number;
  totalSalesQty: number;
  totalReturnQty: number;
  totalNetQty: number;
} {
  const supByEmp = new Map<string, number>();
  for (const s of db.employeeSupplies ?? []) {
    if (s.date === date) supByEmp.set(s.employeeId, (supByEmp.get(s.employeeId) ?? 0) + (s.quantity || 0));
  }
  const retByEmp = new Map<string, number>();
  for (const r of db.employeeReturns ?? []) {
    if (r.date === date) retByEmp.set(r.employeeId, (retByEmp.get(r.employeeId) ?? 0) + (r.quantity || 0));
  }

  const eligible = (db.employees ?? [])
    .filter((emp) => emp.active || (supByEmp.get(emp.id) ?? 0) > 0 || (retByEmp.get(emp.id) ?? 0) > 0)
    .sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    });

  const rows: EmployeeDailySupplyReportRow[] = eligible.map((employee) => {
    const suppliedQty = supByEmp.get(employee.id) ?? 0;
    const returnQty = retByEmp.get(employee.id) ?? 0;
    const salesQty = Math.max(0, suppliedQty - returnQty);
    return {
      employee,
      suppliedQty,
      salesQty,
      returnQty,
      netQty: suppliedQty - returnQty,
    };
  });

  return {
    rows,
    totalSuppliedQty: rows.reduce((s, r) => s + r.suppliedQty, 0),
    totalSalesQty: rows.reduce((s, r) => s + r.salesQty, 0),
    totalReturnQty: rows.reduce((s, r) => s + r.returnQty, 0),
    totalNetQty: rows.reduce((s, r) => s + r.netQty, 0),
  };
}

export interface PublicationSalesRow {
  publication: Publication;
  receivedQty: number;
  purchaseDirectSalesQty: number;
  purchaseDirectSalesPaise: Paise;
  employeeSupplySalesQty: number;
  /** Display-only Employee Supply Sheet amount (never combined into Profit revenue). */
  employeeSupplySalesPaise: Paise;
  /** Disjoint sum: Purchase Direct Sales + Employee Supply Sheet Sales (no double-counting). */
  totalSoldQty: number;
}

export function computePublicationSalesRange(
  fromDate: string,
  toDate: string,
  db: LedgerDatabase
): PublicationSalesRow[] {
  const pubList = [...db.publications].sort((a, b) => a.sortOrder - b.sortOrder);

  // Collect every date in [fromDate, toDate] that has Purchase or Employee Supply/Return activity
  const dates = new Set<string>();
  for (const p of db.purchases) {
    if (p.date >= fromDate && p.date <= toDate) dates.add(p.date);
  }
  for (const s of db.employeeSupplies ?? []) {
    if (s.date >= fromDate && s.date <= toDate) dates.add(s.date);
  }
  for (const r of db.employeeReturns ?? []) {
    if (r.date >= fromDate && r.date <= toDate) dates.add(r.date);
  }

  const acc = new Map<string, PublicationSalesRow>();
  for (const pub of pubList) {
    acc.set(pub.id, {
      publication: pub,
      receivedQty: 0,
      purchaseDirectSalesQty: 0,
      purchaseDirectSalesPaise: 0,
      employeeSupplySalesQty: 0,
      employeeSupplySalesPaise: 0,
      totalSoldQty: 0,
    });
  }

  for (const d of [...dates].sort()) {
    for (const pRow of computePurchaseRows(d, db)) {
      const target = acc.get(pRow.publication.id);
      if (!target) continue;
      target.receivedQty += pRow.receivedQty;
      target.purchaseDirectSalesQty += pRow.salesQty;
      target.purchaseDirectSalesPaise += pRow.salesAmountPaise;
    }
    for (const pub of pubList) {
      const target = acc.get(pub.id);
      if (!target) continue;
      const sheet = computeEmployeeSupplySheet(d, pub.id, db);
      if (!sheet) continue;
      target.employeeSupplySalesQty += Math.max(0, sheet.netSuppliedBalanceQty);
      target.employeeSupplySalesPaise += sheet.salesAmountPaise;
    }
  }

  return pubList.map((pub) => {
    const row = acc.get(pub.id)!;
    return {
      ...row,
      totalSoldQty: row.purchaseDirectSalesQty + row.employeeSupplySalesQty,
    };
  });
}

/** Collect all dates present in the database plus an optional extra date. */
export function listKnownDates(db: LedgerDatabase, extraDate?: string): string[] {
  const set = new Set<string>();
  for (const p of db.purchases) set.add(p.date);
  for (const s of db.supplies) set.add(s.date);
  for (const r of db.returns) set.add(r.date);
  for (const pay of db.payments) set.add(pay.date);
  for (const c of db.cashEntries) set.add(c.date);
  if (extraDate) set.add(extraDate);
  return [...set].sort();
}

/** Clamp return quantity so returns can never exceed supplied copies (and never go negative). */
export function clampReturnQty(suppliedQty: number, returnQty: number): number {
  const safeSupplied = Math.max(0, Math.trunc(Number.isFinite(suppliedQty) ? suppliedQty : 0));
  const safeReturn = Math.max(0, Math.trunc(Number.isFinite(returnQty) ? returnQty : 0));
  return Math.min(safeSupplied, safeReturn);
}

export type WholeNumberParseResult =
  | { ok: true; value: number }
  | { ok: false; error: string };

/**
 * Strictly parse a whole number >= 0 from user text input.
 * Rejects decimals, negative numbers, scientific notation, and non-digits.
 */
export function parseWholeNumberInput(raw: string): WholeNumberParseResult {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: 0 };
  if (trimmed.startsWith('-')) {
    return { ok: false, error: 'Value cannot be negative. Enter a whole number (0 or more).' };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: 'Enter a whole number (0 or more, no decimals).' };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 0) {
    return { ok: false, error: 'Enter a valid whole number (0 or more).' };
  }
  return { ok: true, value };
}

export type PurchaseTallyValidation =
  | { ok: true; salesQty: number }
  | { ok: false; error: string };

/**
 * Enforce the strict Purchase tally invariant:
 *   Received = Supplied + Sales + Balance
 * All inputs must be whole numbers >= 0, and Supplied + Balance <= Received.
 */
export function validatePurchaseTally(params: {
  receivedQty: number;
  suppliedQty: number;
  balanceQty: number;
}): PurchaseTallyValidation {
  const { receivedQty, suppliedQty, balanceQty } = params;
  for (const [label, val] of [
    ['Received', receivedQty],
    ['Supplied', suppliedQty],
    ['Balance', balanceQty],
  ] as const) {
    if (!Number.isFinite(val) || !Number.isInteger(val)) {
      return { ok: false, error: `${label} must be a whole number.` };
    }
    if (val < 0) {
      return { ok: false, error: `${label} cannot be negative.` };
    }
  }
  const accounted = suppliedQty + balanceQty;
  if (accounted > receivedQty) {
    return {
      ok: false,
      error: `Supplied (${suppliedQty}) + Balance (${balanceQty}) = ${accounted} cannot exceed Received (${receivedQty}).`,
    };
  }
  return { ok: true, salesQty: receivedQty - accounted };
}

/**
 * Auto-sum Supplied copies for Purchase screen:
 * Uses `employeeSupplies` when present for that date & publication (preserving
 * historical/employee-sheet data without double-counting); otherwise auto-sums
 * from the restored Party Supply Sheet (`db.supplies`).
 */
export function computeAutoSuppliedQty(
  date: string,
  publicationId: string,
  db: LedgerDatabase
): number {
  const empSuppliedQty = (db.employeeSupplies ?? [])
    .filter((s) => s.date === date && s.publicationId === publicationId)
    .reduce((sum, s) => sum + (s.quantity || 0), 0);
  if (empSuppliedQty > 0) return empSuppliedQty;
  return (db.supplies ?? [])
    .filter((s) => s.date === date && s.publicationId === publicationId)
    .reduce((sum, s) => sum + (s.quantity || 0), 0);
}

/**
 * Compute Purchase screen rows for a single date (strictly independent per date).
 * - Tally formula: Received = Supplied + Sales + Balance
 * - Supplied auto-populates from `computeAutoSuppliedQty` (Employee Supply Sheet
 *   if present, otherwise restored Party Supply Sheet `db.supplies`), unless manually
 *   overridden via `suppliedOverride`.
 * - Balance is user-entered and defaults to 0.
 * - Sales = Received - Supplied - Balance (read-only).
 * - Sales Amount = Sales × selling rate (never Supplied).
 */
export function computePurchaseRows(date: string, db: LedgerDatabase): PurchaseRow[] {
  const activePubs = [...db.publications]
    .filter((p) => p.active)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return activePubs.map((pub) => {
    const entry = db.purchases.find((p) => p.date === date && p.publicationId === pub.id);
    const { rule } = resolveRateRule(pub.id, date, db.rateRules);
    const ratePaise = rule?.ratePaise ?? 0;
    const purchaseRatePaise = rule?.purchaseRatePaise ?? ratePaise;
    const receivedQty = entry?.quantity ?? 0;

    const computedSuppliedQty = computeAutoSuppliedQty(date, pub.id, db);

    const isSuppliedEdited =
      entry?.suppliedOverride !== null && entry?.suppliedOverride !== undefined;
    const suppliedQty = isSuppliedEdited ? (entry!.suppliedOverride as number) : computedSuppliedQty;

    const balanceQty =
      entry?.balanceOverride !== null && entry?.balanceOverride !== undefined
        ? (entry.balanceOverride as number)
        : 0;

    const validation = validatePurchaseTally({ receivedQty, suppliedQty, balanceQty });
    const salesQty = validation.ok ? validation.salesQty : 0;
    const salesAmountPaise = validation.ok ? lineTotalPaise(salesQty, ratePaise) : 0;

    return {
      publication: pub,
      purchaseRatePaise,
      ratePaise,
      rateRule: rule,
      receivedQty,
      computedSuppliedQty,
      suppliedQty,
      isSuppliedEdited,
      balanceQty,
      salesQty,
      salesAmountPaise,
      isInvalid: !validation.ok,
      validationError: validation.ok ? null : validation.error,
    };
  });
}

/**
 * Compute strictly the six Dashboard KPI values for the selected date:
 * - Total Revenue: net copies supplied (supplied - returns) * rate, after commission
 * - Total Resources: total copies received
 * - Opening Balance: total party dues carried from previous dates
 * - Current Collection: payments received on this date
 * - Total: Opening + Revenue
 * - Closing Balance: Opening + Revenue - Collection
 */
export function computeDashboardSummary(date: string, db: LedgerDatabase): DashboardSummary {
  const bills = computeAllPartyBillsForDate(date, db);
  const openingBalancePaise = bills.reduce((sum, b) => sum + b.previousBalancePaise, 0);
  const totalRevenuePaise = bills.reduce((sum, b) => sum + b.netPaise, 0);
  const currentCollectionPaise = bills.reduce((sum, b) => sum + b.paidPaise, 0);
  const totalResourcesQty = db.purchases
    .filter((p) => p.date === date)
    .reduce((sum, p) => sum + (p.quantity || 0), 0);
  const totalPaise = openingBalancePaise + totalRevenuePaise;
  const closingBalancePaise = totalPaise - currentCollectionPaise;

  return {
    date,
    totalRevenuePaise,
    totalResourcesQty,
    openingBalancePaise,
    currentCollectionPaise,
    totalPaise,
    closingBalancePaise,
  };
}

function partyHasAssignedPapers(party: Party): boolean {
  return Object.values(party.defaultQty ?? {}).some((q) => (q ?? 0) > 0);
}

/** Check whether a customer delivery is skipped on `date` (whole-day or per-paper). */
export function isDeliverySkipped(
  skippedDeliveries: SkippedDeliveryEntry[],
  partyId: string,
  date: string,
  publicationId?: string
): { skippedAll: boolean; skippedPaper: boolean } {
  let skippedAll = false;
  let skippedPaper = false;
  for (const entry of skippedDeliveries) {
    if (entry.partyId !== partyId || entry.date !== date) continue;
    if (!entry.publicationId) {
      skippedAll = true;
    } else if (publicationId && entry.publicationId === publicationId) {
      skippedPaper = true;
    }
  }
  return { skippedAll, skippedPaper };
}

function computeMonthlyCustomerBillCore(
  party: Party,
  monthISO: string,
  previousBalancePaise: Paise,
  db: LedgerDatabase
): MonthlyCustomerBill {
  const daysInMonth = getDaysInMonth(monthISO);
  const monthStart = `${monthISO}-01`;
  const monthEnd = `${monthISO}-${String(daysInMonth).padStart(2, '0')}`;

  const sortedPubs = [...db.publications].sort((a, b) => a.sortOrder - b.sortOrder);
  const assignedPubs = sortedPubs.filter((pub) => (party.defaultQty?.[pub.id] ?? 0) > 0);

  const skipped = db.skippedDeliveries ?? [];
  const skippedDatesAllSet = new Set<string>();
  const skippedPaperKeysSet = new Set<string>();
  for (const entry of skipped) {
    if (entry.partyId !== party.id || !entry.date.startsWith(`${monthISO}-`)) continue;
    if (!entry.publicationId) skippedDatesAllSet.add(entry.date);
    else skippedPaperKeysSet.add(`${entry.date}|${entry.publicationId}`);
  }

  // Group billed quantities by (publicationId, sellingRatePaise) so mid-month rate changes appear cleanly
  const lineBuckets = new Map<string, MonthlyCustomerBillLine>();
  let totalSkippedCopies = 0;
  let skippedDeductionPaise = 0;

  const extraLines: MonthlyCustomerBillExtraLine[] = [];

  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${monthISO}-${String(day).padStart(2, '0')}`;
    const skippedAll = skippedDatesAllSet.has(date);

    // Bill-targeted extras (one-time & monthly, respecting Phase 1 min(day, lastDayOfMonth) fix)
    for (const extra of db.extras ?? []) {
      if (extraAppliesOnDate(extra, party.id, date)) {
        extraLines.push({
          date,
          extra,
          amountPaise: extra.type === 'income' ? extra.amountPaise : -extra.amountPaise,
        });
      }
    }

    // Do not bill days strictly before customer's opening balance start date
    if (date < party.openingBalanceDate) continue;

    for (const pub of assignedPubs) {
      const dailyQty = Math.max(0, Math.trunc(party.defaultQty[pub.id] ?? 0));
      if (dailyQty <= 0) continue;

      const { rule } = resolveRateRule(pub.id, date, db.rateRules);
      const ratePaise = rule?.ratePaise ?? 0;
      const isPaperSkipped = skippedAll || skippedPaperKeysSet.has(`${date}|${pub.id}`);

      if (isPaperSkipped) {
        totalSkippedCopies += dailyQty;
        skippedDeductionPaise += lineTotalPaise(dailyQty, ratePaise);
        continue;
      }

      const key = `${pub.id}::${ratePaise}`;
      let bucket = lineBuckets.get(key);
      if (!bucket) {
        bucket = {
          publication: pub,
          ratePaise,
          dailyQty,
          billedDays: 0,
          billedCopies: 0,
          skippedCopies: 0,
          commissionBps: getEffectiveCommissionBps(party, pub.id, db.settings),
          grossPaise: 0,
          commissionPaise: 0,
          netPaise: 0,
        };
        lineBuckets.set(key, bucket);
      }
      bucket.billedDays += 1;
      bucket.billedCopies += dailyQty;
      bucket.grossPaise += lineTotalPaise(dailyQty, ratePaise);
    }
  }

  // Fill commission & net per line; record skipped copies on matching publication lines where possible
  const lines = [...lineBuckets.values()].map((line) => {
    const commissionPaise = mulBps(line.grossPaise, line.commissionBps);
    return {
      ...line,
      commissionPaise,
      netPaise: line.grossPaise - commissionPaise,
    };
  });

  // Sort lines by publication sortOrder, then rate ascending
  lines.sort(
    (a, b) =>
      a.publication.sortOrder - b.publication.sortOrder ||
      a.ratePaise - b.ratePaise
  );

  const grossPaise = lines.reduce((sum, l) => sum + l.grossPaise, 0);
  const commissionPaise = lines.reduce((sum, l) => sum + l.commissionPaise, 0);
  const extrasTotalPaise = extraLines.reduce((sum, xl) => sum + xl.amountPaise, 0);
  const netBillPaise = grossPaise - commissionPaise + extrasTotalPaise;

  const payments = db.payments
    .filter((p) => p.partyId === party.id && p.date >= monthStart && p.date <= monthEnd)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const paidPaise = payments.reduce((sum, p) => sum + (p.amountPaise || 0), 0);

  const totalDuePaise = previousBalancePaise + netBillPaise;
  const closingBalancePaise = totalDuePaise - paidPaise;

  return {
    party,
    monthISO,
    daysInMonth,
    lines,
    extraLines,
    extrasTotalPaise,
    totalBilledCopies: lines.reduce((sum, l) => sum + l.billedCopies, 0),
    totalSkippedCopies,
    skippedDeductionPaise,
    grossPaise,
    commissionPaise,
    netBillPaise,
    previousBalancePaise,
    totalDuePaise,
    paidPaise,
    closingBalancePaise,
    payments,
    skippedDatesAll: [...skippedDatesAllSet].sort(),
    skippedPaperKeys: [...skippedPaperKeysSet].sort(),
  };
}

/**
 * Compute opening balance entering `monthISO` for a customer.
 * - Customers with assigned newspapers (`defaultQty`) roll forward month-by-month
 *   from `party.openingBalanceDate` using monthly bills minus payments.
 * - Legacy daily-only customers without `defaultQty` fall back cleanly to
 *   `computePartyBalanceBeforeDate` so historical records stay intact.
 */
export function computeCustomerMonthlyOpeningBalance(
  party: Party,
  monthISO: string,
  db: LedgerDatabase
): Paise {
  const monthStart = `${monthISO}-01`;
  if (monthStart <= party.openingBalanceDate) {
    return party.openingBalancePaise;
  }

  if (!partyHasAssignedPapers(party)) {
    return computePartyBalanceBeforeDate(party, monthStart, db);
  }

  const startMonth = party.openingBalanceDate.slice(0, 7);
  if (!startMonth || startMonth >= monthISO) {
    return party.openingBalancePaise;
  }

  // Build months strictly before `monthISO`
  const [ey, em] = monthISO.split('-').map((n) => parseInt(n, 10));
  const prevDate = new Date(ey, em - 2, 1);
  const prevMonthEnd = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}-01`;
  const priorMonths = listMonthsInRange(party.openingBalanceDate, prevMonthEnd).filter(
    (m) => m < monthISO
  );

  let running = party.openingBalancePaise;
  for (const m of priorMonths) {
    const bill = computeMonthlyCustomerBillCore(party, m, running, db);
    running = bill.closingBalancePaise;
  }
  return running;
}

/** Compute full monthly bill for a single Customer (`Party`). Never includes Employees. */
export function computeMonthlyCustomerBill(
  party: Party,
  monthISO: string,
  db: LedgerDatabase
): MonthlyCustomerBill {
  const previousBalancePaise = computeCustomerMonthlyOpeningBalance(party, monthISO, db);
  return computeMonthlyCustomerBillCore(party, monthISO, previousBalancePaise, db);
}

/** Compute monthly bills for all active billable Customers (`Party` records only). */
export function computeAllMonthlyCustomerBills(
  monthISO: string,
  db: LedgerDatabase
): MonthlyCustomerBill[] {
  return [...db.parties]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.nameEn.localeCompare(b.nameEn))
    .filter((p) => p.active && (!p.isHome || db.settings.billIndividualHouseCustomers))
    .map((party) => computeMonthlyCustomerBill(party, monthISO, db));
}

/**
 * Compute the 6 Dashboard KPI cards for the selected date's month:
 * - Total Resources: Purchase Received copies in month (plus selected-day hint)
 * - Total Revenue: Purchase Direct Sales Amount + Customer Monthly Net Billed Amount
 *   (strictly excludes Employee Supply Sheet Sales Amount to prevent double-counting!)
 * - Opening Balance: sum of customers' opening balances entering the month
 * - Current Collection: customer payments received in the month
 * - Total: Opening Balance + Total Revenue
 * - Closing Balance: Total - Current Collection
 */
export function computeDashboardOverview(
  selectedDate: string,
  db: LedgerDatabase
): DashboardOverview {
  const monthISO = selectedDate.slice(0, 7);
  const daysInMonth = getDaysInMonth(monthISO);
  const monthStart = `${monthISO}-01`;
  const monthEnd = `${monthISO}-${String(daysInMonth).padStart(2, '0')}`;

  const monthlyBills = computeAllMonthlyCustomerBills(monthISO, db);
  const openingBalancePaise = monthlyBills.reduce((sum, b) => sum + b.previousBalancePaise, 0);
  const customerMonthlyBilledPaise = monthlyBills.reduce((sum, b) => sum + b.netBillPaise, 0);
  const currentCollectionPaise = monthlyBills.reduce((sum, b) => sum + b.paidPaise, 0);

  // Sum Purchase Received and Purchase Direct Sales Amount across every date in the month
  // (NEVER reads Employee Supply Sheet Sales Amount!)
  let purchaseReceivedMonthQty = 0;
  let purchaseReceivedDayQty = 0;
  let purchaseDirectSalesPaise = 0;

  const purchaseDatesInMonth = new Set<string>();
  for (const p of db.purchases) {
    if (p.date >= monthStart && p.date <= monthEnd) {
      purchaseDatesInMonth.add(p.date);
      purchaseReceivedMonthQty += p.quantity || 0;
      if (p.date === selectedDate) {
        purchaseReceivedDayQty += p.quantity || 0;
      }
    }
  }
  for (const d of purchaseDatesInMonth) {
    for (const row of computePurchaseRows(d, db)) {
      purchaseDirectSalesPaise += row.salesAmountPaise;
    }
  }

  const totalRevenuePaise = purchaseDirectSalesPaise + customerMonthlyBilledPaise;
  const totalPaise = openingBalancePaise + totalRevenuePaise;
  const closingBalancePaise = totalPaise - currentCollectionPaise;

  return {
    date: selectedDate,
    monthISO,
    purchaseReceivedMonthQty,
    purchaseReceivedDayQty,
    purchaseDirectSalesPaise,
    customerMonthlyBilledPaise,
    totalRevenuePaise,
    openingBalancePaise,
    currentCollectionPaise,
    totalPaise,
    closingBalancePaise,
    billableCustomerCount: monthlyBills.length,
  };
}

export type EmployeeSupplyValidation =
  | { ok: true; salesQty: number }
  | { ok: false; error: string };

/**
 * Validate a single Employee Supply Sheet row:
 * - Supplied and Return must be whole numbers >= 0.
 * - Return cannot exceed Supplied.
 * - Sales = Supplied - Return (read-only).
 */
export function validateEmployeeSupplyRow(params: {
  suppliedQty: number;
  returnQty: number;
}): EmployeeSupplyValidation {
  const { suppliedQty, returnQty } = params;
  for (const [label, val] of [
    ['Supplied', suppliedQty],
    ['Return', returnQty],
  ] as const) {
    if (!Number.isFinite(val) || !Number.isInteger(val)) {
      return { ok: false, error: `${label} must be a whole number.` };
    }
    if (val < 0) {
      return { ok: false, error: `${label} cannot be negative.` };
    }
  }
  if (returnQty > suppliedQty) {
    return {
      ok: false,
      error: `Return (${returnQty}) cannot exceed Supplied (${suppliedQty}).`,
    };
  }
  return { ok: true, salesQty: suppliedQty - returnQty };
}

/**
 * Compute Employee Supply Sheet for a single date & newspaper.
 * - Strictly Employees only (never customers/parties).
 * - Includes active employees, PLUS inactive employees if they already have
 *   Supplied > 0 or Return > 0 recorded on `date` for `publicationId`.
 * - Reads strictly from `employeeSupplies` / `employeeReturns` (leaves legacy
 *   customer `supplies` / `returns` untouched).
 * - `Sales Amount = Net Supplied Balance × selling rate` is display-only
 *   (never auto-posts to Cash Book and never alters Purchase Balance).
 */
export function computeEmployeeSupplySheet(
  date: string,
  publicationId: string,
  db: LedgerDatabase
): EmployeeSupplySheetSummary | null {
  const publication = db.publications.find((p) => p.id === publicationId);
  if (!publication) return null;

  const { rule } = resolveRateRule(publication.id, date, db.rateRules);
  const ratePaise = rule?.ratePaise ?? 0;

  const suppliedByEmp = new Map<string, number>();
  for (const entry of db.employeeSupplies ?? []) {
    if (entry.date === date && entry.publicationId === publication.id) {
      suppliedByEmp.set(entry.employeeId, (suppliedByEmp.get(entry.employeeId) ?? 0) + (entry.quantity || 0));
    }
  }

  const returnByEmp = new Map<string, number>();
  for (const entry of db.employeeReturns ?? []) {
    if (entry.date === date && entry.publicationId === publication.id) {
      returnByEmp.set(entry.employeeId, (returnByEmp.get(entry.employeeId) ?? 0) + (entry.quantity || 0));
    }
  }

  const eligibleEmployees = (db.employees ?? [])
    .filter((emp) => {
      if (emp.active) return true;
      const sup = suppliedByEmp.get(emp.id) ?? 0;
      const ret = returnByEmp.get(emp.id) ?? 0;
      return sup > 0 || ret > 0;
    })
    .sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    });

  const rows: EmployeeSupplySheetRow[] = eligibleEmployees.map((employee) => {
    const suppliedQty = suppliedByEmp.get(employee.id) ?? 0;
    const returnQty = returnByEmp.get(employee.id) ?? 0;
    const validation = validateEmployeeSupplyRow({ suppliedQty, returnQty });
    return {
      employee,
      suppliedQty,
      returnQty,
      salesQty: validation.ok ? validation.salesQty : 0,
      isInvalid: !validation.ok,
      validationError: validation.ok ? null : validation.error,
    };
  });

  const totalEmployees = rows.filter((r) => r.suppliedQty > 0 || r.returnQty > 0).length;
  const totalSuppliedQty = rows.reduce((sum, r) => sum + r.suppliedQty, 0);
  const totalReturnQty = rows.reduce((sum, r) => sum + r.returnQty, 0);
  const netSuppliedBalanceQty = totalSuppliedQty - totalReturnQty;
  const salesAmountPaise = lineTotalPaise(Math.max(0, netSuppliedBalanceQty), ratePaise);

  return {
    date,
    publication,
    ratePaise,
    rows,
    totalEmployees,
    totalSuppliedQty,
    totalReturnQty,
    netSuppliedBalanceQty,
    salesAmountPaise,
  };
}

/** Compute Employee Supply Sheets for all active publications on a given date. */
export function computeEmployeeSupplySheetsForDate(
  date: string,
  db: LedgerDatabase
): EmployeeSupplySheetSummary[] {
  const activePubs = [...db.publications]
    .filter((p) => p.active)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  return activePubs
    .map((p) => computeEmployeeSupplySheet(date, p.id, db))
    .filter((s): s is EmployeeSupplySheetSummary => s !== null);
}

/** Find the most recent date before `date` that has supply entries. */
export function findPreviousSupplyDate(date: string, db: LedgerDatabase): string | null {
  const dates = [...new Set(db.supplies.map((s) => s.date))]
    .filter((d) => d < date)
    .sort();
  return dates.length > 0 ? dates[dates.length - 1] : null;
}

/** Find the most recent date before `date` that has purchase entries. */
export function findPreviousPurchaseDate(date: string, db: LedgerDatabase): string | null {
  const dates = [...new Set(db.purchases.map((p) => p.date))]
    .filter((d) => d < date)
    .sort();
  return dates.length > 0 ? dates[dates.length - 1] : null;
}

/** Count calendar days in a YYYY-MM month. */
export function getDaysInMonth(monthISO: string): number {
  const [y, m] = monthISO.split('-').map((n) => parseInt(n, 10));
  if (!y || !m) return 30;
  return new Date(y, m, 0).getDate();
}

/** List YYYY-MM months touched by [fromDate, toDate] inclusive. */
export function listMonthsInRange(fromDate: string, toDate: string): string[] {
  const months: string[] = [];
  const [sy, sm] = fromDate.slice(0, 7).split('-').map((n) => parseInt(n, 10));
  const [ey, em] = toDate.slice(0, 7).split('-').map((n) => parseInt(n, 10));
  if (!sy || !sm || !ey || !em) return [];
  let y = sy;
  let m = sm;
  while (y < ey || (y === ey && m <= em)) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (months.length > 120) break;
  }
  return months;
}

/**
 * Compute monthly salary sheet for YYYY-MM:
 * - Monthly: baseSalary - advances (- absence deduction if settings.deductAbsenceFromSalary)
 * - Daily: presentDays * dailyWage - advances
 */
export function computeSalarySheet(monthISO: string, db: LedgerDatabase): SalarySheetRow[] {
  const daysInMonth = getDaysInMonth(monthISO);
  const employees = (db.employees ?? []).filter((e) => e.active);

  return employees.map((employee: Employee) => {
    const monthAtt = (db.attendance ?? []).filter(
      (a) => a.employeeId === employee.id && a.date.startsWith(monthISO)
    );
    const presentDays = monthAtt.filter((a) => a.status === 'present').length;
    const absentDays = monthAtt.filter((a) => a.status === 'absent').length;

    const advancesPaise = (db.salaryAdvances ?? [])
      .filter((adv) => adv.employeeId === employee.id && adv.date.startsWith(monthISO))
      .reduce((sum, adv) => sum + (adv.amountPaise || 0), 0);

    let baseSalaryPaise = employee.salaryPaise || 0;
    let absenceDeductionPaise = 0;

    if (employee.salaryType === 'daily') {
      baseSalaryPaise = lineTotalPaise(presentDays, employee.salaryPaise || 0);
    } else if (db.settings.deductAbsenceFromSalary && absentDays > 0) {
      absenceDeductionPaise = Math.round((employee.salaryPaise * absentDays) / daysInMonth);
    }

    const netPayablePaise = baseSalaryPaise - absenceDeductionPaise - advancesPaise;

    return {
      employee,
      daysInMonth,
      presentDays,
      absentDays,
      baseSalaryPaise,
      absenceDeductionPaise,
      advancesPaise,
      netPayablePaise,
    };
  });
}

/** Compute collections grouped by assigned employee over [fromDate, toDate]. */
export function computeEmployeeCollections(
  fromDate: string,
  toDate: string,
  db: LedgerDatabase
): Array<{ employeeId: string; employeeName: string; role: string; count: number; totalPaise: Paise }> {
  const empById = new Map((db.employees ?? []).map((e) => [e.id, e]));
  const partyById = new Map(db.parties.map((p) => [p.id, p]));
  const buckets = new Map<
    string,
    { employeeId: string; employeeName: string; role: string; count: number; totalPaise: Paise }
  >();

  for (const emp of db.employees ?? []) {
    if (!emp.active) continue;
    buckets.set(emp.id, {
      employeeId: emp.id,
      employeeName: emp.name,
      role: emp.role,
      count: 0,
      totalPaise: 0,
    });
  }

  for (const pay of db.payments) {
    if (pay.date < fromDate || pay.date > toDate) continue;
    const party = partyById.get(pay.partyId);
    const empId = party?.assignedEmployeeId ?? '__unassigned__';
    const emp = empById.get(empId);
    const existing = buckets.get(empId) ?? {
      employeeId: empId,
      employeeName: emp?.name ?? 'Unassigned',
      role: emp?.role ?? '—',
      count: 0,
      totalPaise: 0,
    };
    existing.count += 1;
    existing.totalPaise += pay.amountPaise || 0;
    buckets.set(empId, existing);
  }

  return [...buckets.values()].sort((a, b) => b.totalPaise - a.totalPaise);
}

/** Compute Extras totals (one_time within [fromDate, toDate] + monthly across active months). */
export function computeExtrasSummary(
  fromDate: string,
  toDate: string,
  db: LedgerDatabase
): {
  items: Array<{ extra: ExtraItem; occurrences: number; totalPaise: Paise }>;
  totalIncomePaise: Paise;
  totalExpensePaise: Paise;
} {
  const months = listMonthsInRange(fromDate, toDate);
  const items: Array<{ extra: ExtraItem; occurrences: number; totalPaise: Paise }> = [];
  let totalIncomePaise = 0;
  let totalExpensePaise = 0;

  for (const extra of db.extras ?? []) {
    if (!extra.active) continue;
    let occurrences = 0;
    if (extra.frequency === 'one_time') {
      if (extra.date >= fromDate && extra.date <= toDate) occurrences = 1;
    } else {
      const startMonth = extra.date.slice(0, 7);
      occurrences = months.filter((m) => m >= startMonth).length;
    }
    if (occurrences === 0) continue;
    const totalPaise = lineTotalPaise(occurrences, extra.amountPaise || 0);
    if (extra.type === 'income') totalIncomePaise += totalPaise;
    else totalExpensePaise += totalPaise;
    items.push({ extra, occurrences, totalPaise });
  }

  return { items, totalIncomePaise, totalExpensePaise };
}

/**
 * Compute Profit Report over [fromDate, toDate]:
 * - Sales Revenue = Purchase Direct Sales Amount + Customer Monthly Billed Amount
 *   (strictly EXCLUDES Employee Supply Sheet Sales Amount so newspapers are never double-counted!)
 * - Expenses = Cash Book expenses + Cash Book-targeted extra expenses
 * - Extra Income = Cash Book-targeted extra income (bill-targeted extras are already inside Customer Monthly Billed!)
 * - Net Profit = Sales Revenue − Purchases − Salaries − Expenses + Extra Income
 */
export function computeProfitSummary(
  fromDate: string,
  toDate: string,
  db: LedgerDatabase
): ProfitSummary {
  const purchaseDates = new Set<string>();
  for (const p of db.purchases) {
    if (p.date >= fromDate && p.date <= toDate) purchaseDates.add(p.date);
  }
  let purchaseDirectSalesPaise = 0;
  for (const d of purchaseDates) {
    for (const row of computePurchaseRows(d, db)) {
      purchaseDirectSalesPaise += row.salesAmountPaise;
    }
  }

  let customerMonthlyBilledPaise = 0;
  const months = listMonthsInRange(fromDate, toDate);
  for (const monthISO of months) {
    for (const bill of computeAllMonthlyCustomerBills(monthISO, db)) {
      customerMonthlyBilledPaise += bill.netBillPaise;
    }
  }

  const salesPaise = purchaseDirectSalesPaise + customerMonthlyBilledPaise;

  let purchasesPaise = 0;
  for (const p of db.purchases) {
    if (p.date < fromDate || p.date > toDate) continue;
    const { rule } = resolveRateRule(p.publicationId, p.date, db.rateRules);
    const unitPurchase = rule?.purchaseRatePaise ?? rule?.ratePaise ?? 0;
    purchasesPaise += lineTotalPaise(p.quantity || 0, unitPurchase);
  }

  let salariesPaise = 0;
  for (const monthISO of months) {
    const sheet = computeSalarySheet(monthISO, db);
    salariesPaise += sheet.reduce(
      (sum, r) => sum + Math.max(0, r.baseSalaryPaise - r.absenceDeductionPaise),
      0
    );
  }

  const cashExpensesPaise = db.cashEntries
    .filter((c) => c.date >= fromDate && c.date <= toDate && c.type === 'expense')
    .reduce((sum, c) => sum + (c.amountPaise || 0), 0);

  // Only include cashbook-targeted extras here; bill-targeted extras are already inside customerMonthlyBilledPaise
  const extrasSummary = computeExtrasSummary(fromDate, toDate, db);
  const cashBookExtraIncomePaise = extrasSummary.items
    .filter((i) => i.extra.target === 'cashbook' && i.extra.type === 'income')
    .reduce((sum, i) => sum + i.totalPaise, 0);
  const cashBookExtraExpensePaise = extrasSummary.items
    .filter((i) => i.extra.target === 'cashbook' && i.extra.type === 'expense')
    .reduce((sum, i) => sum + i.totalPaise, 0);

  const expensesPaise = cashExpensesPaise + cashBookExtraExpensePaise;
  const extraIncomePaise = cashBookExtraIncomePaise;

  const profitPaise =
    salesPaise - purchasesPaise - salariesPaise - expensesPaise + extraIncomePaise;

  return {
    fromDate,
    toDate,
    purchaseDirectSalesPaise,
    customerMonthlyBilledPaise,
    salesPaise,
    purchasesPaise,
    salariesPaise,
    expensesPaise,
    extraIncomePaise,
    profitPaise,
  };
}
