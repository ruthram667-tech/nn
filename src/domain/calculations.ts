import type {
  AgencySettings,
  BasisPoints,
  CashBookEntry,
  CashBookHead,
  CashBookSummary,
  CommissionParty,
  CustomerBillingType,
  DashboardOverview,
  DashboardSummary,
  Employee,
  EmployeeSalesEntry,
  EmployeeSupplySheetRow,
  EmployeeSupplySheetSummary,
  ExtraItem,
  LedgerDatabase,
  MonthlyBillLineItem,
  MonthlyBillRecord,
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
  ReturnLogEntry,
  ReturnSourceType,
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
  const headById = new Map(heads.map((h) => [h.id, h]));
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

    const existingHead = e.headId ? headById.get(e.headId) : undefined;
    const customName = e.headName?.trim();
    const bucketKey =
      existingHead && !customName
        ? existingHead.id
        : customName
          ? `custom:${customName.toLowerCase()}`
          : existingHead?.id ?? 'custom:general';

    let bucket = byHeadMap.get(bucketKey);
    if (!bucket) {
      const displayName =
        customName || existingHead?.nameEn || existingHead?.nameTa || e.headId || 'General';
      bucket = {
        head:
          existingHead && !customName
            ? existingHead
            : {
                id: bucketKey,
                nameTa: displayName,
                nameEn: displayName,
                category: e.source === 'purchase_sales' ? 'collection' : 'other',
                defaultType: e.type,
                active: true,
              },
        incomePaise: 0,
        expensePaise: 0,
        count: 0,
      };
      byHeadMap.set(bucketKey, bucket);
    }

    if (e.type === 'income') bucket.incomePaise += e.amountPaise || 0;
    else bucket.expensePaise += e.amountPaise || 0;
    bucket.count += 1;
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
    .filter((s) => !s.deletedAt && s.date === date && s.publicationId === publicationId)
    .reduce((sum, s) => sum + (s.quantity || 0), 0);
  if (empSuppliedQty > 0) return empSuppliedQty;
  return (db.supplies ?? [])
    .filter((s) => !s.deletedAt && s.date === date && s.publicationId === publicationId)
    .reduce((sum, s) => sum + (s.quantity || 0), 0);
}

/**
 * Auto-sum Balance copies for Purchase screen from total returns on `date` for `publicationId`:
 * combines Supply Sheet employee returns (`db.employeeReturns`) + Returns screen logs (`db.returnLogs`),
 * deduplicating overlapping `(employeeId)` tuples cleanly without double-counting.
 */
export function computeAutoBalanceQty(
  date: string,
  publicationId: string,
  db: LedgerDatabase
): number {
  let total = 0;
  const empIdsSeen = new Set<string>();
  for (const er of db.employeeReturns ?? []) {
    if (er.deletedAt || er.date !== date || er.publicationId !== publicationId) continue;
    if ((er.quantity || 0) <= 0) continue;
    empIdsSeen.add(er.employeeId);
    total += er.quantity || 0;
  }
  for (const rl of db.returnLogs ?? []) {
    if (rl.deletedAt || rl.date !== date || rl.publicationId !== publicationId) continue;
    if ((rl.quantity || 0) <= 0) continue;
    if (rl.sourceType === 'employee' && empIdsSeen.has(rl.sourceId)) continue;
    total += rl.quantity || 0;
  }
  return total;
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

    const computedBalanceQty = computeAutoBalanceQty(date, pub.id, db);

    const isBalanceEdited =
      entry?.balanceOverride !== null && entry?.balanceOverride !== undefined;
    const balanceQty = isBalanceEdited ? (entry!.balanceOverride as number) : computedBalanceQty;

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
      computedBalanceQty,
      balanceQty,
      isBalanceEdited,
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

function computeUnifiedMonthBillingTotals(
  monthISO: string,
  db: LedgerDatabase
): {
  openingBalancePaise: Paise;
  customerMonthlyBilledPaise: Paise;
  currentCollectionPaise: Paise;
  billableCustomerCount: number;
} {
  const daysInMonth = getDaysInMonth(monthISO);
  const monthStart = `${monthISO}-01`;
  const monthEnd = `${monthISO}-${String(daysInMonth).padStart(2, '0')}`;

  const persistedByCustomer = new Map<string, MonthlyBillRecord>();
  for (const b of db.monthlyBills ?? []) {
    if (b.monthISO === monthISO && !b.deletedAt) {
      persistedByCustomer.set(b.customerId, b);
    }
  }

  const billableCustomers = [...db.parties]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.nameEn.localeCompare(b.nameEn))
    .filter((p) => p.active && (!p.isHome || db.settings.billIndividualHouseCustomers));

  let openingBalancePaise = 0;
  let customerMonthlyBilledPaise = 0;
  let currentCollectionPaise = 0;

  const accountedPaymentIds = new Set<string>();
  const accountedCustomerIds = new Set<string>();

  for (const party of billableCustomers) {
    accountedCustomerIds.add(party.id);
    const persisted = persistedByCustomer.get(party.id);
    if (persisted) {
      openingBalancePaise += persisted.previousUnpaidCarryOverPaise;
      // Single source of truth: ONLY currentMonthChargePaise counts toward monthly revenue
      customerMonthlyBilledPaise += persisted.currentMonthChargePaise;

      const linkedPayments = db.payments.filter(
        (p) => p.monthlyBillId === persisted.id && !p.deletedAt
      );
      const monthPayments = db.payments.filter(
        (p) =>
          p.partyId === party.id &&
          !p.deletedAt &&
          p.date >= monthStart &&
          p.date <= monthEnd
      );
      for (const p of monthPayments) accountedPaymentIds.add(p.id);
      const monthPaidSum = monthPayments.reduce((s, p) => s + (p.amountPaise || 0), 0);
      const linkedPaidSum = linkedPayments.reduce((s, p) => s + (p.amountPaise || 0), 0);
      const unlinkedBillPaid = Math.max(0, persisted.paidAmountPaise - linkedPaidSum);
      const paidMonthMatches = (persisted.paidAt ?? `${monthISO}-01`).slice(0, 7) === monthISO;
      currentCollectionPaise += monthPaidSum + (paidMonthMatches ? unlinkedBillPaid : 0);
    } else {
      const computed = computeMonthlyCustomerBill(party, monthISO, db);
      openingBalancePaise += computed.previousBalancePaise;
      customerMonthlyBilledPaise += computed.netBillPaise;
      currentCollectionPaise += computed.paidPaise;
      for (const p of computed.payments) accountedPaymentIds.add(p.id);
    }
  }

  // Include persisted monthly bills for customers deactivated mid-month so revenue stays exact
  for (const [custId, persisted] of persistedByCustomer.entries()) {
    if (accountedCustomerIds.has(custId)) continue;
    openingBalancePaise += persisted.previousUnpaidCarryOverPaise;
    customerMonthlyBilledPaise += persisted.currentMonthChargePaise;
    const monthPayments = db.payments.filter(
      (p) =>
        p.partyId === custId &&
        !p.deletedAt &&
        p.date >= monthStart &&
        p.date <= monthEnd &&
        !accountedPaymentIds.has(p.id)
    );
    const linkedPaidSum = db.payments
      .filter((p) => p.monthlyBillId === persisted.id && !p.deletedAt)
      .reduce((s, p) => s + (p.amountPaise || 0), 0);
    const unlinkedBillPaid = Math.max(0, persisted.paidAmountPaise - linkedPaidSum);
    const paidMonthMatches = (persisted.paidAt ?? `${monthISO}-01`).slice(0, 7) === monthISO;
    currentCollectionPaise +=
      monthPayments.reduce((s, p) => s + (p.amountPaise || 0), 0) +
      (paidMonthMatches ? unlinkedBillPaid : 0);
  }

  return {
    openingBalancePaise,
    customerMonthlyBilledPaise,
    currentCollectionPaise,
    billableCustomerCount: Math.max(billableCustomers.length, persistedByCustomer.size),
  };
}

