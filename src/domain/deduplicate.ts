import type {
  AttendanceEntry,
  AuditLogEntry,
  AuthUser,
  BackupSnapshot,
  CashBookEntry,
  CashBookHead,
  CommissionParty,
  Employee,
  EmployeeReturnEntry,
  EmployeeSalesEntry,
  EmployeeSupplyEntry,
  ExtraItem,
  LedgerDatabase,
  MonthlyBillRecord,
  Party,
  PartyBulkSupplyEntry,
  PartyPaymentEntry,
  PaymentEntry,
  Publication,
  PurchaseEntry,
  RateRule,
  ReturnEntry,
  ReturnLogEntry,
  SalaryAdvance,
  SkippedDeliveryEntry,
  SupplyEntry,
} from './types';

export interface DedupeStats {
  users: number;
  publications: number;
  rateRules: number;
  employees: number;
  employeeSupplies: number;
  employeeReturns: number;
  employeeSalesLogs: number;
  attendance: number;
  salaryAdvances: number;
  extras: number;
  parties: number;
  commissionParties: number;
  partySupplies: number;
  partyPayments: number;
  returnLogs: number;
  monthlyBills: number;
  skippedDeliveries: number;
  purchases: number;
  supplies: number;
  returns: number;
  payments: number;
  cashHeads: number;
  cashEntries: number;
  auditLogs: number;
}

export interface DedupeResult {
  db: LedgerDatabase;
  stats: DedupeStats;
  totalRemoved: number;
}

function norm(value: string | undefined | null): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function newestTimestamp(a: string | undefined, b: string | undefined): boolean {
  return (a ?? '').localeCompare(b ?? '') >= 0;
}

function pubNaturalKey(p: Publication): string {
  return `${norm(p.nameTa)}|${norm(p.nameEn)}`;
}

function partyNaturalKey(p: Party): string {
  return `${norm(p.nameTa)}|${norm(p.nameEn)}|${norm(p.area)}|${p.isHome ? '1' : '0'}`;
}

function headNaturalKey(h: CashBookHead): string {
  return `${norm(h.nameTa)}|${norm(h.nameEn)}`;
}

function rateNaturalKey(r: RateRule): string {
  return `${r.publicationId}|${r.effectiveFrom}|${r.weekday === null ? 'all' : r.weekday}`;
}

/**
 * Remove duplicate rows across every table in LedgerDatabase while remapping
 * foreign keys (publicationId, partyId, headId) to the canonical surviving IDs.
 * Keeps the most recently updated row for daily ledger tables.
 */
