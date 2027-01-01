import * as XLSX from 'xlsx';
import type { Employee, LedgerDatabase, Party, Publication, UserRole } from './types';

export interface CustomerHistorySummary {
  hasHistory: boolean;
  supplies: number;
  returns: number;
  payments: number;
  extras: number;
  skipped: number;
  hasOpeningBalance: boolean;
  reasons: string[];
}

export interface CustomerDeleteGuard {
  ok: boolean;
  error?: string;
}

export interface ReadyCustomerImport {
  rowNumbers: number[];
  party: Party;
  paperNames: string[];
  supplierName: string;
}

export interface DuplicateCustomerImport {
  rowNumbers: number[];
  name: string;
  location: string;
  reason: string;
}

export interface CustomerImportError {
  rowNumber: number;
  name: string;
  reason: string;
}

export interface CustomerImportPreview {
  headerErrors: string[];
  totalDataRows: number;
  ready: ReadyCustomerImport[];
  duplicates: DuplicateCustomerImport[];
  errors: CustomerImportError[];
}

function normText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normHeader(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function customerNaturalKey(name: string, location: string): string {
  return `${normText(name)}|${normText(location)}`;
}

/** Check whether a customer/party has any linked ledger history blocking hard delete. */
export function getCustomerHistoryCounts(
  partyId: string,
  db: LedgerDatabase
): CustomerHistorySummary {
  const party = db.parties.find((p) => p.id === partyId);
  const supplies = db.supplies.filter((s) => s.partyId === partyId).length;
  const returns = db.returns.filter((r) => r.partyId === partyId).length;
  const payments = db.payments.filter((p) => p.partyId === partyId).length;
  const extras = (db.extras ?? []).filter((e) => e.partyId === partyId).length;
  const skipped = (db.skippedDeliveries ?? []).filter((sk) => sk.partyId === partyId).length;
  const hasOpeningBalance = Boolean(party && party.openingBalancePaise !== 0);

  const reasons: string[] = [];
  if (supplies > 0) reasons.push(`${supplies} supply record(s)`);
  if (returns > 0) reasons.push(`${returns} return record(s)`);
  if (payments > 0) reasons.push(`${payments} payment(s)`);
  if (extras > 0) reasons.push(`${extras} extra charge(s)`);
  if (skipped > 0) reasons.push(`${skipped} skipped day(s)`);
  if (hasOpeningBalance) reasons.push('non-zero opening balance');

  return {
    hasHistory: reasons.length > 0,
    supplies,
    returns,
    payments,
    extras,
    skipped,
    hasOpeningBalance,
    reasons,
  };
}

/** Enforce Staff permission guard + safe-delete history guard for customers. */
export function canDeleteCustomer(
  userRole: UserRole | undefined,
  partyId: string,
  db: LedgerDatabase
): CustomerDeleteGuard {
  if (userRole !== 'owner') {
    return {
      ok: false,
      error: 'Only the Owner can delete customers. Staff can view, add, and edit customers.',
    };
  }
  const history = getCustomerHistoryCounts(partyId, db);
  if (history.hasHistory) {
    return {
      ok: false,
      error: `Cannot delete customer with existing history (${history.reasons.join(', ')}). Deactivate instead.`,
    };
  }
  return { ok: true };
}

const NAME_HEADERS = new Set(['name', 'customer name', 'customer', 'party', 'party name']);
const PAPER_HEADERS = new Set([
  'paper',
  'papers',
  'newspaper',
  'newspapers',
  'publication',
  'publications',
]);
const LOCATION_HEADERS = new Set(['location', 'area', 'address', 'route', 'place']);
const SUPPLIER_HEADERS = new Set([
  'supplier',
  'employee',
  'assigned supplier',
  'delivery boy',
  'delivery person',
  'staff',
  'agent',
]);
const PHONE_HEADERS = new Set(['phone', 'mobile', 'contact', 'phone number']);
const QTY_HEADERS = new Set(['qty', 'quantity', 'copies', 'count']);
const BILLING_TYPE_HEADERS = new Set([
  'billing type',
  'billing',
  'billing frequency',
  'frequency',
  'plan',
  'cycle',
]);

function normalizeBillingTypeCell(raw: string): 'monthly' | 'weekly' | 'daily' | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return 'monthly';
  if (cleaned === 'monthly' || cleaned === 'month') return 'monthly';
  if (cleaned === 'weekly' || cleaned === 'week') return 'weekly';
  if (cleaned === 'daily' || cleaned === 'day') return 'daily';
  return null;
}

