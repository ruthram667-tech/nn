import type { LedgerDatabase } from '../domain/types';

export type SyncTableName =
  | 'publications'
  | 'rateRules'
  | 'employees'
  | 'employeeSupplies'
  | 'employeeReturns'
  | 'attendance'
  | 'salaryAdvances'
  | 'extras'
  | 'parties'
  | 'skippedDeliveries'
  | 'purchases'
  | 'supplies'
  | 'returns'
  | 'payments'
  | 'cashHeads'
  | 'cashEntries'
  | 'settings'
  | 'auditLogs';

export const SYNCABLE_COLLECTION_TABLES = [
  'publications',
  'rateRules',
  'employees',
  'employeeSupplies',
  'employeeReturns',
  'attendance',
  'salaryAdvances',
  'extras',
  'parties',
  'skippedDeliveries',
  'purchases',
  'supplies',
  'returns',
  'payments',
  'cashHeads',
  'cashEntries',
] as const satisfies ReadonlyArray<keyof LedgerDatabase>;

export const MASTER_TABLES: ReadonlySet<string> = new Set([
  'parties',
  'rateRules',
  'publications',
  'employees',
]);

export const DAILY_OP_TABLES: ReadonlySet<string> = new Set([
  'purchases',
  'employeeSupplies',
  'employeeReturns',
  'skippedDeliveries',
  'attendance',
]);

export const FINANCIAL_TABLES: ReadonlySet<string> = new Set([
  'payments',
  'cashEntries',
  'extras',
  'salaryAdvances',
]);

/** Tables excluded from Staff delta pulls (Owner-only RLS in 002_rls.sql). */
export const OWNER_ONLY_SYNC_TABLES: ReadonlySet<string> = new Set([
  'settings',
  'attendance',
  'salaryAdvances',
  'auditLogs',
]);

/** Conflict columns matching partial unique natural keys in 001_schema.sql. */
export const NATURAL_CONFLICT_COLUMNS: Readonly<Record<string, string>> = {
  rate_rules: 'agency_id,publication_id,effective_from,weekday',
  purchases: 'agency_id,date,publication_id',
  employee_supplies: 'agency_id,date,employee_id,publication_id',
  employee_returns: 'agency_id,date,employee_id,publication_id',
  attendance: 'agency_id,date,employee_id',
  supplies: 'agency_id,date,party_id,publication_id',
  returns: 'agency_id,date,party_id,publication_id',
};

const LOCAL_TO_REMOTE_TABLE: Readonly<Record<string, string>> = {
  publications: 'publications',
  rateRules: 'rate_rules',
  employees: 'employees',
  employeeSupplies: 'employee_supplies',
  employeeReturns: 'employee_returns',
  attendance: 'attendance',
  salaryAdvances: 'salary_advances',
  extras: 'extras',
  parties: 'parties',
  skippedDeliveries: 'skipped_deliveries',
  purchases: 'purchases',
  supplies: 'supplies',
  returns: 'returns',
  payments: 'payments',
  cashHeads: 'cash_heads',
  cashEntries: 'cash_entries',
  settings: 'settings',
  auditLogs: 'audit_logs',
};

const REMOTE_TO_LOCAL_TABLE: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(LOCAL_TO_REMOTE_TABLE).map(([k, v]) => [v, k])
);

export function toRemoteTableName(localTable: string): string {
  return LOCAL_TO_REMOTE_TABLE[localTable] ?? localTable;
}

export function toLocalTableName(remoteTable: string): string {
  return REMOTE_TO_LOCAL_TABLE[remoteTable] ?? remoteTable;
}

function toInt(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.trunc(val);
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n)) return Math.trunc(n);
  }
  return fallback;
}