export function deduplicateDatabase(input: LedgerDatabase): DedupeResult {
  // 0. Auth Users (unique by id and normalized username)
  const seenUserIds = new Set<string>();
  const seenUsernames = new Set<string>();
  const users: AuthUser[] = [];
  let userRemoved = 0;
  for (const u of input.users ?? []) {
    const uname = norm(u.username);
    if (seenUserIds.has(u.id) || seenUsernames.has(uname)) {
      userRemoved += 1;
      continue;
    }
    seenUserIds.add(u.id);
    seenUsernames.add(uname);
    users.push(u);
  }

  // 0b. Employees (unique by id and normalized name+phone)
  const empIdMap = new Map<string, string>();
  const empByKey = new Map<string, Employee>();
  const seenEmpIds = new Set<string>();
  const employees: Employee[] = [];
  let empRemoved = 0;
  for (const emp of input.employees ?? []) {
    if (seenEmpIds.has(emp.id)) {
      empRemoved += 1;
      continue;
    }
    const key = `${norm(emp.name)}|${norm(emp.phone)}`;
    const canonical = empByKey.get(key);
    if (canonical) {
      empIdMap.set(emp.id, canonical.id);
      empRemoved += 1;
      continue;
    }
    seenEmpIds.add(emp.id);
    const copy = { ...emp };
    empByKey.set(key, copy);
    empIdMap.set(emp.id, copy.id);
    employees.push(copy);
  }
  const mapEmp = (id: string) => empIdMap.get(id) ?? id;

  // 0c. Attendance (unique by date + employeeId; latest updatedAt wins)
  const attByKey = new Map<string, AttendanceEntry>();
  let attRemoved = 0;
  for (const raw of input.attendance ?? []) {
    const a: AttendanceEntry = { ...raw, employeeId: mapEmp(raw.employeeId) };
    const key = `${a.date}|${a.employeeId}`;
    const existing = attByKey.get(key);
    if (!existing) attByKey.set(key, a);
    else {
      attRemoved += 1;
      if (newestTimestamp(a.updatedAt, existing.updatedAt)) attByKey.set(key, a);
    }
  }
  const attendance = [...attByKey.values()];

  // 0d. Salary Advances (unique by id and exact date+employee+amount+note)
  const seenAdvIds = new Set<string>();
  const seenAdvKeys = new Set<string>();
  const salaryAdvances: SalaryAdvance[] = [];
  let advRemoved = 0;
  for (const raw of input.salaryAdvances ?? []) {
    const a: SalaryAdvance = { ...raw, employeeId: mapEmp(raw.employeeId) };
    const key = `${a.date}|${a.employeeId}|${a.amountPaise}|${norm(a.note)}`;
    if (seenAdvIds.has(a.id) || seenAdvKeys.has(key)) {
      advRemoved += 1;
      continue;
    }
    seenAdvIds.add(a.id);
    seenAdvKeys.add(key);
    salaryAdvances.push(a);
  }

  // 0e. Extras (unique by id and normalized name+type+target+frequency+date+partyId)
  const seenExtraIds = new Set<string>();
  const seenExtraKeys = new Set<string>();
  const extras: ExtraItem[] = [];
  let extraRemoved = 0;
  for (const ex of input.extras ?? []) {
    const key = `${norm(ex.name)}|${ex.type}|${ex.target}|${ex.frequency}|${ex.date}|${ex.partyId ?? ''}`;
    if (seenExtraIds.has(ex.id) || seenExtraKeys.has(key)) {
      extraRemoved += 1;
      continue;
    }
    seenExtraIds.add(ex.id);
    seenExtraKeys.add(key);
    extras.push(ex);
  }

  // 1. Publications (unique by id and normalized Tamil+English name)
  const pubIdMap = new Map<string, string>();
  const pubByKey = new Map<string, Publication>();
  const seenPubIds = new Set<string>();
  const publications: Publication[] = [];
  let pubRemoved = 0;

  for (const p of input.publications) {
    if (seenPubIds.has(p.id)) {
      pubRemoved += 1;
      continue;
    }
    const key = pubNaturalKey(p);
    const canonical = pubByKey.get(key);
    if (canonical) {
      pubIdMap.set(p.id, canonical.id);
      if (p.rateConfirmed && !canonical.rateConfirmed) canonical.rateConfirmed = true;
      if (p.active && !canonical.active) canonical.active = true;
      pubRemoved += 1;
      continue;
    }
    seenPubIds.add(p.id);
    const copy = { ...p };
    pubByKey.set(key, copy);
    pubIdMap.set(p.id, copy.id);
    publications.push(copy);
  }

  const mapPub = (id: string) => pubIdMap.get(id) ?? id;

  // 2. Rate Rules (unique by publicationId + effectiveFrom + weekday)
  const rateByKey = new Map<string, RateRule>();
  let rateRemoved = 0;
  for (const rawRule of input.rateRules) {
    const r: RateRule = { ...rawRule, publicationId: mapPub(rawRule.publicationId) };
    const key = rateNaturalKey(r);
    const existing = rateByKey.get(key);
    if (!existing) {
      rateByKey.set(key, r);
    } else {
      rateRemoved += 1;
      // Prefer confirmed rule; otherwise later rule wins
      if (r.isConfirmed || !existing.isConfirmed) {
        rateByKey.set(key, r);
      }
    }
  }
  const rateRules = [...rateByKey.values()];

  // 3. Parties (unique by id and normalized Tamil+English name + isHome)
  const partyIdMap = new Map<string, string>();
  const partyByKey = new Map<string, Party>();
  const seenPartyIds = new Set<string>();
  const parties: Party[] = [];
  let partyRemoved = 0;

  for (const p of input.parties) {
    if (seenPartyIds.has(p.id)) {
      partyRemoved += 1;
      continue;
    }
    const key = partyNaturalKey(p);
    const canonical = partyByKey.get(key);
    if (canonical) {
      partyIdMap.set(p.id, canonical.id);
      if (!canonical.phone && p.phone) canonical.phone = p.phone;
      if (!canonical.area && p.area) canonical.area = p.area;
      if (p.active && !canonical.active) canonical.active = true;
      partyRemoved += 1;
      continue;
    }
    seenPartyIds.add(p.id);
    const remappedDefaults: Record<string, number> = {};
    for (const [pubId, qty] of Object.entries(p.defaultQty ?? {})) {
      const targetPub = mapPub(pubId);
      remappedDefaults[targetPub] = qty;
    }
    const remappedComm: Record<string, number> = {};
    for (const [pubId, bps] of Object.entries(p.publicationCommissionBps ?? {})) {
      const targetPub = mapPub(pubId);
      remappedComm[targetPub] = bps;
    }
    const copy: Party = {
      ...p,
      defaultQty: remappedDefaults,
      publicationCommissionBps: remappedComm,
    };
    partyByKey.set(key, copy);
    partyIdMap.set(p.id, copy.id);
    parties.push(copy);
  }

  const mapParty = (id: string) => partyIdMap.get(id) ?? id;

  // 4. Purchases (unique by date + publicationId; latest updatedAt wins)
  const purchaseByKey = new Map<string, PurchaseEntry>();
  let purchaseRemoved = 0;
  for (const raw of input.purchases) {
    const p: PurchaseEntry = { ...raw, publicationId: mapPub(raw.publicationId) };
    const key = `${p.date}|${p.publicationId}`;
    const existing = purchaseByKey.get(key);
    if (!existing) {
      purchaseByKey.set(key, p);
    } else {
      purchaseRemoved += 1;
      if (newestTimestamp(p.updatedAt, existing.updatedAt)) {
        purchaseByKey.set(key, p);
      }
    }
  }
  const purchases = [...purchaseByKey.values()].filter(
    (p) =>
      p.quantity > 0 ||
      (p.suppliedOverride !== null && p.suppliedOverride !== undefined) ||
      (p.balanceOverride !== null && p.balanceOverride !== undefined)
  );

  // 5. Supplies (unique by date + partyId + publicationId; latest updatedAt wins)
  const supplyByKey = new Map<string, SupplyEntry>();
  let supplyRemoved = 0;
  for (const raw of input.supplies) {
    const s: SupplyEntry = {
      ...raw,
      partyId: mapParty(raw.partyId),
      publicationId: mapPub(raw.publicationId),
    };
    const key = `${s.date}|${s.partyId}|${s.publicationId}`;
    const existing = supplyByKey.get(key);
    if (!existing) {
      supplyByKey.set(key, s);
    } else {
      supplyRemoved += 1;
      if (newestTimestamp(s.updatedAt, existing.updatedAt)) {
        supplyByKey.set(key, s);
      }
    }
  }
  const supplies = [...supplyByKey.values()].filter((s) => s.quantity > 0);

  // 6. Returns (unique by date + partyId + publicationId; latest updatedAt wins)
  const returnByKey = new Map<string, ReturnEntry>();
  let returnRemoved = 0;
  for (const raw of input.returns) {
    const r: ReturnEntry = {
      ...raw,
      partyId: mapParty(raw.partyId),
      publicationId: mapPub(raw.publicationId),
    };
    const key = `${r.date}|${r.partyId}|${r.publicationId}`;
    const existing = returnByKey.get(key);
    if (!existing) {
      returnByKey.set(key, r);
    } else {
      returnRemoved += 1;
      if (newestTimestamp(r.updatedAt, existing.updatedAt)) {
        returnByKey.set(key, r);
      }
    }
  }
  const returns = [...returnByKey.values()].filter((r) => r.quantity > 0);

  // 7. Payments (unique by id and exact date + partyId + amountPaise + mode + normalized note)
  const paymentIds = new Set<string>();
  const paymentKeys = new Set<string>();
  const payments: PaymentEntry[] = [];
  let paymentRemoved = 0;
  for (const raw of input.payments) {
    const p: PaymentEntry = { ...raw, partyId: mapParty(raw.partyId) };
    const key = `${p.date}|${p.partyId}|${p.amountPaise}|${p.mode}|${norm(p.note)}`;
    if (paymentIds.has(p.id) || paymentKeys.has(key)) {
      paymentRemoved += 1;
      continue;
    }
    paymentIds.add(p.id);
    paymentKeys.add(key);
    payments.push(p);
  }

  // 8. Cash Heads (unique by id and normalized Tamil+English name)
  const headIdMap = new Map<string, string>();
  const headByKey = new Map<string, CashBookHead>();
  const seenHeadIds = new Set<string>();
  const cashHeads: CashBookHead[] = [];
  let headRemoved = 0;

  for (const h of input.cashHeads) {
    if (seenHeadIds.has(h.id)) {
      headRemoved += 1;
      continue;
    }
    const key = headNaturalKey(h);
    const canonical = headByKey.get(key);
    if (canonical) {
      headIdMap.set(h.id, canonical.id);
      if (h.active && !canonical.active) canonical.active = true;
      headRemoved += 1;
      continue;
    }
    seenHeadIds.add(h.id);
    const copy = { ...h };
    headByKey.set(key, copy);
    headIdMap.set(h.id, copy.id);
    cashHeads.push(copy);
  }

  const mapHead = (id: string) => headIdMap.get(id) ?? id;

  // 9. Cash Entries (unique by id, linkedPaymentId, and exact date + type + headId + amountPaise + normalized description)
  const cashIds = new Set<string>();
  const cashLinkedPayments = new Set<string>();
  const cashKeys = new Set<string>();
  const cashEntries: CashBookEntry[] = [];
  let cashRemoved = 0;
  for (const raw of input.cashEntries) {
    const c: CashBookEntry = { ...raw, headId: mapHead(raw.headId) };
    const headKey = norm(c.headName ?? c.headId);
    const key = `${c.date}|${c.type}|${headKey}|${c.amountPaise}|${norm(c.description)}`;
    const dupLinked = c.linkedPaymentId ? cashLinkedPayments.has(c.linkedPaymentId) : false;
    if (cashIds.has(c.id) || dupLinked || cashKeys.has(key)) {
      cashRemoved += 1;
      continue;
    }
    cashIds.add(c.id);
    if (c.linkedPaymentId) cashLinkedPayments.add(c.linkedPaymentId);
    cashKeys.add(key);
    cashEntries.push(c);
  }

  // 9b. Employee Supplies & Returns (unique by date + employeeId + publicationId)
  const empSupByKey = new Map<string, EmployeeSupplyEntry>();
  let empSupRemoved = 0;
  for (const raw of input.employeeSupplies ?? []) {
    const s: EmployeeSupplyEntry = {
      ...raw,
      employeeId: mapEmp(raw.employeeId),
      publicationId: mapPub(raw.publicationId),
    };
    const key = `${s.date}|${s.employeeId}|${s.publicationId}`;
    const existing = empSupByKey.get(key);
    if (!existing) empSupByKey.set(key, s);
    else {
      empSupRemoved += 1;
      if (newestTimestamp(s.updatedAt, existing.updatedAt)) empSupByKey.set(key, s);
    }
  }
  const employeeSupplies = [...empSupByKey.values()].filter((s) => s.quantity > 0);

  const empRetByKey = new Map<string, EmployeeReturnEntry>();
  let empRetRemoved = 0;
  for (const raw of input.employeeReturns ?? []) {
    const r: EmployeeReturnEntry = {
      ...raw,
      employeeId: mapEmp(raw.employeeId),
      publicationId: mapPub(raw.publicationId),
    };
    const key = `${r.date}|${r.employeeId}|${r.publicationId}`;
    const existing = empRetByKey.get(key);
    if (!existing) empRetByKey.set(key, r);
    else {
      empRetRemoved += 1;
      if (newestTimestamp(r.updatedAt, existing.updatedAt)) empRetByKey.set(key, r);
    }
  }
  const employeeReturns = [...empRetByKey.values()].filter((r) => r.quantity > 0);

  // 9c. Skipped Deliveries (unique by date + partyId + publicationId|'*')
  const skipByKey = new Map<string, SkippedDeliveryEntry>();
  let skipRemoved = 0;
  for (const raw of input.skippedDeliveries ?? []) {
    const s: SkippedDeliveryEntry = {
      ...raw,
      partyId: mapParty(raw.partyId),
      publicationId: raw.publicationId ? mapPub(raw.publicationId) : undefined,
    };
    const key = `${s.date}|${s.partyId}|${s.publicationId ?? '*'}`;
    const existing = skipByKey.get(key);
    if (!existing) skipByKey.set(key, s);
    else {
      skipRemoved += 1;
      if (newestTimestamp(s.updatedAt, existing.updatedAt)) skipByKey.set(key, s);
    }
  }
  const skippedDeliveries = [...skipByKey.values()];

  // 9d. Employee Sales Logs (unique by date + employeeId + publicationId)
  const empSalesByKey = new Map<string, EmployeeSalesEntry>();
  let empSalesRemoved = 0;
  for (const raw of input.employeeSalesLogs ?? []) {
    const s: EmployeeSalesEntry = {
      ...raw,
      employeeId: mapEmp(raw.employeeId),
      publicationId: mapPub(raw.publicationId),
    };
    const key = `${s.date}|${s.employeeId}|${s.publicationId}`;
    const existing = empSalesByKey.get(key);
    if (!existing) empSalesByKey.set(key, s);
    else {
      empSalesRemoved += 1;
      if (newestTimestamp(s.updatedAt, existing.updatedAt)) empSalesByKey.set(key, s);
    }
  }
  const employeeSalesLogs = [...empSalesByKey.values()];

  // 9e. Commission Parties (bulk buyers; unique by id and normalized name)
  const commPartyIds = new Set<string>();
  const commPartyKeyToId = new Map<string, string>();
  const commPartyIdMap = new Map<string, string>();
  const commissionParties: CommissionParty[] = [];
  let commPartyRemoved = 0;
  for (const raw of input.commissionParties ?? []) {
    const mappedDefaultQty: Record<string, number> = {};
    for (const [pubId, qty] of Object.entries(raw.defaultQty ?? {})) {
      if (qty > 0) mappedDefaultQty[mapPub(pubId)] = (mappedDefaultQty[mapPub(pubId)] ?? 0) + qty;
    }
    const p: CommissionParty = { ...raw, defaultQty: mappedDefaultQty };
    if (commPartyIds.has(p.id)) {
      commPartyRemoved += 1;
      continue;
    }
    const key = norm(p.name);
    const existingId = commPartyKeyToId.get(key);
    if (existingId && key) {
      commPartyIdMap.set(p.id, existingId);
      commPartyRemoved += 1;
      continue;
    }
    commPartyIds.add(p.id);
    if (key) commPartyKeyToId.set(key, p.id);
    commPartyIdMap.set(p.id, p.id);
    commissionParties.push(p);
  }
  const mapCommParty = (id: string) => commPartyIdMap.get(id) ?? id;

  // 9f. Party Bulk Supplies (unique by date + partyId + publicationId)
  const partySupByKey = new Map<string, PartyBulkSupplyEntry>();
  let partySupRemoved = 0;
  for (const raw of input.partySupplies ?? []) {
    const s: PartyBulkSupplyEntry = {
      ...raw,
      partyId: mapCommParty(raw.partyId),
      publicationId: mapPub(raw.publicationId),
    };
    const key = `${s.date}|${s.partyId}|${s.publicationId}`;
    const existing = partySupByKey.get(key);
    if (!existing) partySupByKey.set(key, s);
    else {
      partySupRemoved += 1;
      if (newestTimestamp(s.updatedAt, existing.updatedAt)) partySupByKey.set(key, s);
    }
  }
  const partySupplies = [...partySupByKey.values()].filter((s) => s.quantity > 0);

  // 9g. Party Payments (unique by id and date + partyId + amountPaise + mode + note)
  const partyPayIds = new Set<string>();
  const partyPayKeys = new Set<string>();
  const partyPayments: PartyPaymentEntry[] = [];
  let partyPayRemoved = 0;
  for (const raw of input.partyPayments ?? []) {
    const pay: PartyPaymentEntry = { ...raw, partyId: mapCommParty(raw.partyId) };
    const key = `${pay.date}|${pay.partyId}|${pay.amountPaise}|${pay.mode}|${norm(pay.note)}`;
    if (partyPayIds.has(pay.id) || partyPayKeys.has(key)) {
      partyPayRemoved += 1;
      continue;
    }
    partyPayIds.add(pay.id);
    partyPayKeys.add(key);
    partyPayments.push(pay);
  }

  // 9h. Standalone Return Logs (unique by date + sourceType + sourceId + publicationId)
  const retLogByKey = new Map<string, ReturnLogEntry>();
  let retLogRemoved = 0;
  for (const raw of input.returnLogs ?? []) {
    const mappedSourceId =
      raw.sourceType === 'party' ? mapCommParty(raw.sourceId) : mapEmp(raw.sourceId);
    const r: ReturnLogEntry = {
      ...raw,
      sourceId: mappedSourceId,
      publicationId: mapPub(raw.publicationId),
    };
    const key = `${r.date}|${r.sourceType}|${r.sourceId}|${r.publicationId}`;
    const existing = retLogByKey.get(key);
    if (!existing) retLogByKey.set(key, r);
    else {
      retLogRemoved += 1;
      if (newestTimestamp(r.updatedAt, existing.updatedAt)) retLogByKey.set(key, r);
    }
  }
  const returnLogs = [...retLogByKey.values()].filter((r) => r.quantity > 0);

  // 9i. Monthly Bills (unique by monthISO + customerId)
  const billByKey = new Map<string, MonthlyBillRecord>();
  let billRemoved = 0;
  for (const raw of input.monthlyBills ?? []) {
    const b: MonthlyBillRecord = {
      ...raw,
      customerId: mapParty(raw.customerId),
      assignedEmployeeId: raw.assignedEmployeeId ? mapEmp(raw.assignedEmployeeId) : undefined,
      items: (raw.items ?? []).map((item) => ({
        ...item,
        publicationId: mapPub(item.publicationId),
      })),
    };
    const key = `${b.monthISO}|${b.customerId}`;
    const existing = billByKey.get(key);
    if (!existing) billByKey.set(key, b);
    else {
      billRemoved += 1;
      if (newestTimestamp(b.updatedAt, existing.updatedAt)) billByKey.set(key, b);
    }
  }
  const monthlyBills = [...billByKey.values()];

  // 10. Audit Logs (unique by id + collapse duplicate adjacent identical action/entity/summary)
  const seenAuditIds = new Set<string>();
  const auditLogs: AuditLogEntry[] = [];
  let auditRemoved = 0;
  for (const log of input.auditLogs) {
    if (seenAuditIds.has(log.id)) {
      auditRemoved += 1;
      continue;
    }
    const prev = auditLogs[auditLogs.length - 1];
    if (
      prev &&
      prev.screen === log.screen &&
      prev.action === log.action &&
      prev.entityType === log.entityType &&
      prev.entityId === log.entityId &&
      prev.summary === log.summary
    ) {
      auditRemoved += 1;
      continue;
    }
    seenAuditIds.add(log.id);
    auditLogs.push(log);
  }

  const stats: DedupeStats = {
    users: userRemoved,
    publications: pubRemoved,
    rateRules: rateRemoved,
    employees: empRemoved,
    employeeSupplies: empSupRemoved,
    employeeReturns: empRetRemoved,
    employeeSalesLogs: empSalesRemoved,
    attendance: attRemoved,
    salaryAdvances: advRemoved,
    extras: extraRemoved,
    parties: partyRemoved,
    commissionParties: commPartyRemoved,
    partySupplies: partySupRemoved,
    partyPayments: partyPayRemoved,
    returnLogs: retLogRemoved,
    monthlyBills: billRemoved,
    skippedDeliveries: skipRemoved,
    purchases: purchaseRemoved,
    supplies: supplyRemoved,
    returns: returnRemoved,
    payments: paymentRemoved,
    cashHeads: headRemoved,
    cashEntries: cashRemoved,
    auditLogs: auditRemoved,
  };

  const totalRemoved = Object.values(stats).reduce((sum, n) => sum + n, 0);

  // Deduplicate partyNameHistory case-insensitively while preserving display casing
  const seenNames = new Set<string>();
  const partyNameHistory: string[] = [];
  for (const name of [...(input.partyNameHistory ?? []), ...parties.flatMap((p) => [p.nameEn, p.nameTa])]) {
    const cleaned = (name ?? '').trim();
    if (!cleaned) continue;
    const key = norm(cleaned);
    if (!seenNames.has(key)) {
      seenNames.add(key);
      partyNameHistory.push(cleaned);
    }
  }

    return {
      db: {
        ...input,
        users,
        publications,
        rateRules,
        employees,
        employeeSupplies,
        employeeReturns,
        employeeSalesLogs,
        attendance,
        salaryAdvances,
        extras,
        parties,
        partyNameHistory,
        commissionParties,
        partySupplies,
        partyPayments,
        returnLogs,
        monthlyBills,
        skippedDeliveries,
        purchases,
        supplies,
        returns,
        payments,
        cashHeads,
        cashEntries,
        auditLogs,
      },
      stats,
      totalRemoved,
    };
}