function matchColumnIndex(headers: string[], aliases: Set<string>): number {
  return headers.findIndex((h) => aliases.has(h));
}

function splitPaperCell(raw: string): string[] {
  return raw
    .split(/[,;/]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function buildPublicationLookup(publications: Publication[]): Map<string, Publication> {
  const map = new Map<string, Publication>();
  for (const pub of publications) {
    for (const candidate of [pub.nameEn, pub.nameTa, pub.shortName]) {
      const key = normText(candidate);
      if (key && !map.has(key)) map.set(key, pub);
    }
  }
  return map;
}

function buildEmployeeLookup(employees: Employee[]): Map<string, Employee> {
  const map = new Map<string, Employee>();
  for (const emp of employees) {
    const key = normText(emp.name);
    if (key && !map.has(key)) map.set(key, emp);
  }
  return map;
}

/**
 * Parse and validate an Excel (.xlsx / .xls) customer sheet against existing publications,
 * employees, and customers WITHOUT mutating the database or silently creating masters.
 */
export function parseCustomerWorkbook(
  buffer: ArrayBuffer | Uint8Array,
  db: LedgerDatabase,
  defaultDate: string
): CustomerImportPreview {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: 'array' });
  } catch (err) {
    return {
      headerErrors: [
        err instanceof Error
          ? `Could not read Excel file: ${err.message}`
          : 'Could not read Excel file.',
      ],
      totalDataRows: 0,
      ready: [],
      duplicates: [],
      errors: [],
    };
  }

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return {
      headerErrors: ['Excel file contains no sheets.'],
      totalDataRows: 0,
      ready: [],
      duplicates: [],
      errors: [],
    };
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  if (rawRows.length === 0) {
    return {
      headerErrors: ['Sheet is empty.'],
      totalDataRows: 0,
      ready: [],
      duplicates: [],
      errors: [],
    };
  }

  const headers = (rawRows[0] ?? []).map(normHeader);
  const nameCol = matchColumnIndex(headers, NAME_HEADERS);
  const paperCol = matchColumnIndex(headers, PAPER_HEADERS);
  const locationCol = matchColumnIndex(headers, LOCATION_HEADERS);
  const supplierCol = matchColumnIndex(headers, SUPPLIER_HEADERS);
  const phoneCol = matchColumnIndex(headers, PHONE_HEADERS);
  const qtyCol = matchColumnIndex(headers, QTY_HEADERS);
  const billingCol = matchColumnIndex(headers, BILLING_TYPE_HEADERS);

  const headerErrors: string[] = [];
  if (nameCol < 0) headerErrors.push('Missing required column: "Name" (or "Customer Name").');
  if (paperCol < 0) headerErrors.push('Missing required column: "Paper" (or "Newspaper").');
  if (headerErrors.length > 0) {
    return { headerErrors, totalDataRows: 0, ready: [], duplicates: [], errors: [] };
  }

  const pubLookup = buildPublicationLookup(db.publications);
  const empLookup = buildEmployeeLookup(db.employees);
  const existingKeys = new Set<string>();
  for (const p of db.parties) {
    if (p.nameEn) existingKeys.add(customerNaturalKey(p.nameEn, p.area));
    if (p.nameTa) existingKeys.add(customerNaturalKey(p.nameTa, p.area));
  }

  interface GroupedCustomer {
    name: string;
    location: string;
    phone: string;
    billingType: 'monthly' | 'weekly' | 'daily';
    supplierId: string | undefined;
    supplierName: string;
    rowNumbers: number[];
    defaultQty: Record<string, number>;
    paperNames: Set<string>;
    hasFatalRowError: boolean;
  }

  const groups = new Map<string, GroupedCustomer>();
  const errors: CustomerImportError[] = [];
  let totalDataRows = 0;

  for (let i = 1; i < rawRows.length; i++) {
    const row = rawRows[i] ?? [];
    const rowNumber = i + 1; // 1-indexed Excel row number
    const rawName = String(row[nameCol] ?? '').trim();
    const rawPaper = String(row[paperCol] ?? '').trim();
    const rawLocation = locationCol >= 0 ? String(row[locationCol] ?? '').trim() : '';
    const rawSupplier = supplierCol >= 0 ? String(row[supplierCol] ?? '').trim() : '';
    const rawPhone = phoneCol >= 0 ? String(row[phoneCol] ?? '').trim() : '';
    const rawQty = qtyCol >= 0 ? String(row[qtyCol] ?? '').trim() : '';
    const rawBilling = billingCol >= 0 ? String(row[billingCol] ?? '').trim() : '';

    // Skip completely empty trailing rows
    if (!rawName && !rawPaper && !rawLocation && !rawSupplier && !rawPhone && !rawBilling) {
      continue;
    }
    totalDataRows += 1;

    if (!rawName) {
      errors.push({ rowNumber, name: '—', reason: 'Missing customer Name.' });
      continue;
    }

    if (!rawPaper) {
      errors.push({ rowNumber, name: rawName, reason: 'Missing Paper / Newspaper.' });
      continue;
    }

    // Parse optional quantity column (default 1 per paper)
    let rowQty = 1;
    if (rawQty !== '') {
      if (!/^\d+$/.test(rawQty) || Number(rawQty) <= 0) {
        errors.push({
          rowNumber,
          name: rawName,
          reason: `Invalid quantity "${rawQty}". Must be a positive whole number.`,
        });
        continue;
      }
      rowQty = Number(rawQty);
    }

    // Validate every paper token against existing publications (never auto-create)
    const tokens = splitPaperCell(rawPaper);
    if (tokens.length === 0) {
      errors.push({ rowNumber, name: rawName, reason: 'Missing Paper / Newspaper.' });
      continue;
    }
    const matchedPubs: Publication[] = [];
    const unknownPapers: string[] = [];
    for (const token of tokens) {
      const pub = pubLookup.get(normText(token));
      if (!pub) unknownPapers.push(token);
      else matchedPubs.push(pub);
    }
    if (unknownPapers.length > 0) {
      errors.push({
        rowNumber,
        name: rawName,
        reason: `Unknown newspaper(s): ${unknownPapers.join(', ')}. Add them first.`,
      });
      continue;
    }

    // Validate optional Supplier against existing employees (never auto-create)
    let matchedEmp: Employee | undefined;
    if (rawSupplier) {
      matchedEmp = empLookup.get(normText(rawSupplier));
      if (!matchedEmp) {
        errors.push({
          rowNumber,
          name: rawName,
          reason: `Unknown supplier "${rawSupplier}". Add this employee first.`,
        });
        continue;
      }
    }

    let parsedBilling: 'monthly' | 'weekly' | 'daily' = 'monthly';
    if (rawBilling !== '') {
      const b = normalizeBillingTypeCell(rawBilling);
      if (!b) {
        errors.push({
          rowNumber,
          name: rawName,
          reason: `Invalid Billing Type "${rawBilling}". Use Monthly, Weekly, or Daily.`,
        });
        continue;
      }
      parsedBilling = b;
    }

    const groupKey = customerNaturalKey(rawName, rawLocation);
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        name: rawName,
        location: rawLocation,
        phone: rawPhone,
        billingType: parsedBilling,
        supplierId: matchedEmp?.id,
        supplierName: matchedEmp?.name ?? '',
        rowNumbers: [],
        defaultQty: {},
        paperNames: new Set<string>(),
        hasFatalRowError: false,
      };
      groups.set(groupKey, group);
    } else if (matchedEmp) {
      if (group.supplierId && group.supplierId !== matchedEmp.id) {
        errors.push({
          rowNumber,
          name: rawName,
          reason: `Conflicting supplier "${matchedEmp.name}" (earlier row used "${group.supplierName}").`,
        });
        group.hasFatalRowError = true;
        continue;
      }
      group.supplierId = matchedEmp.id;
      group.supplierName = matchedEmp.name;
    }

    if (!group.phone && rawPhone) group.phone = rawPhone;
    group.rowNumbers.push(rowNumber);
    for (const pub of matchedPubs) {
      group.defaultQty[pub.id] = rowQty;
      group.paperNames.add(pub.nameEn?.trim() || pub.nameTa?.trim() || pub.id);
    }
  }

  const ready: ReadyCustomerImport[] = [];
  const duplicates: DuplicateCustomerImport[] = [];
  const baseSort = db.parties.reduce((m, p) => Math.max(m, p.sortOrder), 0);
  const stamp = Date.now();
  let nextIdx = 0;

  for (const [key, group] of groups.entries()) {
    if (group.hasFatalRowError) continue;

    if (existingKeys.has(key)) {
      duplicates.push({
        rowNumbers: group.rowNumbers,
        name: group.name,
        location: group.location,
        reason: 'Customer already exists with the same name and location.',
      });
      continue;
    }

    nextIdx += 1;
    const party: Party = {
      id: `party-imp-${stamp}-${nextIdx}`,
      nameTa: group.name,
      nameEn: group.name,
      phone: group.phone,
      area: group.location,
      assignedEmployeeId: group.supplierId,
      billingType: group.billingType,
      isHome: false,
      isIndividualHouse: true,
      commissionBps: 0,
      publicationCommissionBps: {},
      openingBalancePaise: 0,
      openingBalanceDate: defaultDate,
      defaultQty: group.defaultQty,
      sortOrder: baseSort + nextIdx,
      active: true,
    };

    ready.push({
      rowNumbers: group.rowNumbers,
      party,
      paperNames: [...group.paperNames],
      supplierName: group.supplierName,
    });
  }

  return {
    headerErrors,
    totalDataRows,
    ready,
    duplicates,
    errors,
  };
}

/** Build sample template rows using existing publications/employees when available. */
export function buildCustomerTemplateRows(db: LedgerDatabase): Array<Array<string | number>> {
  const pub1 = db.publications.find((p) => p.active)?.nameEn ?? 'Dinakaran';
  const pub2 =
    db.publications.filter((p) => p.active)[1]?.nameEn ?? 'Dinamalar';
  const sup1 = db.employees.find((e) => e.active)?.name ?? 'Ravi';

  return [
    ['Name', 'Paper', 'Location', 'Supplier', 'Phone', 'Billing Type'],
    ['Karthik Kumar', `${pub1}, ${pub2}`, 'North Street', sup1, '9876543210', 'Monthly'],
    ['Lakshmi Stores', pub1, 'Main Bazaar', sup1, '9876501234', 'Weekly'],
    ['Lakshmi Stores', pub2, 'Main Bazaar', sup1, '9876501234', 'Weekly'],
  ];
}

/** Generate an `.xlsx` binary buffer (used for both downloads and tests). */
export function createCustomerWorkbookBuffer(rows: Array<Array<string | number>>): Uint8Array {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 24 }, { wch: 26 }, { wch: 20 }, { wch: 18 }, { wch: 15 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Customers');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
}