function toOptStr(val: unknown): string | undefined {
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

function toNullableStr(val: unknown): string | null {
  return typeof val === 'string' ? val : null;
}

function commonToRemote(row: Record<string, unknown>, agencyId: string, clientMutationId?: string) {
  return {
    id: String(row.id),
    agency_id: agencyId,
    updated_at: typeof row.updatedAt === 'string' ? row.updatedAt : new Date().toISOString(),
    deleted_at: row.deletedAt === undefined ? null : (row.deletedAt as string | null),
    version: typeof row.version === 'number' && Number.isInteger(row.version) ? row.version : 1,
    client_mutation_id:
      clientMutationId ??
      (typeof row.clientMutationId === 'string' ? row.clientMutationId : null),
  };
}

function commonFromRemote(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    agencyId: toOptStr(row.agency_id),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    deletedAt: toNullableStr(row.deleted_at),
    version: toInt(row.version, 1),
    syncStatus: 'synced' as const,
    clientMutationId: toOptStr(row.client_mutation_id),
  };
}

/** Map a local camelCase entity record to a Postgres snake_case row matching 001_schema.sql. */
export function toRemoteRow(
  table: string,
  localRow: Record<string, unknown>,
  agencyId: string,
  clientMutationId?: string
): Record<string, unknown> {
  // Strip private internal hints (e.g., _prevQuantity) before serializing to Postgres
  const base = commonToRemote(localRow, agencyId, clientMutationId);

  switch (table) {
    case 'publications':
      return {
        ...base,
        name_ta: String(localRow.nameTa ?? ''),
        name_en: String(localRow.nameEn ?? ''),
        short_name: String(localRow.shortName ?? ''),
        sort_order: toInt(localRow.sortOrder, 0),
        active: Boolean(localRow.active ?? true),
        rate_confirmed: Boolean(localRow.rateConfirmed ?? true),
      };
    case 'rateRules':
      return {
        ...base,
        publication_id: String(localRow.publicationId),
        effective_from: String(localRow.effectiveFrom),
        weekday: localRow.weekday === null || localRow.weekday === undefined ? null : toInt(localRow.weekday),
        label: toNullableStr(localRow.label),
        purchase_rate_paise: toInt(localRow.purchaseRatePaise, 0),
        rate_paise: toInt(localRow.ratePaise, 0),
        is_confirmed: Boolean(localRow.isConfirmed ?? true),
      };
    case 'employees':
      return {
        ...base,
        name: String(localRow.name ?? ''),
        phone: String(localRow.phone ?? ''),
        role: String(localRow.role ?? 'delivery'),
        area: String(localRow.area ?? ''),
        salary_type: String(localRow.salaryType ?? 'monthly'),
        salary_paise: toInt(localRow.salaryPaise, 0),
        joining_date: String(localRow.joiningDate),
        active: Boolean(localRow.active ?? true),
      };
    case 'employeeSupplies':
    case 'employeeReturns':
      return {
        ...base,
        date: String(localRow.date),
        employee_id: String(localRow.employeeId),
        publication_id: String(localRow.publicationId),
        quantity: toInt(localRow.quantity, 0),
      };
    case 'attendance':
      return {
        ...base,
        date: String(localRow.date),
        employee_id: String(localRow.employeeId),
        status: String(localRow.status ?? 'present'),
        note: toNullableStr(localRow.note),
      };
    case 'salaryAdvances':
      return {
        ...base,
        date: String(localRow.date),
        employee_id: String(localRow.employeeId),
        amount_paise: toInt(localRow.amountPaise, 0),
        note: toNullableStr(localRow.note),
        created_at:
          typeof localRow.createdAt === 'string' && localRow.createdAt
            ? localRow.createdAt
            : new Date().toISOString(),
      };
    case 'extras':
      return {
        ...base,
        name: String(localRow.name ?? ''),
        amount_paise: toInt(localRow.amountPaise, 0),
        type: String(localRow.type ?? 'expense'),
        target: String(localRow.target ?? 'cashbook'),
        frequency: String(localRow.frequency ?? 'one_time'),
        date: String(localRow.date),
        party_id: toNullableStr(localRow.partyId),
        active: Boolean(localRow.active ?? true),
      };
    case 'parties':
      return {
        ...base,
        name_ta: String(localRow.nameTa ?? ''),
        name_en: String(localRow.nameEn ?? ''),
        phone: String(localRow.phone ?? ''),
        area: String(localRow.area ?? ''),
        assigned_employee_id: toNullableStr(localRow.assignedEmployeeId),
        is_home: Boolean(localRow.isHome ?? false),
        is_individual_house: Boolean(localRow.isIndividualHouse ?? true),
        commission_bps: toInt(localRow.commissionBps, 0),
        publication_commission_bps:
          localRow.publicationCommissionBps && typeof localRow.publicationCommissionBps === 'object'
            ? localRow.publicationCommissionBps
            : {},
        opening_balance_paise: toInt(localRow.openingBalancePaise, 0),
        opening_balance_date: String(localRow.openingBalanceDate),
        default_qty:
          localRow.defaultQty && typeof localRow.defaultQty === 'object' ? localRow.defaultQty : {},
        sort_order: toInt(localRow.sortOrder, 0),
        active: Boolean(localRow.active ?? true),
        is_demo_sample: Boolean(localRow.isDemoSample ?? false),
      };
    case 'skippedDeliveries':
      return {
        ...base,
        date: String(localRow.date),
        party_id: String(localRow.partyId),
        publication_id: toNullableStr(localRow.publicationId),
        note: toNullableStr(localRow.note),
      };
    case 'purchases':
      return {
        ...base,
        date: String(localRow.date),
        publication_id: String(localRow.publicationId),
        quantity: toInt(localRow.quantity, 0),
        supplied_override:
          localRow.suppliedOverride === null || localRow.suppliedOverride === undefined
            ? null
            : toInt(localRow.suppliedOverride),
        balance_override:
          localRow.balanceOverride === null || localRow.balanceOverride === undefined
            ? null
            : toInt(localRow.balanceOverride),
        note: toNullableStr(localRow.note),
      };
    case 'supplies':
    case 'returns':
      return {
        ...base,
        date: String(localRow.date),
        party_id: String(localRow.partyId),
        publication_id: String(localRow.publicationId),
        quantity: toInt(localRow.quantity, 0),
      };
    case 'payments':
      return {
        ...base,
        date: String(localRow.date),
        party_id: String(localRow.partyId),
        amount_paise: toInt(localRow.amountPaise, 0),
        mode: String(localRow.mode ?? 'cash'),
        note: toNullableStr(localRow.note),
        created_at:
          typeof localRow.createdAt === 'string' && localRow.createdAt
            ? localRow.createdAt
            : new Date().toISOString(),
      };
    case 'cashHeads':
      return {
        ...base,
        name_ta: String(localRow.nameTa ?? ''),
        name_en: String(localRow.nameEn ?? ''),
        category: String(localRow.category ?? 'other'),
        default_type: String(localRow.defaultType ?? 'expense'),
        active: Boolean(localRow.active ?? true),
      };
    case 'cashEntries':
      return {
        ...base,
        date: String(localRow.date),
        type: String(localRow.type ?? 'expense'),
        head_id: String(localRow.headId),
        description: String(localRow.description ?? ''),
        amount_paise: toInt(localRow.amountPaise, 0),
        linked_payment_id: toNullableStr(localRow.linkedPaymentId),
        is_demo_sample: Boolean(localRow.isDemoSample ?? false),
        created_at:
          typeof localRow.createdAt === 'string' && localRow.createdAt
            ? localRow.createdAt
            : new Date().toISOString(),
      };
    case 'settings':
      return {
        ...commonToRemote({ ...localRow, id: agencyId }, agencyId, clientMutationId),
        agency_name_ta: String(localRow.agencyNameTa ?? ''),
        agency_name_en: String(localRow.agencyNameEn ?? ''),
        owner_name: String(localRow.ownerName ?? ''),
        address: String(localRow.address ?? ''),
        phone: String(localRow.phone ?? ''),
        platform_target: String(localRow.platformTarget ?? 'web_pwa'),
        billing_cycle: String(localRow.billingCycle ?? 'monthly'),
        return_mode: String(localRow.returnMode ?? 'credit_and_restock'),
        return_credit_basis: String(localRow.returnCreditBasis ?? 'net_after_commission'),
        commission_scope: String(localRow.commissionScope ?? 'per_party'),
        include_home_in_stock: Boolean(localRow.includeHomeInStock ?? true),
        bill_individual_house_customers: Boolean(localRow.billIndividualHouseCustomers ?? false),
        deduct_absence_from_salary: Boolean(localRow.deductAbsenceFromSalary ?? false),
        backup_reminder_days: toInt(localRow.backupReminderDays, 7),
        printer_mode: String(localRow.printerMode ?? 'a4'),
        cash_book_opening_balance_paise: toInt(localRow.cashBookOpeningBalancePaise, 0),
        cash_book_second_page_confirmed: Boolean(localRow.cashBookSecondPageConfirmed ?? true),
        sunday_rate_confirmed: Boolean(localRow.sundayRateConfirmed ?? true),
        users_count: toInt(localRow.usersCount, 1),
        pcs_count: toInt(localRow.pcsCount, 1),
        text_scale: String(localRow.textScale ?? 'normal'),
        auto_backup_enabled: Boolean(localRow.autoBackupEnabled ?? true),
        last_auto_backup_date: toNullableStr(localRow.lastAutoBackupDate),
        last_manual_backup_date: toNullableStr(localRow.lastManualBackupDate),
      };
    case 'auditLogs':
      return {
        id: String(localRow.id),
        agency_id: agencyId,
        actor_user_id: toNullableStr(localRow.actorUserId),
        actor: String(localRow.actor ?? ''),
        timestamp:
          typeof localRow.timestamp === 'string' && localRow.timestamp
            ? localRow.timestamp
            : new Date().toISOString(),
        screen: String(localRow.screen ?? 'system'),
        action: String(localRow.action ?? 'update'),
        entity_type: String(localRow.entityType ?? ''),
        entity_id: String(localRow.entityId ?? ''),
        summary: String(localRow.summary ?? ''),
        before_state: toNullableStr(localRow.before),
        after_state: toNullableStr(localRow.after),
      };
    default:
      throw new Error(`Unsupported sync table: ${table}`);
  }
}

