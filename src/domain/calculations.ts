import type {
  AgencySettings,
  BasisPoints,
  CashBookEntry,
  CashBookHead,
  CashBookSummary,
  DashboardSummary,
  LedgerDatabase,
  Paise,
  Party,
  PartyBill,
  PartyBillLine,
  PaymentEntry,
  Publication,
  PurchaseRow,
  RateRule,
  ReturnEntry,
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
 * Compute daily net charge for a party (gross - commission - return credit).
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
  settings: AgencySettings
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

  const grossPaise = lines.reduce((s, l) => s + l.grossPaise, 0);
  const commissionPaise = lines.reduce((s, l) => s + l.commissionPaise, 0);
  const returnCreditPaise = lines.reduce((s, l) => s + l.returnCreditPaise, 0);
  const netPaise = lines.reduce((s, l) => s + l.netPaise, 0);

  const dayPayments = payments.filter((p) => p.date === date && p.partyId === party.id);
  const paidPaise = dayPayments.reduce((s, p) => s + (p.amountPaise || 0), 0);

  const totalDuePaise = previousBalancePaise + netPaise;
  const newBalancePaise = totalDuePaise - paidPaise;

  return {
    party,
    date,
    lines,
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
      db.settings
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
    db.settings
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
      db.settings
    );
    running = bill.newBalancePaise;
    rows.push({
      date: d,
      suppliedQty: bill.totalSuppliedQty,
      returnedQty: bill.totalReturnedQty,
      grossPaise: bill.grossPaise,
      commissionPaise: bill.commissionPaise,
      returnCreditPaise: bill.returnCreditPaise,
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

export interface PublicationSalesRow {
  publication: Publication;
  receivedQty: number;
  suppliedQty: number;
  returnedQty: number;
  netSoldQty: number;
  balanceQty: number;
  grossSalesPaise: Paise;
  balanceValuePaise: Paise;
}

export function computePublicationSalesRange(
  fromDate: string,
  toDate: string,
  db: LedgerDatabase
): PublicationSalesRow[] {
  const pubList = [...db.publications].sort((a, b) => a.sortOrder - b.sortOrder);
  const partyById = new Map(db.parties.map((p) => [p.id, p]));

  return pubList.map((pub) => {
    const purchases = db.purchases.filter(
      (p) => p.publicationId === pub.id && p.date >= fromDate && p.date <= toDate
    );
    const supplies = db.supplies.filter(
      (s) =>
        s.publicationId === pub.id &&
        s.date >= fromDate &&
        s.date <= toDate &&
        (db.settings.includeHomeInStock || !partyById.get(s.partyId)?.isHome)
    );
    const returns = db.returns.filter(
      (r) => r.publicationId === pub.id && r.date >= fromDate && r.date <= toDate
    );

    const receivedQty = purchases.reduce((s, p) => s + (p.quantity || 0), 0);
    const suppliedQty = supplies.reduce((s, p) => s + (p.quantity || 0), 0);
    const returnedQty = returns.reduce((s, r) => s + (r.quantity || 0), 0);
    const netSoldQty =
      suppliedQty - (db.settings.returnMode === 'restock_only' ? 0 : returnedQty);
    const balanceQty =
      receivedQty - suppliedQty + (db.settings.returnMode === 'credit_only' ? 0 : returnedQty);

    const grossSalesPaise = supplies.reduce((sum, s) => {
      const { rule } = resolveRateRule(pub.id, s.date, db.rateRules);
      return sum + lineTotalPaise(s.quantity || 0, rule?.ratePaise ?? 0);
    }, 0);

    const { rule: endRule } = resolveRateRule(pub.id, toDate, db.rateRules);
    const balanceValuePaise = lineTotalPaise(balanceQty, endRule?.ratePaise ?? 0);

    return {
      publication: pub,
      receivedQty,
      suppliedQty,
      returnedQty,
      netSoldQty,
      balanceQty,
      grossSalesPaise,
      balanceValuePaise,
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

/**
 * Compute Purchase screen rows for a date.
 * Balance defaults to Received - Supplied; manual suppliedOverride/balanceOverride
 * take precedence and are flagged as edited so they can be reset anytime.
 */
export function computePurchaseRows(date: string, db: LedgerDatabase): PurchaseRow[] {
  const activePubs = [...db.publications]
    .filter((p) => p.active)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return activePubs.map((pub) => {
    const entry = db.purchases.find((p) => p.date === date && p.publicationId === pub.id);
    const { rule } = resolveRateRule(pub.id, date, db.rateRules);
    const ratePaise = rule?.ratePaise ?? 0;
    const receivedQty = entry?.quantity ?? 0;

    const computedSuppliedQty = db.supplies
      .filter((s) => s.date === date && s.publicationId === pub.id)
      .reduce((sum, s) => sum + (s.quantity || 0), 0);

    const isSuppliedEdited =
      entry?.suppliedOverride !== null && entry?.suppliedOverride !== undefined;
    const suppliedQty = isSuppliedEdited ? (entry!.suppliedOverride as number) : computedSuppliedQty;

    const computedBalanceQty = receivedQty - suppliedQty;
    const isBalanceEdited =
      entry?.balanceOverride !== null && entry?.balanceOverride !== undefined;
    const balanceQty = isBalanceEdited ? (entry!.balanceOverride as number) : computedBalanceQty;

    return {
      publication: pub,
      ratePaise,
      rateRule: rule,
      receivedQty,
      computedSuppliedQty,
      suppliedQty,
      isSuppliedEdited,
      computedBalanceQty,
      balanceQty,
      isBalanceEdited,
      purchaseValuePaise: lineTotalPaise(receivedQty, ratePaise),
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