/**
 * Compute the 6 Dashboard KPI cards for the selected date's month:
 * - Total Resources: Purchase Received copies in month (plus selected-day hint)
 * - Total Revenue: Purchase Direct Sales Amount + Customer Monthly Net Billed Amount
 *   (strictly excludes Employee Supply Sheet Sales Amount & rolled-over arrears!)
 * - Opening Balance: sum of customers' opening/carried-over balances entering the month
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

  const unified = computeUnifiedMonthBillingTotals(monthISO, db);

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

  const totalRevenuePaise = purchaseDirectSalesPaise + unified.customerMonthlyBilledPaise;
  const totalPaise = unified.openingBalancePaise + totalRevenuePaise;
  const closingBalancePaise = totalPaise - unified.currentCollectionPaise;

  return {
    date: selectedDate,
    monthISO,
    purchaseReceivedMonthQty,
    purchaseReceivedDayQty,
    purchaseDirectSalesPaise,
    customerMonthlyBilledPaise: unified.customerMonthlyBilledPaise,
    totalRevenuePaise,
    openingBalancePaise: unified.openingBalancePaise,
    currentCollectionPaise: unified.currentCollectionPaise,
    totalPaise,
    closingBalancePaise,
    billableCustomerCount: unified.billableCustomerCount,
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

/** Compute collections grouped by assigned/matched employee over [fromDate, toDate]. */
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

  const billPaymentCoveredIds = new Set<string>();
  const addToBucket = (empId: string, amountPaise: Paise, countDelta = 1) => {
    const emp = empById.get(empId);
    const existing = buckets.get(empId) ?? {
      employeeId: empId,
      employeeName: emp?.name ?? 'Unassigned',
      role: emp?.role ?? '—',
      count: 0,
      totalPaise: 0,
    };
    existing.count += countDelta;
    existing.totalPaise += amountPaise;
    buckets.set(empId, existing);
  };

  for (const pay of db.payments) {
    if (pay.deletedAt || pay.date < fromDate || pay.date > toDate) continue;
    if (pay.monthlyBillId) billPaymentCoveredIds.add(pay.monthlyBillId);
    const party = partyById.get(pay.partyId);
    const resolved = party ? resolveAssignedEmployee(party, db.employees ?? []) : undefined;
    const empId = pay.collectedByEmployeeId ?? resolved?.id ?? '__unassigned__';
    addToBucket(empId, pay.amountPaise || 0, 1);
  }

  // Also include directly marked PAID/partial MonthlyBillRecords that lack a separate PaymentEntry
  for (const bill of db.monthlyBills ?? []) {
    if (bill.deletedAt || bill.paidAmountPaise <= 0 || billPaymentCoveredIds.has(bill.id)) continue;
    const settleDate = bill.paidAt ? bill.paidAt.slice(0, 10) : `${bill.monthISO}-01`;
    if (settleDate < fromDate || settleDate > toDate) continue;
    const party = partyById.get(bill.customerId);
    const resolved = party ? resolveAssignedEmployee(party, db.employees ?? []) : undefined;
    const empId =
      bill.collectedByEmployeeId ?? bill.assignedEmployeeId ?? resolved?.id ?? '__unassigned__';
    addToBucket(empId, bill.paidAmountPaise, 1);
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
    customerMonthlyBilledPaise += computeUnifiedMonthBillingTotals(
      monthISO,
      db
    ).customerMonthlyBilledPaise;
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

// ============================================================================
// Schema v6 Pure Helpers: Location Matching, Purchase->CashBook Auto-Sync,
// Employee Sales Comparison, Bulk Parties, Standalone Returns, Monthly Bills
// ============================================================================

function normLocText(v: string | undefined | null): string {
  return (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Split an employee's comma/semicolon/slash separated area string into clean location labels. */
export function getEmployeeLocationsList(employee: Pick<Employee, 'area'>): string[] {
  return (employee.area ?? '')
    .split(/[,;|/\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Return true if an employee's assigned area list matches a customer's location string. */
export function employeeMatchesLocation(
  employee: Pick<Employee, 'area'>,
  customerLocation: string | undefined | null
): boolean {
  const target = normLocText(customerLocation);
  if (!target) return false;
  const empTokens = getEmployeeLocationsList(employee).map(normLocText).filter(Boolean);
  if (empTokens.length === 0) return false;
  const customerTokens = target
    .split(/[,;|/\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const et of empTokens) {
    if (et === target) return true;
    for (const ct of customerTokens) {
      if (ct === et) return true;
    }
  }
  return false;
}

/**
 * Resolve the responsible Employee for a Customer:
 *   1. Explicit `party.assignedEmployeeId` if present in `employees`.
 *   2. Automatic location match against active employees (`employee.area`).
 */
export function resolveAssignedEmployee(
  party: Pick<Party, 'assignedEmployeeId' | 'area'>,
  employees: Employee[]
): Employee | undefined {
  if (party.assignedEmployeeId) {
    const explicit = employees.find((e) => e.id === party.assignedEmployeeId);
    if (explicit) return explicit;
  }
  const activeEmps = employees.filter((e) => e.active && !e.deletedAt);
  for (const emp of activeEmps) {
    if (employeeMatchesLocation(emp, party.area)) {
      return emp;
    }
  }
  return undefined;
}

export interface CustomerLastMonthStatus {
  prevMonthISO: string;
  status: 'Paid' | 'Unpaid' | 'No Bill';
  pendingBalancePaise: Paise;
  prevMonthBalancePaise: Paise;
  rolledOverLabel: string | null;
}

/** Inspect last month's Paid / Unpaid indicator and current pending balance for a Customer. */
export function getCustomerLastMonthPaymentStatus(
  party: Party,
  referenceMonthISO: string,
  db: LedgerDatabase
): CustomerLastMonthStatus {
  const [y, m] = referenceMonthISO.split('-').map((n) => parseInt(n, 10));
  const prevDate = new Date(y, m - 2, 1);
  const prevMonthISO = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  const customerBills = (db.monthlyBills ?? []).filter(
    (b) => b.customerId === party.id && !b.deletedAt
  );
  const prevPersisted = customerBills.find((b) => b.monthISO === prevMonthISO);
  const refPersisted = customerBills.find((b) => b.monthISO === referenceMonthISO);

  // Active overall pending balance (never double-count ROLLED_OVER bills)
  const pendingBillsTotal = customerBills
    .filter((b) => b.status === 'PENDING')
    .reduce((sum, b) => sum + Math.max(0, b.balanceDuePaise), 0);

  let status: 'Paid' | 'Unpaid' | 'No Bill' = 'No Bill';
  let prevMonthBalancePaise = 0;

  if (prevPersisted) {
    prevMonthBalancePaise = Math.max(0, prevPersisted.balanceDuePaise);
    status = prevPersisted.status === 'PAID' || prevMonthBalancePaise <= 0 ? 'Paid' : 'Unpaid';
  } else {
    const computedPrev = computeMonthlyCustomerBill(party, prevMonthISO, db);
    const hadActivity =
      computedPrev.netBillPaise > 0 ||
      computedPrev.paidPaise > 0 ||
      party.openingBalancePaise > 0;
    if (hadActivity) {
      prevMonthBalancePaise = Math.max(0, computedPrev.closingBalancePaise);
      status = computedPrev.closingBalancePaise <= 0 ? 'Paid' : 'Unpaid';
    }
  }

  let pendingBalancePaise = pendingBillsTotal;
  if (customerBills.length === 0) {
    const currentComputed = computeMonthlyCustomerBill(party, referenceMonthISO, db);
    pendingBalancePaise = Math.max(0, currentComputed.closingBalancePaise);
  }

  let rolledOverLabel: string | null = null;
  if (refPersisted?.previousUnpaidCarryOverPaise && refPersisted.previousUnpaidCarryOverPaise > 0) {
    rolledOverLabel = `${refPersisted.rolledOverFromMonth ?? prevMonthISO} Unpaid`;
  } else if (status === 'Unpaid') {
    rolledOverLabel = `${prevMonthISO} Unpaid`;
  }

  return {
    prevMonthISO,
    status,
    pendingBalancePaise,
    prevMonthBalancePaise,
    rolledOverLabel,
  };
}

export interface EmployeeMatchedCustomerRow {
  customer: Party;
  assignedEmployee: Employee;
  matchedBy: 'explicit' | 'location';
  location: string;
  billingFrequency: CustomerBillingType;
  dailyQtyForPaper: number;
  amountPayablePaise: Paise;
  currentPaymentStatus: 'Paid' | 'Unpaid';
  pendingArrearsStatus: 'Paid' | 'Unpaid';
  pendingArrearsPaise: Paise;
  rolledOverLabel: string | null;
  persistedBill: MonthlyBillRecord | null;
  computedBill: MonthlyCustomerBill;
}

export interface EmployeeNewspaperCustomerGroup {
  publication: Publication | null;
  publicationName: string;
  customers: EmployeeMatchedCustomerRow[];
}

/**
 * Match Customers to `employee` (explicit assignment OR automatic location match)
 * and segregate them by Newspaper type with all 8 required Employee Drawer columns.
 */
export function matchCustomersForEmployee(
  employee: Employee,
  monthISO: string,
  db: LedgerDatabase
): {
  totalCustomers: number;
  groups: EmployeeNewspaperCustomerGroup[];
} {
  const pubMap = new Map(db.publications.map((p) => [p.id, p]));
  const billByCustomer = new Map<string, MonthlyBillRecord>();
  for (const b of db.monthlyBills ?? []) {
    if (b.monthISO === monthISO && !b.deletedAt) {
      billByCustomer.set(b.customerId, b);
    }
  }

  const matchedCustomers: Array<{
    customer: Party;
    matchedBy: 'explicit' | 'location';
  }> = [];

  for (const party of db.parties) {
    if (!party.active || party.deletedAt) continue;
    if (party.assignedEmployeeId === employee.id) {
      matchedCustomers.push({ customer: party, matchedBy: 'explicit' });
    } else if (!party.assignedEmployeeId && employeeMatchesLocation(employee, party.area)) {
      matchedCustomers.push({ customer: party, matchedBy: 'location' });
    }
  }

  const groupsMap = new Map<string, EmployeeNewspaperCustomerGroup>();
  const ensureGroup = (pub: Publication | null): EmployeeNewspaperCustomerGroup => {
    const key = pub ? pub.id : '__unassigned_paper__';
    let g = groupsMap.get(key);
    if (!g) {
      g = {
        publication: pub,
        publicationName: pub ? pub.nameEn?.trim() || pub.nameTa?.trim() || pub.id : 'Other / Unassigned Paper',
        customers: [],
      };
      groupsMap.set(key, g);
    }
    return g;
  };

  for (const { customer, matchedBy } of matchedCustomers) {
    const persistedBill = billByCustomer.get(customer.id) ?? null;
    const computedBill = computeMonthlyCustomerBill(customer, monthISO, db);
    const lastStatus = getCustomerLastMonthPaymentStatus(customer, monthISO, db);

    const amountPayablePaise = persistedBill
      ? Math.max(0, persistedBill.balanceDuePaise)
      : Math.max(0, computedBill.closingBalancePaise);
    const currentPaymentStatus: 'Paid' | 'Unpaid' = persistedBill
      ? persistedBill.status === 'PAID' || persistedBill.balanceDuePaise <= 0
        ? 'Paid'
        : 'Unpaid'
      : computedBill.closingBalancePaise <= 0 &&
          (computedBill.netBillPaise > 0 || computedBill.paidPaise > 0)
        ? 'Paid'
        : amountPayablePaise > 0
          ? 'Unpaid'
          : 'Paid';

    const pendingArrearsPaise = persistedBill
      ? Math.max(0, persistedBill.previousUnpaidCarryOverPaise)
      : lastStatus.prevMonthBalancePaise;
    const pendingArrearsStatus: 'Paid' | 'Unpaid' =
      pendingArrearsPaise > 0 ? 'Unpaid' : 'Paid';

    const assignedEntries = Object.entries(customer.defaultQty ?? {}).filter(
      ([, qty]) => (qty ?? 0) > 0
    );

    const makeRow = (dailyQtyForPaper: number): EmployeeMatchedCustomerRow => ({
      customer,
      assignedEmployee: employee,
      matchedBy,
      location: customer.area || '—',
      billingFrequency: customer.billingType ?? 'monthly',
      dailyQtyForPaper,
      amountPayablePaise,
      currentPaymentStatus,
      pendingArrearsStatus,
      pendingArrearsPaise,
      rolledOverLabel: lastStatus.rolledOverLabel,
      persistedBill,
      computedBill,
    });

    if (assignedEntries.length === 0) {
      ensureGroup(null).customers.push(makeRow(0));
    } else {
      for (const [pubId, qty] of assignedEntries) {
        const pub = pubMap.get(pubId) ?? null;
        ensureGroup(pub).customers.push(makeRow(qty));
      }
    }
  }

  const groups = [...groupsMap.values()].sort((a, b) => {
    if (!a.publication && !b.publication) return 0;
    if (!a.publication) return 1;
    if (!b.publication) return -1;
    return (
      a.publication.sortOrder - b.publication.sortOrder ||
      a.publicationName.localeCompare(b.publicationName)
    );
  });

  for (const g of groups) {
    g.customers.sort((a, b) =>
      (a.customer.nameEn || a.customer.nameTa).localeCompare(b.customer.nameEn || b.customer.nameTa)
    );
  }

  return {
    totalCustomers: matchedCustomers.length,
    groups,
  };
}

export interface EmployeeSalesComparisonRow {
  employeeId: string;
  prevPendingAmountPaise: Paise;
  fixedSalesAmountPaise: Paise;
  actualSalesAmountPaise: Paise;
  pendingAmountPaise: Paise;
  isPendingEdited: boolean;
  hasActualEntry: boolean;
  differencePaise: Paise;
}

export interface EmployeeSalesComparisonSummary {
  byEmployeeId: Record<string, EmployeeSalesComparisonRow>;
  totalPrevPendingAmountPaise: Paise;
  totalFixedSalesPaise: Paise;
  totalActualSalesPaise: Paise;
  totalPendingAmountPaise: Paise;
  totalDifferencePaise: Paise;
}

/**
 * Compare expected daily Sales (Sales × rate) vs actual cash handed over on `date`,
 * rolling cumulative Pending Amount forward day-by-day from prior dates (`d < date`)
 * so e.g. ₹30 pending on Monday automatically carries forward and displays on Tuesday.
 */
export function computeEmployeeSupplySalesComparison(
  date: string,
  publicationId: string,
  db: LedgerDatabase
): EmployeeSalesComparisonSummary {
  const sheet = computeEmployeeSupplySheet(date, publicationId, db);

  // Collect & roll forward prior dates (< date) for this publication
  const priorDatesSet = new Set<string>();
  const priorSupByDateEmp = new Map<string, number>();
  const priorRetByDateEmp = new Map<string, number>();
  const priorLogByDateEmp = new Map<string, EmployeeSalesEntry>();
  const priorEmpIds = new Set<string>();

  for (const s of db.employeeSupplies ?? []) {
    if (s.deletedAt || s.publicationId !== publicationId || s.date >= date) continue;
    priorDatesSet.add(s.date);
    priorEmpIds.add(s.employeeId);
    const k = `${s.date}|${s.employeeId}`;
    priorSupByDateEmp.set(k, (priorSupByDateEmp.get(k) ?? 0) + (s.quantity || 0));
  }
  for (const r of db.employeeReturns ?? []) {
    if (r.deletedAt || r.publicationId !== publicationId || r.date >= date) continue;
    priorDatesSet.add(r.date);
    priorEmpIds.add(r.employeeId);
    const k = `${r.date}|${r.employeeId}`;
    priorRetByDateEmp.set(k, (priorRetByDateEmp.get(k) ?? 0) + (r.quantity || 0));
  }
  for (const l of db.employeeSalesLogs ?? []) {
    if (l.deletedAt || l.publicationId !== publicationId || l.date >= date) continue;
    priorDatesSet.add(l.date);
    priorEmpIds.add(l.employeeId);
    priorLogByDateEmp.set(`${l.date}|${l.employeeId}`, l);
  }

  const runningPendingByEmp = new Map<string, Paise>();
  for (const d of [...priorDatesSet].sort()) {
    const { rule: priorRule } = resolveRateRule(publicationId, d, db.rateRules);
    const priorRate = priorRule?.ratePaise ?? 0;
    for (const empId of priorEmpIds) {
      const k = `${d}|${empId}`;
      const sup = priorSupByDateEmp.get(k) ?? 0;
      const ret = priorRetByDateEmp.get(k) ?? 0;
      const log = priorLogByDateEmp.get(k);
      if (sup === 0 && ret === 0 && !log) continue;

      const prev = runningPendingByEmp.get(empId) ?? 0;
      const daySalesQty = Math.max(0, sup - ret);
      const dayFixed = lineTotalPaise(daySalesQty, priorRate);
      const dayActual = log ? Math.max(0, log.actualSalesPaise) : 0;
      const nextPending =
        log?.pendingAmountPaise !== null && log?.pendingAmountPaise !== undefined
          ? Math.max(0, log.pendingAmountPaise)
          : Math.max(0, prev + dayFixed - dayActual);
      runningPendingByEmp.set(empId, nextPending);
    }
  }

  const actualByEmp = new Map<string, EmployeeSalesEntry>();
  for (const log of db.employeeSalesLogs ?? []) {
    if (log.date === date && log.publicationId === publicationId && !log.deletedAt) {
      actualByEmp.set(log.employeeId, log);
    }
  }

  const byEmployeeId: Record<string, EmployeeSalesComparisonRow> = {};
  let totalPrevPendingAmountPaise = 0;
  let totalFixedSalesPaise = 0;
  let totalActualSalesPaise = 0;
  let totalPendingAmountPaise = 0;

  if (sheet) {
    for (const row of sheet.rows) {
      const prevPendingAmountPaise = runningPendingByEmp.get(row.employee.id) ?? 0;
      const fixedSalesAmountPaise = lineTotalPaise(row.salesQty, sheet.ratePaise);
      const log = actualByEmp.get(row.employee.id);
      const hasActualEntry = Boolean(log);
      const actualSalesAmountPaise = log ? Math.max(0, log.actualSalesPaise) : 0;
      const isPendingEdited =
        log?.pendingAmountPaise !== null && log?.pendingAmountPaise !== undefined;
      const pendingAmountPaise = isPendingEdited
        ? Math.max(0, log!.pendingAmountPaise!)
        : Math.max(0, prevPendingAmountPaise + fixedSalesAmountPaise - actualSalesAmountPaise);
      totalPrevPendingAmountPaise += prevPendingAmountPaise;
      totalFixedSalesPaise += fixedSalesAmountPaise;
      totalActualSalesPaise += actualSalesAmountPaise;
      totalPendingAmountPaise += pendingAmountPaise;
      byEmployeeId[row.employee.id] = {
        employeeId: row.employee.id,
        prevPendingAmountPaise,
        fixedSalesAmountPaise,
        actualSalesAmountPaise,
        pendingAmountPaise,
        isPendingEdited,
        hasActualEntry,
        differencePaise: actualSalesAmountPaise - fixedSalesAmountPaise,
      };
    }
  }

  return {
    byEmployeeId,
    totalPrevPendingAmountPaise,
    totalFixedSalesPaise,
    totalActualSalesPaise,
    totalPendingAmountPaise,
    totalDifferencePaise: totalActualSalesPaise - totalFixedSalesPaise,
  };
}

export type EmployeePendingStatus = 'pending' | 'paid';

export interface EmployeePendingLedgerRow {
  id: string;
  date: string;
  employee: Employee;
  publication: Publication;
  suppliedQty: number;
  monthlyQty: number;
  returnQty: number;
  salesQty: number;
  ratePaise: Paise;
  expectedSalesPaise: Paise;
  actualSalesPaise: Paise;
  pendingPaise: Paise;
  isManualPending: boolean;
  status: EmployeePendingStatus;
  note?: string;
}

export interface EmployeePendingLedgerSummary {
  rows: EmployeePendingLedgerRow[];
  pendingRows: EmployeePendingLedgerRow[];
  paidRows: EmployeePendingLedgerRow[];
  totalPendingPaise: Paise;
  totalPaidPaise: Paise;
}

/**
 * Unified Employee Pending Amount ledger across all dates.
 * - Pending rows: pendingPaise > 0 (from daily Supply Sheet shortfall or manual Pending entries).
 * - Once marked Paid (pendingAmountPaise = 0 and actualSalesPaise settled), pendingPaise becomes 0
 *   and status transitions to 'paid', automatically removing the entry from pendingRows.
 */
export function computeEmployeePendingLedger(
  db: LedgerDatabase
): EmployeePendingLedgerSummary {
  const empById = new Map((db.employees ?? []).map((e) => [e.id, e]));
  const pubById = new Map((db.publications ?? []).map((p) => [p.id, p]));

  type CellAcc = {
    date: string;
    employeeId: string;
    publicationId: string;
    suppliedQty: number;
    returnQty: number;
    log?: (LedgerDatabase['employeeSalesLogs'] extends Array<infer T> ? T : never);
  };

  const cells = new Map<string, CellAcc>();
  const touch = (date: string, employeeId: string, publicationId: string): CellAcc => {
    const k = `${date}::${employeeId}::${publicationId}`;
    let acc = cells.get(k);
    if (!acc) {
      acc = { date, employeeId, publicationId, suppliedQty: 0, returnQty: 0 };
      cells.set(k, acc);
    }
    return acc;
  };

  for (const s of db.employeeSupplies ?? []) {
    if (s.deletedAt || s.quantity <= 0) continue;
    touch(s.date, s.employeeId, s.publicationId).suppliedQty += s.quantity;
  }
  for (const r of db.employeeReturns ?? []) {
    if (r.deletedAt || r.quantity <= 0) continue;
    touch(r.date, r.employeeId, r.publicationId).returnQty += r.quantity;
  }
  for (const l of db.employeeSalesLogs ?? []) {
    if (l.deletedAt) continue;
    touch(l.date, l.employeeId, l.publicationId).log = l;
  }

  const monthlyCache = new Map<string, Map<string, { qty: number; customerCount: number }>>();
  const getMonthlyFor = (date: string, employee: Employee) => {
    const ck = `${date}::${employee.id}`;
    let m = monthlyCache.get(ck);
    if (!m) {
      m = computeEmployeeMonthlySupplyByPub(employee, date, db);
      monthlyCache.set(ck, m);
    }
    return m;
  };

  const rows: EmployeePendingLedgerRow[] = [];
  for (const [key, cell] of cells.entries()) {
    const employee = empById.get(cell.employeeId);
    const publication = pubById.get(cell.publicationId);
    if (!employee || employee.deletedAt || !publication || publication.deletedAt) continue;

    const { rule } = resolveRateRule(cell.publicationId, cell.date, db.rateRules);
    const ratePaise = rule?.ratePaise ?? 0;
    const monthlyQty = getMonthlyFor(cell.date, employee).get(cell.publicationId)?.qty ?? 0;
    const salesQty = Math.max(0, cell.suppliedQty - monthlyQty - cell.returnQty);
    const expectedSalesPaise = lineTotalPaise(salesQty, ratePaise);
    const actualSalesPaise = cell.log ? Math.max(0, cell.log.actualSalesPaise) : 0;
    const isManualPending =
      cell.log?.pendingAmountPaise !== null && cell.log?.pendingAmountPaise !== undefined;
    const pendingPaise = isManualPending
      ? Math.max(0, cell.log!.pendingAmountPaise!)
      : Math.max(0, expectedSalesPaise - actualSalesPaise);

    // Ignore empty zero-activity placeholder rows unless explicitly settled (pendingAmountPaise === 0)
    const hasActivity =
      cell.suppliedQty > 0 ||
      cell.returnQty > 0 ||
      actualSalesPaise > 0 ||
      isManualPending;
    if (!hasActivity) continue;

    const status: EmployeePendingStatus = pendingPaise > 0 ? 'pending' : 'paid';
    rows.push({
      id: key,
      date: cell.date,
      employee,
      publication,
      suppliedQty: cell.suppliedQty,
      monthlyQty,
      returnQty: cell.returnQty,
      salesQty,
      ratePaise,
      expectedSalesPaise,
      actualSalesPaise,
      pendingPaise,
      isManualPending,
      status,
      note: cell.log?.note,
    });
  }

  rows.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      a.employee.name.localeCompare(b.employee.name) ||
      a.publication.sortOrder - b.publication.sortOrder
  );

  const pendingRows = rows.filter((r) => r.status === 'pending');
  const paidRows = rows.filter((r) => r.status === 'paid');
  const totalPendingPaise = pendingRows.reduce((s, r) => s + r.pendingPaise, 0);
  const totalPaidPaise = paidRows.reduce((s, r) => s + r.actualSalesPaise, 0);

  return {
    rows,
    pendingRows,
    paidRows,
    totalPendingPaise,
    totalPaidPaise,
  };
}

export interface EmployeeDailyPubRow {
  publication: Publication;
  ratePaise: Paise;
  suppliedQty: number;
  monthlyQty: number;
  monthlyCustomerCount: number;
  returnQty: number;
  /** Auto-calculated: max(0, suppliedQty - monthlyQty - returnQty) */
  salesQty: number;
  /** True when suppliedQty > 0 and monthlyQty + returnQty > suppliedQty */
  overDeducted: boolean;
  /** Auto-calculated: salesQty * ratePaise */
  amountPaise: Paise;
  paidPaise: Paise;
  pendingPaise: Paise;
  isManualPending: boolean;
}

export interface EmployeeDailyBreakdown {
  employee: Employee;
  date: string;
  rows: EmployeeDailyPubRow[];
  totalSuppliedQty: number;
  totalMonthlyQty: number;
  totalReturnQty: number;
  totalSalesQty: number;
  totalAmountPaise: Paise;
  totalPaidPaise: Paise;
  totalPendingPaise: Paise;
  /** Period totals from monthStart (YYYY-MM-01) through `date` */
  periodSuppliedQty: number;
  periodMonthlyQty: number;
  periodReturnQty: number;
  periodSalesQty: number;
  periodAmountPaise: Paise;
  periodPaidPaise: Paise;
  periodPendingPaise: Paise;
}

/**
 * Compute per-publication monthly customer copies assigned to `employee` on `date`.
 * - Includes active, non-deleted, non-home Customers with billingType === 'monthly'
 *   whose assigned employee (explicit or location match) is `employee`.
 * - Excludes deliveries skipped on `date` (whole-day or per-paper via `skippedDeliveries`).
 */
export function computeEmployeeMonthlySupplyByPub(
  employee: Employee,
  date: string,
  db: LedgerDatabase
): Map<string, { qty: number; customerCount: number }> {
  const result = new Map<string, { qty: number; customerCount: number }>();
  const skipped = db.skippedDeliveries ?? [];
  for (const party of db.parties ?? []) {
    if (!party.active || party.deletedAt || party.isHome) continue;
    if ((party.billingType ?? 'monthly') !== 'monthly') continue;
    const assigned = resolveAssignedEmployee(party, db.employees ?? []);
    if (!assigned || assigned.id !== employee.id) continue;

    for (const [pubId, qty] of Object.entries(party.defaultQty ?? {})) {
      const safeQty = Math.max(0, Math.trunc(qty || 0));
      if (safeQty <= 0) continue;
      const { skippedAll, skippedPaper } = isDeliverySkipped(skipped, party.id, date, pubId);
      if (skippedAll || skippedPaper) continue;
      const prev = result.get(pubId) ?? { qty: 0, customerCount: 0 };
      result.set(pubId, {
        qty: prev.qty + safeQty,
        customerCount: prev.customerCount + 1,
      });
    }
  }
  return result;
}

/**
 * Compute the Parties-style daily & month-to-date breakdown for an Employee:
 * - Monthly Supply = sum of assigned active monthly customers' daily qty (minus skipped days).
 * - Sales = max(0, Supplied - Monthly - Return).
 * - Amount = Sales * newspaper selling rate.
 * - Pending Balance = Amount - Paid (or manual pending override if explicitly set).
 */
export function computeEmployeeDailyBreakdown(
  employee: Employee,
  date: string,
  db: LedgerDatabase
): EmployeeDailyBreakdown {
  const monthStart = `${date.slice(0, 7)}-01`;
  const activePubs = [...(db.publications ?? [])]
    .filter((p) => p.active && !p.deletedAt)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const pubIdsShown = new Set(activePubs.map((p) => p.id));
  const extraPubs: Publication[] = [];
  const pubMap = new Map((db.publications ?? []).map((p) => [p.id, p]));

  const suppliedByPub = new Map<string, number>();
  const returnByPub = new Map<string, number>();
  const logByPub = new Map<string, (LedgerDatabase['employeeSalesLogs'] extends Array<infer T> ? T : never)>();
  const activeDates = new Set<string>([date]);

  for (const s of db.employeeSupplies ?? []) {
    if (s.deletedAt || s.employeeId !== employee.id) continue;
    if (s.date >= monthStart && s.date <= date) activeDates.add(s.date);
    if (s.date === date) {
      suppliedByPub.set(s.publicationId, (suppliedByPub.get(s.publicationId) ?? 0) + (s.quantity || 0));
      if (!pubIdsShown.has(s.publicationId) && s.quantity > 0) {
        const pub = pubMap.get(s.publicationId);
        if (pub && !pub.deletedAt) {
          pubIdsShown.add(pub.id);
          extraPubs.push(pub);
        }
      }
    }
  }
  for (const r of db.employeeReturns ?? []) {
    if (r.deletedAt || r.employeeId !== employee.id) continue;
    if (r.date >= monthStart && r.date <= date) activeDates.add(r.date);
    if (r.date === date) {
      returnByPub.set(r.publicationId, (returnByPub.get(r.publicationId) ?? 0) + (r.quantity || 0));
      if (!pubIdsShown.has(r.publicationId) && r.quantity > 0) {
        const pub = pubMap.get(r.publicationId);
        if (pub && !pub.deletedAt) {
          pubIdsShown.add(pub.id);
          extraPubs.push(pub);
        }
      }
    }
  }
  for (const l of db.employeeSalesLogs ?? []) {
    if (l.deletedAt || l.employeeId !== employee.id) continue;
    if (l.date >= monthStart && l.date <= date) activeDates.add(l.date);
    if (l.date === date) {
      logByPub.set(l.publicationId, l);
      if (!pubIdsShown.has(l.publicationId) && (l.actualSalesPaise > 0 || (l.pendingAmountPaise ?? 0) > 0)) {
        const pub = pubMap.get(l.publicationId);
        if (pub && !pub.deletedAt) {
          pubIdsShown.add(pub.id);
          extraPubs.push(pub);
        }
      }
    }
  }

  const allPubs = [...activePubs, ...extraPubs];
  const monthlyByPub = computeEmployeeMonthlySupplyByPub(employee, date, db);

  let totalSuppliedQty = 0;
  let totalMonthlyQty = 0;
  let totalReturnQty = 0;
  let totalSalesQty = 0;
  let totalAmountPaise = 0;
  let totalPaidPaise = 0;
  let totalPendingPaise = 0;

  const rows: EmployeeDailyPubRow[] = allPubs.map((publication) => {
    const { rule } = resolveRateRule(publication.id, date, db.rateRules);
    const ratePaise = rule?.ratePaise ?? 0;
    const suppliedQty = suppliedByPub.get(publication.id) ?? 0;
    const monthlyInfo = monthlyByPub.get(publication.id) ?? { qty: 0, customerCount: 0 };
    const returnQty = returnByPub.get(publication.id) ?? 0;
    const rawSalesQty = suppliedQty - monthlyInfo.qty - returnQty;
    const salesQty = Math.max(0, rawSalesQty);
    const overDeducted = suppliedQty > 0 && rawSalesQty < 0;
    const amountPaise = lineTotalPaise(salesQty, ratePaise);
    const log = logByPub.get(publication.id);
    const paidPaise = log ? Math.max(0, log.actualSalesPaise) : 0;
    const isManualPending =
      log?.pendingAmountPaise !== null && log?.pendingAmountPaise !== undefined;
    const pendingPaise = isManualPending
      ? Math.max(0, log!.pendingAmountPaise!)
      : Math.max(0, amountPaise - paidPaise);

    totalSuppliedQty += suppliedQty;
    totalMonthlyQty += monthlyInfo.qty;
    totalReturnQty += returnQty;
    totalSalesQty += salesQty;
    totalAmountPaise += amountPaise;
    totalPaidPaise += paidPaise;
    totalPendingPaise += pendingPaise;

    return {
      publication,
      ratePaise,
      suppliedQty,
      monthlyQty: monthlyInfo.qty,
      monthlyCustomerCount: monthlyInfo.customerCount,
      returnQty,
      salesQty,
      overDeducted,
      amountPaise,
      paidPaise,
      pendingPaise,
      isManualPending,
    };
  });

  // Compute month-to-date period totals across dates with activity (plus selectedDate)
  let periodSuppliedQty = 0;
  let periodMonthlyQty = 0;
  let periodReturnQty = 0;
  let periodSalesQty = 0;
  let periodAmountPaise = 0;
  let periodPaidPaise = 0;
  let periodPendingPaise = 0;

  for (const d of activeDates) {
    if (d === date) {
      periodSuppliedQty += totalSuppliedQty;
      periodMonthlyQty += totalMonthlyQty;
      periodReturnQty += totalReturnQty;
      periodSalesQty += totalSalesQty;
      periodAmountPaise += totalAmountPaise;
      periodPaidPaise += totalPaidPaise;
      periodPendingPaise += totalPendingPaise;
      continue;
    }
    const dayMonthly = computeEmployeeMonthlySupplyByPub(employee, d, db);
    const daySup = new Map<string, number>();
    const dayRet = new Map<string, number>();
    const dayLog = new Map<string, (LedgerDatabase['employeeSalesLogs'] extends Array<infer T> ? T : never)>();
    const dayPubs = new Set<string>();
    for (const s of db.employeeSupplies ?? []) {
      if (!s.deletedAt && s.employeeId === employee.id && s.date === d) {
        daySup.set(s.publicationId, (daySup.get(s.publicationId) ?? 0) + (s.quantity || 0));
        dayPubs.add(s.publicationId);
      }
    }
    for (const r of db.employeeReturns ?? []) {
      if (!r.deletedAt && r.employeeId === employee.id && r.date === d) {
        dayRet.set(r.publicationId, (dayRet.get(r.publicationId) ?? 0) + (r.quantity || 0));
        dayPubs.add(r.publicationId);
      }
    }
    for (const l of db.employeeSalesLogs ?? []) {
      if (!l.deletedAt && l.employeeId === employee.id && l.date === d) {
        dayLog.set(l.publicationId, l);
        dayPubs.add(l.publicationId);
      }
    }
    for (const pubId of dayPubs) {
      const sup = daySup.get(pubId) ?? 0;
      const mon = dayMonthly.get(pubId)?.qty ?? 0;
      const ret = dayRet.get(pubId) ?? 0;
      const sales = Math.max(0, sup - mon - ret);
      const { rule } = resolveRateRule(pubId, d, db.rateRules);
      const amt = lineTotalPaise(sales, rule?.ratePaise ?? 0);
      const log = dayLog.get(pubId);
      const paid = log ? Math.max(0, log.actualSalesPaise) : 0;
      const pend =
        log?.pendingAmountPaise !== null && log?.pendingAmountPaise !== undefined
          ? Math.max(0, log.pendingAmountPaise)
          : Math.max(0, amt - paid);

      periodSuppliedQty += sup;
      periodMonthlyQty += mon;
      periodReturnQty += ret;
      periodSalesQty += sales;
      periodAmountPaise += amt;
      periodPaidPaise += paid;
      periodPendingPaise += pend;
    }
  }

  return {
    employee,
    date,
    rows,
    totalSuppliedQty,
    totalMonthlyQty,
    totalReturnQty,
    totalSalesQty,
    totalAmountPaise,
    totalPaidPaise,
    totalPendingPaise,
    periodSuppliedQty,
    periodMonthlyQty,
    periodReturnQty,
    periodSalesQty,
    periodAmountPaise,
    periodPaidPaise,
    periodPendingPaise,
  };
}

export interface EmployeeDirectoryStats {
  employee: Employee;
  locations: string[];
  customerCount: number;
  dailySuppliedQty: number;
  dailyMonthlyQty: number;
  dailyReturnQty: number;
  dailySalesQty: number;
  dailyExpectedSalesPaise: Paise;
  dailyActualSalesPaise: Paise;
  dailyPendingPaise: Paise;
  totalCollectedPaise: Paise;
}

/** Compute Employee Directory metrics (locations, customer count, supplied - monthly sales, collected bills total). */
export function computeEmployeeDirectoryStats(
  date: string,
  db: LedgerDatabase
): EmployeeDirectoryStats[] {
  const activeEmps = [...(db.employees ?? [])]
    .filter((e) => !e.deletedAt)
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));

  const monthISO = date.slice(0, 7);
  const daysInMonth = getDaysInMonth(monthISO);
  const collections = computeEmployeeCollections(
    `${monthISO}-01`,
    `${monthISO}-${String(daysInMonth).padStart(2, '0')}`,
    db
  );
  const collectedByEmp = new Map(collections.map((c) => [c.employeeId, c.totalPaise]));

  // Pre-compute customer count once per active party via resolveAssignedEmployee
  const customerCountByEmp = new Map<string, number>();
  for (const party of db.parties) {
    if (!party.active || party.deletedAt) continue;
    const matched = resolveAssignedEmployee(party, db.employees ?? []);
    if (matched) {
      customerCountByEmp.set(matched.id, (customerCountByEmp.get(matched.id) ?? 0) + 1);
    }
  }

  return activeEmps.map((employee) => {
    const breakdown = computeEmployeeDailyBreakdown(employee, date, db);
    return {
      employee,
      locations: getEmployeeLocationsList(employee),
      customerCount: customerCountByEmp.get(employee.id) ?? 0,
      dailySuppliedQty: breakdown.totalSuppliedQty,
      dailyMonthlyQty: breakdown.totalMonthlyQty,
      dailyReturnQty: breakdown.totalReturnQty,
      dailySalesQty: breakdown.totalSalesQty,
      dailyExpectedSalesPaise: breakdown.totalAmountPaise,
      dailyActualSalesPaise: breakdown.totalPaidPaise,
      dailyPendingPaise: breakdown.totalPendingPaise,
      totalCollectedPaise: collectedByEmp.get(employee.id) ?? 0,
    };
  });
}

/** Deterministic Cash Book ID for Purchase Direct Sales auto-sync on a given date. */
export function purchaseSalesCashEntryId(date: string): string {
  return `cb-pur-sales-${date}`;
}

/**
 * Automatically synchronize the calculated daily Purchase Direct Sales Amount into
 * Cash Book -> Income without ever creating duplicate rows for the same date.
 */
export function reconcilePurchaseSalesCashEntry(
  date: string,
  db: LedgerDatabase,
  nowISO = new Date().toISOString()
): { cashEntries: CashBookEntry[]; changed: boolean } {
  const entryId = purchaseSalesCashEntryId(date);
  const purchaseRows = computePurchaseRows(date, db);
  const totalSalesPaise = purchaseRows.reduce((sum, r) => sum + (r.salesAmountPaise || 0), 0);

  const existingIdx = db.cashEntries.findIndex((c) => c.id === entryId);
  const existing = existingIdx >= 0 ? db.cashEntries[existingIdx] : null;

  if (totalSalesPaise <= 0) {
    if (!existing) return { cashEntries: db.cashEntries, changed: false };
    return {
      cashEntries: db.cashEntries.filter((c) => c.id !== entryId),
      changed: true,
    };
  }

  if (
    existing &&
    existing.amountPaise === totalSalesPaise &&
    existing.source === 'purchase_sales' &&
    existing.date === date &&
    existing.type === 'income'
  ) {
    return { cashEntries: db.cashEntries, changed: false };
  }

  const nextEntry: CashBookEntry = {
    id: entryId,
    date,
    type: 'income',
    headId: existing?.headId ?? '',
    headName: 'Purchase Direct Sales',
    source: 'purchase_sales',
    description: `Purchase Daily Paper Sales (${formatDateIN(date)})`,
    amountPaise: totalSalesPaise,
    createdAt: existing?.createdAt ?? nowISO,
    updatedAt: nowISO,
  };

  if (existingIdx >= 0) {
    return {
      cashEntries: db.cashEntries.map((c, idx) => (idx === existingIdx ? nextEntry : c)),
      changed: true,
    };
  }
  return {
    cashEntries: [...db.cashEntries, nextEntry],
    changed: true,
  };
}

export interface CommissionPartySummary {
  party: CommissionParty;
  fromDate: string;
  toDate: string;
  openingBalancePaise: Paise;
  dailySupplyQty: number;
  totalSuppliedQty: number;
  totalReturnedQty: number;
  netSuppliedQty: number;
  grossPaise: Paise;
  commissionPaise: Paise;
  returnCreditPaise: Paise;
  netPayablePaise: Paise;
  totalPaidPaise: Paise;
  pendingBalancePaise: Paise;
}

/**
 * Compute bulk supply, standalone party returns, commission calculation, payments,
 * and pending balance for a dedicated Commission Party (strictly zero salary fields).
 */
export function computeCommissionPartySummary(
  party: CommissionParty,
  fromDate: string,
  toDate: string,
  db: LedgerDatabase,
  focusDate?: string
): CommissionPartySummary {
  const targetFocus = focusDate ?? toDate;
  const supplies = (db.partySupplies ?? []).filter(
    (s) => s.partyId === party.id && !s.deletedAt && s.date >= party.openingBalanceDate
  );
  const returns = (db.returnLogs ?? []).filter(
    (r) =>
      r.sourceType === 'party' &&
      r.sourceId === party.id &&
      !r.deletedAt &&
      r.date >= party.openingBalanceDate
  );
  const payments = (db.partyPayments ?? []).filter(
    (p) => p.partyId === party.id && !p.deletedAt && p.date >= party.openingBalanceDate
  );

  const calcNetForEntry = (pubId: string, date: string, qty: number, isReturn: boolean) => {
    const { rule } = resolveRateRule(pubId, date, db.rateRules);
    const ratePaise = rule?.ratePaise ?? 0;
    const gross = lineTotalPaise(qty, ratePaise);
    const comm = mulBps(gross, party.commissionBps);
    if (!isReturn) {
      return { gross, comm, net: gross - comm };
    }
    const retCredit =
      db.settings.returnCreditBasis === 'net_after_commission' ? gross - comm : gross;
    return { gross, comm: 0, net: -retCredit };
  };

  let openingBalancePaise = party.openingBalancePaise;
  for (const s of supplies) {
    if (s.date < fromDate) {
      openingBalancePaise += calcNetForEntry(s.publicationId, s.date, s.quantity, false).net;
    }
  }
  for (const r of returns) {
    if (r.date < fromDate) {
      openingBalancePaise += calcNetForEntry(r.publicationId, r.date, r.quantity, true).net;
    }
  }
  for (const p of payments) {
    if (p.date < fromDate) {
      openingBalancePaise -= p.amountPaise || 0;
    }
  }

  let dailySupplyQty = 0;
  let totalSuppliedQty = 0;
  let totalReturnedQty = 0;
  let grossPaise = 0;
  let commissionPaise = 0;
  let returnCreditPaise = 0;

  for (const s of supplies) {
    if (s.date === targetFocus) dailySupplyQty += s.quantity || 0;
    if (s.date >= fromDate && s.date <= toDate) {
      totalSuppliedQty += s.quantity || 0;
      const calc = calcNetForEntry(s.publicationId, s.date, s.quantity, false);
      grossPaise += calc.gross;
      commissionPaise += calc.comm;
    }
  }

  for (const r of returns) {
    if (r.date >= fromDate && r.date <= toDate) {
      totalReturnedQty += r.quantity || 0;
      const calc = calcNetForEntry(r.publicationId, r.date, r.quantity, true);
      returnCreditPaise += Math.abs(calc.net);
    }
  }

  const totalPaidPaise = payments
    .filter((p) => p.date >= fromDate && p.date <= toDate)
    .reduce((sum, p) => sum + (p.amountPaise || 0), 0);

  const netPayablePaise = grossPaise - commissionPaise - returnCreditPaise;
  const pendingBalancePaise = openingBalancePaise + netPayablePaise - totalPaidPaise;

  return {
    party,
    fromDate,
    toDate,
    openingBalancePaise,
    dailySupplyQty,
    totalSuppliedQty,
    totalReturnedQty,
    netSuppliedQty: totalSuppliedQty - totalReturnedQty,
    grossPaise,
    commissionPaise,
    returnCreditPaise,
    netPayablePaise,
    totalPaidPaise,
    pendingBalancePaise,
  };
}

/** Recalculate MonthlyBillRecord amounts immediately when `serviceChargePaise` or `paidAmountPaise` changes. */
export function recalculateMonthlyBillRecord(
  bill: MonthlyBillRecord,
  updates: {
    serviceChargePaise?: Paise;
    paidAmountPaise?: Paise;
    status?: MonthlyBillRecord['status'];
    paidAt?: string;
    collectedByEmployeeId?: string;
  },
  nowISO = new Date().toISOString()
): MonthlyBillRecord {
  const serviceChargePaise =
    updates.serviceChargePaise !== undefined
      ? Math.max(0, Math.trunc(updates.serviceChargePaise))
      : bill.serviceChargePaise;
  const paidAmountPaise =
    updates.paidAmountPaise !== undefined
      ? Math.max(0, Math.trunc(updates.paidAmountPaise))
      : bill.paidAmountPaise;
  const currentMonthChargePaise = bill.paperTotalPaise + serviceChargePaise;
  const totalAmountDuePaise = currentMonthChargePaise + bill.previousUnpaidCarryOverPaise;
  const balanceDuePaise = totalAmountDuePaise - paidAmountPaise;

  let nextStatus: MonthlyBillRecord['status'] = updates.status ?? bill.status;
  if (nextStatus !== 'ROLLED_OVER') {
    if (balanceDuePaise <= 0 && (paidAmountPaise > 0 || totalAmountDuePaise === 0)) {
      nextStatus = 'PAID';
    } else if (nextStatus === 'PAID' && balanceDuePaise > 0) {
      nextStatus = 'PENDING';
    }
  }

  return {
    ...bill,
    serviceChargePaise,
    currentMonthChargePaise,
    totalAmountDuePaise,
    paidAmountPaise,
    balanceDuePaise,
    status: nextStatus,
    paidAt: nextStatus === 'PAID' ? updates.paidAt ?? bill.paidAt ?? nowISO : undefined,
    collectedByEmployeeId:
      updates.collectedByEmployeeId !== undefined
        ? updates.collectedByEmployeeId
        : bill.collectedByEmployeeId,
    updatedAt: nowISO,
  };
}

/**
 * Explicitly generate Monthly Bills (Month 1, Month 2, etc.) in `PENDING` state.
 * - `paperTotal = sum(dailyRate * billedDays)` (equals `paperCost * actualDaysInMonth` across 28/29/30/31 days when unskipped)
 * - `serviceCharge` starts at existing bill's `serviceChargePaise` (or 0) and is editable later
 * - Carries forward unpaid balance from prior PENDING bill into `previousUnpaidCarryOverPaise` and marks the prior bill `ROLLED_OVER`.
 */
export function buildOrRolloverMonthlyBills(params: {
  monthISO: string;
  customerIds?: string[];
  defaultServiceChargePaise?: Paise;
  db: LedgerDatabase;
  nowISO?: string;
}): {
  monthlyBills: MonthlyBillRecord[];
  createdCount: number;
  rolledOverCount: number;
} {
  const { monthISO, customerIds, defaultServiceChargePaise = 0, db, nowISO = new Date().toISOString() } =
    params;
  const daysInMonth = getDaysInMonth(monthISO);
  const existingBills = [...(db.monthlyBills ?? [])];
  const targetIdSet = customerIds ? new Set(customerIds) : null;

  const billableCustomers = db.parties.filter(
    (p) =>
      p.active &&
      !p.deletedAt &&
      (!p.isHome || db.settings.billIndividualHouseCustomers) &&
      (!targetIdSet || targetIdSet.has(p.id))
  );

  const byId = new Map(existingBills.map((b) => [b.id, b]));
  let createdCount = 0;
  let rolledOverCount = 0;

  for (const customer of billableCustomers) {
    const existingForMonth = existingBills.find(
      (b) => b.customerId === customer.id && b.monthISO === monthISO && !b.deletedAt
    );

    // Do not silently overwrite an already-paid or rolled-over bill
    if (existingForMonth && existingForMonth.status !== 'PENDING') {
      continue;
    }

    const computed = computeMonthlyCustomerBill(customer, monthISO, db);
    const items: MonthlyBillLineItem[] = computed.lines.map((l) => ({
      publicationId: l.publication.id,
      publicationName: l.publication.nameEn?.trim() || l.publication.nameTa?.trim() || l.publication.id,
      dailyQty: l.dailyQty,
      daysInMonth,
      billedDays: l.billedDays,
      unitRatePaise: l.ratePaise,
      lineTotalPaise: l.netPaise,
    }));

    const paperCostPaise = Object.entries(customer.defaultQty ?? {}).reduce((sum, [pubId, qty]) => {
      if ((qty ?? 0) <= 0) return sum;
      const { rule } = resolveRateRule(pubId, `${monthISO}-01`, db.rateRules);
      return sum + lineTotalPaise(qty, rule?.ratePaise ?? 0);
    }, 0);
    const paperTotalPaise = Math.max(0, computed.netBillPaise);

    // Find latest prior persisted bill strictly before monthISO
    const priorBills = [...byId.values()]
      .filter((b) => b.customerId === customer.id && b.monthISO < monthISO && !b.deletedAt)
      .sort((a, b) => b.monthISO.localeCompare(a.monthISO));
    const latestPrior = priorBills[0];

    let previousUnpaidCarryOverPaise = 0;
    let rolledOverFromBillId: string | undefined;
    let rolledOverFromMonth: string | undefined;

    if (latestPrior) {
      if (latestPrior.status === 'PENDING' && latestPrior.balanceDuePaise > 0) {
        previousUnpaidCarryOverPaise = latestPrior.balanceDuePaise;
        rolledOverFromBillId = latestPrior.id;
        rolledOverFromMonth = latestPrior.monthISO;
        byId.set(latestPrior.id, {
          ...latestPrior,
          status: 'ROLLED_OVER',
          updatedAt: nowISO,
        });
        rolledOverCount += 1;
      } else if (latestPrior.status === 'ROLLED_OVER') {
        previousUnpaidCarryOverPaise = latestPrior.balanceDuePaise;
        rolledOverFromBillId = latestPrior.id;
        rolledOverFromMonth = latestPrior.monthISO;
      }
    } else {
      previousUnpaidCarryOverPaise = computed.previousBalancePaise;
    }

    const serviceChargePaise = existingForMonth
      ? existingForMonth.serviceChargePaise
      : Math.max(0, Math.trunc(defaultServiceChargePaise));
    const currentMonthChargePaise = paperTotalPaise + serviceChargePaise;
    const totalAmountDuePaise = currentMonthChargePaise + previousUnpaidCarryOverPaise;
    const paidAmountPaise = existingForMonth
      ? existingForMonth.paidAmountPaise
      : computed.paidPaise;
    const balanceDuePaise = totalAmountDuePaise - paidAmountPaise;
    const emp = resolveAssignedEmployee(customer, db.employees ?? []);

    const billId = existingForMonth?.id ?? `mbill-${monthISO}-${customer.id}`;
    const nextRecord: MonthlyBillRecord = {
      id: billId,
      monthISO,
      customerId: customer.id,
      customerName: customer.nameEn?.trim() || customer.nameTa?.trim() || customer.id,
      location: customer.area || '',
      billingType: customer.billingType ?? 'monthly',
      assignedEmployeeId: emp?.id,
      assignedEmployeeName: emp?.name,
      daysInMonth,
      items,
      paperCostPaise,
      paperTotalPaise,
      serviceChargePaise,
      currentMonthChargePaise,
      previousUnpaidCarryOverPaise,
      rolledOverFromBillId,
      rolledOverFromMonth,
      totalAmountDuePaise,
      paidAmountPaise,
      balanceDuePaise,
      status: 'PENDING',
      generatedAt: existingForMonth?.generatedAt ?? nowISO,
      updatedAt: nowISO,
    };

    if (!existingForMonth) createdCount += 1;
    byId.set(billId, nextRecord);
  }

  return {
    monthlyBills: [...byId.values()].sort(
      (a, b) => b.monthISO.localeCompare(a.monthISO) || a.customerName.localeCompare(b.customerName)
    ),
    createdCount,
    rolledOverCount,
  };
}

export interface StandaloneReturnRow {
  entry: ReturnLogEntry;
  sourceName: string;
  publicationName: string;
  isFromSupplySheet: boolean;
}

/**
 * Resolve Returns screen rows combining:
 *   1. Manual Bulk Party returns (`db.returnLogs`)
 *   2. Live Employee returns entered on Supply Sheet (`db.employeeReturns`)
 */
export function buildStandaloneReturnRows(
  date: string | null,
  sourceFilter: ReturnSourceType | 'all',
  db: LedgerDatabase
): StandaloneReturnRow[] {
  const empMap = new Map((db.employees ?? []).map((e) => [e.id, e]));
  const partyMap = new Map((db.commissionParties ?? []).map((p) => [p.id, p]));
  const pubMap = new Map(db.publications.map((p) => [p.id, p]));

  const combined = new Map<string, { entry: ReturnLogEntry; isFromSupplySheet: boolean }>();

  // 1. Standalone manual logs (Bulk Parties + any legacy returnLogs)
  for (const r of db.returnLogs ?? []) {
    if (r.deletedAt || r.quantity <= 0) continue;
    if (date && r.date !== date) continue;
    if (sourceFilter !== 'all' && r.sourceType !== sourceFilter) continue;
    const key = `${r.date}|${r.sourceType}|${r.sourceId}|${r.publicationId}`;
    combined.set(key, { entry: r, isFromSupplySheet: false });
  }

  // 2. Live Employee returns from Supply Sheet (`db.employeeReturns`)
  if (sourceFilter === 'all' || sourceFilter === 'employee') {
    for (const er of db.employeeReturns ?? []) {
      if (er.deletedAt || er.quantity <= 0) continue;
      if (date && er.date !== date) continue;
      const key = `${er.date}|employee|${er.employeeId}|${er.publicationId}`;
      combined.set(key, {
        entry: {
          id: er.id,
          date: er.date,
          sourceType: 'employee',
          sourceId: er.employeeId,
          publicationId: er.publicationId,
          quantity: er.quantity,
          notes: 'Synced from Supply Sheet',
          updatedAt: er.updatedAt,
        },
        isFromSupplySheet: true,
      });
    }
  }

  return [...combined.values()]
    .sort(
      (a, b) =>
        b.entry.date.localeCompare(a.entry.date) ||
        b.entry.updatedAt.localeCompare(a.entry.updatedAt)
    )
    .map(({ entry, isFromSupplySheet }) => {
      const sourceName =
        entry.sourceType === 'party'
          ? partyMap.get(entry.sourceId)?.name ?? entry.sourceId
          : empMap.get(entry.sourceId)?.name ?? entry.sourceId;
      const pub = pubMap.get(entry.publicationId);
      const publicationName = pub ? pub.nameEn?.trim() || pub.nameTa?.trim() || pub.id : entry.publicationId;
      return { entry, sourceName, publicationName, isFromSupplySheet };
    });
}

export interface PurchaseBillReportRow {
  publication: Publication;
  unitPurchaseRatePaise: Paise;
  unitSellingRatePaise: Paise;
  receivedQty: number;
  purchaseBillAmountPaise: Paise;
  suppliedQty: number;
  directSalesQty: number;
  balanceQty: number;
  directSalesAmountPaise: Paise;
}

export interface PurchaseBillReport {
  fromDate: string;
  toDate: string;
  rows: PurchaseBillReportRow[];
  totalReceivedQty: number;
  totalPurchaseBillAmountPaise: Paise;
  totalSuppliedQty: number;
  totalDirectSalesQty: number;
  totalBalanceQty: number;
  totalDirectSalesAmountPaise: Paise;
}

/**
 * Compute paper-by-paper Purchase Bill report over [fromDate, toDate]
 * showing received copies, buy rate, total Purchase Bill Amount per newspaper,
 * plus supplied, direct sales, balance, and direct sales revenue.
 */
export function computePurchaseBillReport(
  fromDate: string,
  toDate: string,
  db: LedgerDatabase
): PurchaseBillReport {
  const pubMap = new Map(db.publications.map((p) => [p.id, p]));
  const buckets = new Map<string, PurchaseBillReportRow>();

  const ensureBucket = (pub: Publication): PurchaseBillReportRow => {
    let b = buckets.get(pub.id);
    if (!b) {
      const { rule } = resolveRateRule(pub.id, toDate, db.rateRules);
      const unitPurchase = rule?.purchaseRatePaise ?? rule?.ratePaise ?? 0;
      const unitSell = rule?.ratePaise ?? 0;
      b = {
        publication: pub,
        unitPurchaseRatePaise: unitPurchase,
        unitSellingRatePaise: unitSell,
        receivedQty: 0,
        purchaseBillAmountPaise: 0,
        suppliedQty: 0,
        directSalesQty: 0,
        balanceQty: 0,
        directSalesAmountPaise: 0,
      };
      buckets.set(pub.id, b);
    }
    return b;
  };

  for (const pub of db.publications) {
    if (pub.active && !pub.deletedAt) ensureBucket(pub);
  }

  const datesInRange = new Set<string>();
  for (const p of db.purchases) {
    if (p.deletedAt || p.date < fromDate || p.date > toDate) continue;
    datesInRange.add(p.date);
    const pub = pubMap.get(p.publicationId);
    if (!pub) continue;
    const b = ensureBucket(pub);
    const { rule } = resolveRateRule(pub.id, p.date, db.rateRules);
    const unitPurchase = rule?.purchaseRatePaise ?? rule?.ratePaise ?? 0;
    const unitSell = rule?.ratePaise ?? 0;
    if (unitPurchase > 0) b.unitPurchaseRatePaise = unitPurchase;
    if (unitSell > 0) b.unitSellingRatePaise = unitSell;
    b.purchaseBillAmountPaise += lineTotalPaise(p.quantity || 0, unitPurchase);
  }

  for (const d of [...datesInRange].sort()) {
    for (const row of computePurchaseRows(d, db)) {
      const b = ensureBucket(row.publication);
      b.receivedQty += row.receivedQty;
      b.suppliedQty += row.suppliedQty;
      b.directSalesQty += row.salesQty;
      b.balanceQty += row.balanceQty;
      b.directSalesAmountPaise += row.salesAmountPaise;
    }
  }

  const rows = [...buckets.values()].sort(
    (a, b) => a.publication.sortOrder - b.publication.sortOrder
  );

  return {
    fromDate,
    toDate,
    rows,
    totalReceivedQty: rows.reduce((s, r) => s + r.receivedQty, 0),
    totalPurchaseBillAmountPaise: rows.reduce((s, r) => s + r.purchaseBillAmountPaise, 0),
    totalSuppliedQty: rows.reduce((s, r) => s + r.suppliedQty, 0),
    totalDirectSalesQty: rows.reduce((s, r) => s + r.directSalesQty, 0),
    totalBalanceQty: rows.reduce((s, r) => s + r.balanceQty, 0),
    totalDirectSalesAmountPaise: rows.reduce((s, r) => s + r.directSalesAmountPaise, 0),
  };
}

export interface DailySummarySupplyRow {
  employee: Employee;
  suppliedQty: number;
  salesQty: number;
  returnQty: number;
  netQty: number;
  expectedSalesPaise: Paise;
  actualSalesPaise: Paise;
  pendingAmountPaise: Paise;
}

export interface DailySummaryReport {
  date: string;
  purchaseBill: PurchaseBillReport;
  supplyRows: DailySummarySupplyRow[];
  totalSuppliedQty: number;
  totalSupplySalesQty: number;
  totalSupplyReturnQty: number;
  totalSupplyNetQty: number;
  totalExpectedSalesPaise: Paise;
  totalActualSalesPaise: Paise;
  totalPendingAmountPaise: Paise;
  partySupplyQty: number;
  returns: StandaloneReturnRow[];
  totalReturnedQty: number;
  cashBook: {
    openingBalancePaise: Paise;
    incomeEntries: CashBookEntry[];
    expenseEntries: CashBookEntry[];
    totalIncomePaise: Paise;
    totalExpensePaise: Paise;
    closingBalancePaise: Paise;
  };
  payments: PaymentEntry[];
  totalPaymentsPaise: Paise;
}

/**
 * Compute complete all-in-one Daily Summary Report combining Purchase Bill,
 * Supply Sheet (copies + Sales/Pending amount), Cash Book Income/Expense, Returns,
 * and Customer Collections for `date`.
 */
export function computeDailySummaryReport(
  date: string,
  db: LedgerDatabase
): DailySummaryReport {
  const purchaseBill = computePurchaseBillReport(date, date, db);
  const dailySupply = computeEmployeeDailySupplyReport(date, db);

  const expectedByEmp = new Map<string, Paise>();
  const actualByEmp = new Map<string, Paise>();
  const pendingByEmp = new Map<string, Paise>();

  for (const pub of db.publications) {
    if (pub.deletedAt) continue;
    const cmp = computeEmployeeSupplySalesComparison(date, pub.id, db);
    for (const [empId, row] of Object.entries(cmp.byEmployeeId)) {
      expectedByEmp.set(empId, (expectedByEmp.get(empId) ?? 0) + row.fixedSalesAmountPaise);
      actualByEmp.set(empId, (actualByEmp.get(empId) ?? 0) + row.actualSalesAmountPaise);
      pendingByEmp.set(empId, (pendingByEmp.get(empId) ?? 0) + row.pendingAmountPaise);
    }
  }

  const supplyRows: DailySummarySupplyRow[] = dailySupply.rows.map((r) => ({
    employee: r.employee,
    suppliedQty: r.suppliedQty,
    salesQty: r.salesQty,
    returnQty: r.returnQty,
    netQty: r.netQty,
    expectedSalesPaise: expectedByEmp.get(r.employee.id) ?? 0,
    actualSalesPaise: actualByEmp.get(r.employee.id) ?? 0,
    pendingAmountPaise: pendingByEmp.get(r.employee.id) ?? 0,
  }));

  const partySupplyQty = (db.partySupplies ?? [])
    .filter((s) => !s.deletedAt && s.date === date)
    .reduce((sum, s) => sum + (s.quantity || 0), 0);

  const returns = buildStandaloneReturnRows(date, 'all', db);
  const totalReturnedQty = returns.reduce((sum, r) => sum + (r.entry.quantity || 0), 0);

  const openingBalancePaise = computeCashBookOpeningForDate(
    date,
    db.settings.cashBookOpeningBalancePaise,
    db.cashEntries
  );
  const dayCash = db.cashEntries
    .filter((c) => !c.deletedAt && c.date === date)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const incomeEntries = dayCash.filter((c) => c.type === 'income');
  const expenseEntries = dayCash.filter((c) => c.type === 'expense');
  const totalIncomePaise = incomeEntries.reduce((s, c) => s + (c.amountPaise || 0), 0);
  const totalExpensePaise = expenseEntries.reduce((s, c) => s + (c.amountPaise || 0), 0);
  const closingBalancePaise = openingBalancePaise + totalIncomePaise - totalExpensePaise;

  const payments = db.payments
    .filter((p) => !p.deletedAt && p.date === date)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const totalPaymentsPaise = payments.reduce((s, p) => s + (p.amountPaise || 0), 0);

  return {
    date,
    purchaseBill,
    supplyRows,
    totalSuppliedQty: dailySupply.totalSuppliedQty,
    totalSupplySalesQty: dailySupply.totalSalesQty,
    totalSupplyReturnQty: dailySupply.totalReturnQty,
    totalSupplyNetQty: dailySupply.totalNetQty,
    totalExpectedSalesPaise: supplyRows.reduce((s, r) => s + r.expectedSalesPaise, 0),
    totalActualSalesPaise: supplyRows.reduce((s, r) => s + r.actualSalesPaise, 0),
    totalPendingAmountPaise: supplyRows.reduce((s, r) => s + r.pendingAmountPaise, 0),
    partySupplyQty,
    returns,
    totalReturnedQty,
    cashBook: {
      openingBalancePaise,
      incomeEntries,
      expenseEntries,
      totalIncomePaise,
      totalExpensePaise,
      closingBalancePaise,
    },
    payments,
    totalPaymentsPaise,
  };
}