/** Map a Postgres snake_case row back to the local camelCase entity record. */
export function fromRemoteRow(
  table: string,
  remoteRow: Record<string, unknown>
): Record<string, unknown> {
  const base = commonFromRemote(remoteRow);

  switch (table) {
    case 'publications':
      return {
        ...base,
        nameTa: String(remoteRow.name_ta ?? ''),
        nameEn: String(remoteRow.name_en ?? ''),
        shortName: String(remoteRow.short_name ?? ''),
        sortOrder: toInt(remoteRow.sort_order, 0),
        active: Boolean(remoteRow.active ?? true),
        rateConfirmed: Boolean(remoteRow.rate_confirmed ?? true),
      };
    case 'rateRules':
      return {
        ...base,
        publicationId: String(remoteRow.publication_id),
        effectiveFrom: String(remoteRow.effective_from),
        weekday:
          remoteRow.weekday === null || remoteRow.weekday === undefined
            ? null
            : toInt(remoteRow.weekday),
        label: toOptStr(remoteRow.label),
        purchaseRatePaise: toInt(remoteRow.purchase_rate_paise, 0),
        ratePaise: toInt(remoteRow.rate_paise, 0),
        isConfirmed: Boolean(remoteRow.is_confirmed ?? true),
      };
    case 'employees':
      return {
        ...base,
        name: String(remoteRow.name ?? ''),
        phone: String(remoteRow.phone ?? ''),
        role: String(remoteRow.role ?? 'delivery'),
        area: String(remoteRow.area ?? ''),
        salaryType: String(remoteRow.salary_type ?? 'monthly'),
        salaryPaise: toInt(remoteRow.salary_paise, 0),
        joiningDate: String(remoteRow.joining_date ?? ''),
        active: Boolean(remoteRow.active ?? true),
      };
    case 'employeeSupplies':
    case 'employeeReturns':
      return {
        ...base,
        date: String(remoteRow.date),
        employeeId: String(remoteRow.employee_id),
        publicationId: String(remoteRow.publication_id),
        quantity: toInt(remoteRow.quantity, 0),
      };
    case 'attendance':
      return {
        ...base,
        date: String(remoteRow.date),
        employeeId: String(remoteRow.employee_id),
        status: String(remoteRow.status ?? 'present'),
        note: toOptStr(remoteRow.note),
      };
    case 'salaryAdvances':
      return {
        ...base,
        date: String(remoteRow.date),
        employeeId: String(remoteRow.employee_id),
        amountPaise: toInt(remoteRow.amount_paise, 0),
        note: toOptStr(remoteRow.note),
        createdAt: String(remoteRow.created_at ?? base.updatedAt),
      };
    case 'extras':
      return {
        ...base,
        name: String(remoteRow.name ?? ''),
        amountPaise: toInt(remoteRow.amount_paise, 0),
        type: String(remoteRow.type ?? 'expense'),
        target: String(remoteRow.target ?? 'cashbook'),
        frequency: String(remoteRow.frequency ?? 'one_time'),
        date: String(remoteRow.date),
        partyId: toOptStr(remoteRow.party_id),
        active: Boolean(remoteRow.active ?? true),
      };
    case 'parties':
      return {
        ...base,
        nameTa: String(remoteRow.name_ta ?? ''),
        nameEn: String(remoteRow.name_en ?? ''),
        phone: String(remoteRow.phone ?? ''),
        area: String(remoteRow.area ?? ''),
        assignedEmployeeId: toOptStr(remoteRow.assigned_employee_id),
        isHome: Boolean(remoteRow.is_home ?? false),
        isIndividualHouse: Boolean(remoteRow.is_individual_house ?? true),
        commissionBps: toInt(remoteRow.commission_bps, 0),
        publicationCommissionBps:
          remoteRow.publication_commission_bps &&
          typeof remoteRow.publication_commission_bps === 'object'
            ? remoteRow.publication_commission_bps
            : {},
        openingBalancePaise: toInt(remoteRow.opening_balance_paise, 0),
        openingBalanceDate: String(remoteRow.opening_balance_date),
        defaultQty:
          remoteRow.default_qty && typeof remoteRow.default_qty === 'object'
            ? remoteRow.default_qty
            : {},
        sortOrder: toInt(remoteRow.sort_order, 0),
        active: Boolean(remoteRow.active ?? true),
        isDemoSample: Boolean(remoteRow.is_demo_sample ?? false),
      };
    case 'skippedDeliveries':
      return {
        ...base,
        date: String(remoteRow.date),
        partyId: String(remoteRow.party_id),
        publicationId: toOptStr(remoteRow.publication_id),
        note: toOptStr(remoteRow.note),
      };
    case 'purchases':
      return {
        ...base,
        date: String(remoteRow.date),
        publicationId: String(remoteRow.publication_id),
        quantity: toInt(remoteRow.quantity, 0),
        suppliedOverride:
          remoteRow.supplied_override === null || remoteRow.supplied_override === undefined
            ? null
            : toInt(remoteRow.supplied_override),
        balanceOverride:
          remoteRow.balance_override === null || remoteRow.balance_override === undefined
            ? null
            : toInt(remoteRow.balance_override),
        note: toOptStr(remoteRow.note),
      };
    case 'supplies':
    case 'returns':
      return {
        ...base,
        date: String(remoteRow.date),
        partyId: String(remoteRow.party_id),
        publicationId: String(remoteRow.publication_id),
        quantity: toInt(remoteRow.quantity, 0),
      };
    case 'payments':
      return {
        ...base,
        date: String(remoteRow.date),
        partyId: String(remoteRow.party_id),
        amountPaise: toInt(remoteRow.amount_paise, 0),
        mode: String(remoteRow.mode ?? 'cash'),
        note: toOptStr(remoteRow.note),
        createdAt: String(remoteRow.created_at ?? base.updatedAt),
      };
    case 'cashHeads':
      return {
        ...base,
        nameTa: String(remoteRow.name_ta ?? ''),
        nameEn: String(remoteRow.name_en ?? ''),
        category: String(remoteRow.category ?? 'other'),
        defaultType: String(remoteRow.default_type ?? 'expense'),
        active: Boolean(remoteRow.active ?? true),
      };
    case 'cashEntries':
      return {
        ...base,
        date: String(remoteRow.date),
        type: String(remoteRow.type ?? 'expense'),
        headId: String(remoteRow.head_id),
        description: String(remoteRow.description ?? ''),
        amountPaise: toInt(remoteRow.amount_paise, 0),
        linkedPaymentId: toOptStr(remoteRow.linked_payment_id),
        isDemoSample: Boolean(remoteRow.is_demo_sample ?? false),
        createdAt: String(remoteRow.created_at ?? base.updatedAt),
      };
    case 'settings':
      return {
        agencyNameTa: String(remoteRow.agency_name_ta ?? ''),
        agencyNameEn: String(remoteRow.agency_name_en ?? ''),
        ownerName: String(remoteRow.owner_name ?? ''),
        address: String(remoteRow.address ?? ''),
        phone: String(remoteRow.phone ?? ''),
        platformTarget: String(remoteRow.platform_target ?? 'web_pwa'),
        billingCycle: String(remoteRow.billing_cycle ?? 'monthly'),
        returnMode: String(remoteRow.return_mode ?? 'credit_and_restock'),
        returnCreditBasis: String(remoteRow.return_credit_basis ?? 'net_after_commission'),
        commissionScope: String(remoteRow.commission_scope ?? 'per_party'),
        includeHomeInStock: Boolean(remoteRow.include_home_in_stock ?? true),
        billIndividualHouseCustomers: Boolean(remoteRow.bill_individual_house_customers ?? false),
        deductAbsenceFromSalary: Boolean(remoteRow.deduct_absence_from_salary ?? false),
        backupReminderDays: toInt(remoteRow.backup_reminder_days, 7),
        printerMode: String(remoteRow.printer_mode ?? 'a4'),
        cashBookOpeningBalancePaise: toInt(remoteRow.cash_book_opening_balance_paise, 0),
        cashBookSecondPageConfirmed: Boolean(remoteRow.cash_book_second_page_confirmed ?? true),
        sundayRateConfirmed: Boolean(remoteRow.sunday_rate_confirmed ?? true),
        usersCount: toInt(remoteRow.users_count, 1),
        pcsCount: toInt(remoteRow.pcs_count, 1),
        textScale: String(remoteRow.text_scale ?? 'normal'),
        autoBackupEnabled: Boolean(remoteRow.auto_backup_enabled ?? true),
        lastAutoBackupDate: toNullableStr(remoteRow.last_auto_backup_date),
        lastManualBackupDate: toNullableStr(remoteRow.last_manual_backup_date),
      };
    case 'auditLogs':
      return {
        id: String(remoteRow.id),
        timestamp: String(remoteRow.timestamp ?? new Date().toISOString()),
        screen: String(remoteRow.screen ?? 'system'),
        action: String(remoteRow.action ?? 'update'),
        entityType: String(remoteRow.entity_type ?? ''),
        entityId: String(remoteRow.entity_id ?? ''),
        summary: String(remoteRow.summary ?? ''),
        actor: toOptStr(remoteRow.actor),
        before: toOptStr(remoteRow.before_state),
        after: toOptStr(remoteRow.after_state),
      };
    default:
      throw new Error(`Unsupported sync table: ${table}`);
  }
}