/** Fingerprint snapshot contents (ignoring volatile audit log timestamps/updatedAt) to remove identical backups. */
function snapshotContentKey(data: LedgerDatabase): string {
  return JSON.stringify({
    users: data.users,
    publications: data.publications,
    rateRules: data.rateRules,
    employees: data.employees,
    employeeSupplies: data.employeeSupplies,
    employeeReturns: data.employeeReturns,
    employeeSalesLogs: data.employeeSalesLogs ?? [],
    attendance: data.attendance,
    salaryAdvances: data.salaryAdvances,
    extras: data.extras,
    parties: data.parties,
    commissionParties: data.commissionParties ?? [],
    partySupplies: data.partySupplies ?? [],
    partyPayments: data.partyPayments ?? [],
    returnLogs: data.returnLogs ?? [],
    monthlyBills: data.monthlyBills ?? [],
    skippedDeliveries: data.skippedDeliveries,
    purchases: data.purchases,
    supplies: data.supplies,
    returns: data.returns,
    payments: data.payments,
    cashHeads: data.cashHeads,
    cashEntries: data.cashEntries,
    settings: { ...data.settings, lastAutoBackupDate: null },
  });
}

export function deduplicateBackups(snapshots: BackupSnapshot[]): {
  snapshots: BackupSnapshot[];
  removed: number;
} {
  const seenIds = new Set<string>();
  const seenContent = new Set<string>();
  const unique: BackupSnapshot[] = [];
  let removed = 0;

  for (const snap of snapshots) {
    if (seenIds.has(snap.id)) {
      removed += 1;
      continue;
    }
    const key = snapshotContentKey(snap.data);
    if (seenContent.has(key)) {
      removed += 1;
      continue;
    }
    seenIds.add(snap.id);
    seenContent.add(key);
    unique.push(snap);
  }

  return { snapshots: unique, removed };
}
