export type TextScale = 'normal' | 'large' | 'xlarge';

export type ReturnMode = 'credit_and_restock' | 'credit_only' | 'restock_only';
export type ReturnCreditBasis = 'net_after_commission' | 'gross_rate';
export type BillingCycle = 'daily' | 'weekly' | 'monthly';
export type CommissionScope = 'per_party' | 'per_party_publication';
export type PrinterMode = 'a4' | 'thermal80';
export type PlatformTarget = 'web_pwa' | 'windows_desktop' | 'android';
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0=Sun..6=Sat

export type UserRole = 'owner' | 'staff';
export type CustomerBillingType = 'monthly' | 'weekly' | 'daily';
export type MonthlyBillStatus = 'PENDING' | 'PAID' | 'ROLLED_OVER';
export type ReturnSourceType = 'employee' | 'party';
export type CashBookEntrySource = 'manual' | 'purchase_sales' | 'payment';
export type EmployeeRole = 'delivery' | 'collection' | 'office';
export type SalaryType = 'monthly' | 'daily';
export type AttendanceStatus = 'present' | 'absent';
export type ExtraType = 'income' | 'expense';
export type ExtraTarget = 'bill' | 'cashbook';
export type ExtraFrequency = 'one_time' | 'monthly';

export type ScreenId =
  | 'dashboard'
  | 'purchase'
  | 'supply'
  | 'employees'
  | 'customers'
  | 'parties'
  | 'returns'
  | 'bills'
  | 'cashbook'
  | 'reports'
  | 'setup'
  | 'backup';

export type ReportId =
  | 'daily_summary'
  | 'purchase_bill'
  | 'daily_supply'
  | 'purchase_vs_supply'
  | 'party_statement'
  | 'monthly_bill'
  | 'outstanding_list'
  | 'publication_sales'
  | 'cash_book'
  | 'employee_collection'
  | 'attendance_report'
  | 'salary_sheet'
  | 'extras_summary'
  | 'profit_report';

/** All money values are integer paise (₹1 = 100 paise). */
export type Paise = number;

/** Percentages stored as integer basis points (10% = 1000 bps, 7.5% = 750 bps). */
export type BasisPoints = number;

export interface PasswordRecord {
  saltHex: string;
  hashHex: string;
  iterations: number;
}

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  phone: string;
  password: PasswordRecord;
  /** Only set on Owner account; salted PBKDF2 hash of one-time recovery code. */
  recovery?: PasswordRecord;
  active: boolean;
  createdAt: string;
}

export type SyncStatus = 'synced' | 'pending' | 'conflict';
export type SyncPriority = 1 | 2 | 3 | 4;
export type SyncOperation = 'upsert' | 'delete';

/** Optional cloud-sync metadata present on synced records (schema v5+). */
export interface SyncMetadata {
  agencyId?: string;
  updatedAt?: string;
  deletedAt?: string | null;
  version?: number;
  syncStatus?: SyncStatus;
  clientMutationId?: string;
}

/** Local outbox queue entry stored in IndexedDB `sync_outbox` store (schema v5+). */
export interface SyncOutboxItem {
  id: string;
  table: string;
  recordId: string;
  operation: SyncOperation;
  priority: SyncPriority;
  payload: Record<string, unknown> | null;
  changedFields?: string[];
  /** Previous local snapshot attached for master field-level conflict merging. */
  baseSnapshot?: Record<string, unknown> | null;
  /** Remote server snapshot attached when a conflict is detected for Phase 9D review. */
  serverSnapshot?: Record<string, unknown> | null;
  baseVersion: number;
  clientMutationId: string;
  status: 'pending' | 'syncing' | 'conflict' | 'forbidden' | 'error';
  retryCount: number;
  lastError: string | null;
  createdAt: string;
  nextRetryAt: string | null;
}

/** Per-table delta sync cursor or device metadata stored in IndexedDB `sync_state`. */
export interface SyncCursorState {
  key: string;
  deviceId?: string;
  lastPulledAt: string | null;
  lastPulledId: string | null;
  updatedAt: string;
}

export interface Publication extends SyncMetadata {
  id: string;
  nameTa: string;
  nameEn: string;
  shortName: string;
  sortOrder: number;
  active: boolean;
  rateConfirmed: boolean;
}

export interface RateRule extends SyncMetadata {
  id: string;
  publicationId: string;
  effectiveFrom: string; // YYYY-MM-DD
  /** If null, applies to all days unless a weekday override exists. */
  weekday: WeekdayIndex | null;
  label?: string;
  /** Wholesale purchase rate per copy (integer paise). */
  purchaseRatePaise: Paise;
  /** Customer selling rate per copy (integer paise). */
  ratePaise: Paise;
  isConfirmed: boolean;
}

export interface Employee extends SyncMetadata {
  id: string;
  name: string;
  phone: string;
  role: EmployeeRole;
  area: string;
  salaryType: SalaryType;
  salaryPaise: Paise;
  joiningDate: string; // YYYY-MM-DD
  active: boolean;
}

export interface AttendanceEntry extends SyncMetadata {
  id: string;
  date: string; // YYYY-MM-DD
  employeeId: string;
  status: AttendanceStatus;
  note?: string;
  updatedAt: string;
}

export interface SalaryAdvance extends SyncMetadata {
  id: string;
  date: string; // YYYY-MM-DD
  employeeId: string;
  amountPaise: Paise;
  note?: string;
  createdAt: string;
}

export interface ExtraItem extends SyncMetadata {
  id: string;
  name: string;
  amountPaise: Paise;
  type: ExtraType;
  target: ExtraTarget;
  frequency: ExtraFrequency;
  /** Effective date (for one_time: applies on this date; for monthly: applies from this month onward). */
  date: string;
  /** Optional specific party ID when target === 'bill'. Omit for all billable parties. */
  partyId?: string;
  active: boolean;
}

export interface Party extends SyncMetadata {
  id: string;
  nameTa: string;
  nameEn: string;
  phone: string;
  area: string;
  /** Customer billing categorization: Monthly | Weekly | Daily (defaults 'monthly' in v6). */
  billingType?: CustomerBillingType;
  /** Optional assigned employee ID for collection & delivery tracking. */
  assignedEmployeeId?: string;
  /** True for legacy home/own distribution rows preserved in storage. */
  isHome: boolean;
  isIndividualHouse: boolean;
  commissionBps: BasisPoints;
  publicationCommissionBps: Record<string, BasisPoints>;
  openingBalancePaise: Paise;
  openingBalanceDate: string;
  defaultQty: Record<string, number>;
  sortOrder: number;
  active: boolean;
  isDemoSample?: boolean;
}

/** Dedicated Bulk Buyer / Commission Agent (strictly no salary fields). */
export interface CommissionParty extends SyncMetadata {
  id: string;
  name: string;
  phone: string;
  location: string;
  commissionBps: BasisPoints;
  openingBalancePaise: Paise;
  openingBalanceDate: string;
  defaultQty: Record<string, number>;
  active: boolean;
  notes?: string;
}

export interface PartyBulkSupplyEntry extends SyncMetadata {
  id: string;
  date: string;
  partyId: string;
  publicationId: string;
  quantity: number;
  updatedAt: string;
}

export interface PartyPaymentEntry extends SyncMetadata {
  id: string;
  date: string;
  partyId: string;
  amountPaise: Paise;
  mode: 'cash' | 'upi' | 'bank' | 'cheque';
  note?: string;
  createdAt: string;
}

/** Standalone Return Log tracking daily returns from either an Employee or a Party. */
export interface ReturnLogEntry extends SyncMetadata {
  id: string;
  date: string;
  sourceType: ReturnSourceType;
  sourceId: string;
  publicationId: string;
  quantity: number;
  notes?: string;
  updatedAt: string;
}

/** Actual daily sales cash handed over & optional pending amount override on the Supply Sheet. */
export interface EmployeeSalesEntry extends SyncMetadata {
  id: string;
  date: string;
  employeeId: string;
  publicationId: string;
  actualSalesPaise: Paise;
  pendingAmountPaise?: Paise | null;
  note?: string;
  updatedAt: string;
}

export interface MonthlyBillLineItem {
  publicationId: string;
  publicationName: string;
  dailyQty: number;
  daysInMonth: number;
  billedDays?: number;
  unitRatePaise: Paise;
  lineTotalPaise: Paise;
}

export interface MonthlyBillRecord extends SyncMetadata {
  id: string;
  monthISO: string; // YYYY-MM
  customerId: string;
  customerName: string;
  location: string;
  billingType: CustomerBillingType;
  assignedEmployeeId?: string;
  assignedEmployeeName?: string;
  daysInMonth: number;
  items: MonthlyBillLineItem[];
  paperCostPaise: Paise;
  paperTotalPaise: Paise;
  serviceChargePaise: Paise;
  currentMonthChargePaise: Paise;
  previousUnpaidCarryOverPaise: Paise;
  rolledOverFromBillId?: string;
  rolledOverFromMonth?: string;
  totalAmountDuePaise: Paise;
  paidAmountPaise: Paise;
  balanceDuePaise: Paise;
  status: MonthlyBillStatus;
  paidAt?: string;
  collectedByEmployeeId?: string;
  generatedAt: string;
  updatedAt: string;
}

export interface PurchaseEntry extends SyncMetadata {
  id: string;
  date: string;
  publicationId: string;
  quantity: number;
  suppliedOverride?: number | null;
  balanceOverride?: number | null;
  note?: string;
  updatedAt: string;
}

export interface SupplyEntry extends SyncMetadata {
  id: string;
  date: string;
  partyId: string;
  publicationId: string;
  quantity: number;
  updatedAt: string;
}

export interface ReturnEntry extends SyncMetadata {
  id: string;
  date: string;
  partyId: string;
  publicationId: string;
  quantity: number;
  updatedAt: string;
}

export type PaymentMode = 'cash' | 'upi' | 'bank' | 'cheque';

export interface PaymentEntry extends SyncMetadata {
  id: string;
  date: string;
  partyId: string;
  amountPaise: Paise;
  mode: PaymentMode;
  note?: string;
  monthlyBillId?: string;
  collectedByEmployeeId?: string;
  createdAt: string;
}

export interface CashBookHead extends SyncMetadata {
  id: string;
  nameTa: string;
  nameEn: string;
  category: 'bank' | 'hand_loan' | 'person' | 'place' | 'collection' | 'expense' | 'other';
  defaultType: 'income' | 'expense';
  active: boolean;
}

export interface CashBookEntry extends SyncMetadata {
  id: string;
  date: string;
  type: 'income' | 'expense';
  headId: string;
  /** Free-text custom Head label edited directly by the user. */
  headName?: string;
  /** Distinguishes manual entries vs idempotent Purchase Direct Sales auto-sync. */
  source?: CashBookEntrySource;
  description: string;
  amountPaise: Paise;
  createdAt: string;
  linkedPaymentId?: string;
  isDemoSample?: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  screen: ScreenId | 'auth' | 'system' | 'stock' | 'masters';
  action: 'create' | 'update' | 'delete' | 'unlock' | 'backup' | 'restore' | 'settings' | 'login' | 'logout';
  entityType: string;
  entityId: string;
  summary: string;
  actor?: string;
  before?: string;
  after?: string;
}

export interface AgencySettings {
  agencyNameTa: string;
  agencyNameEn: string;
  ownerName: string;
  address: string;
  phone: string;
  platformTarget: PlatformTarget;
  billingCycle: BillingCycle;
  returnMode: ReturnMode;
  returnCreditBasis: ReturnCreditBasis;
  commissionScope: CommissionScope;
  includeHomeInStock: boolean;
  billIndividualHouseCustomers: boolean;
  deductAbsenceFromSalary: boolean;
  backupReminderDays: number;
  printerMode: PrinterMode;
  cashBookOpeningBalancePaise: Paise;
  cashBookSecondPageConfirmed: boolean;
  sundayRateConfirmed: boolean;
  usersCount: number;
  pcsCount: number;
  textScale: TextScale;
  autoBackupEnabled: boolean;
  lastAutoBackupDate: string | null;
  lastManualBackupDate: string | null;
}

export interface EmployeeSupplyEntry extends SyncMetadata {
  id: string;
  date: string;
  employeeId: string;
  publicationId: string;
  quantity: number;
  updatedAt: string;
}

export interface EmployeeReturnEntry extends SyncMetadata {
  id: string;
  date: string;
  employeeId: string;
  publicationId: string;
  quantity: number;
  updatedAt: string;
}

export interface SkippedDeliveryEntry extends SyncMetadata {
  id: string;
  date: string;
  partyId: string;
  /** When omitted, skips all newspapers for this customer on this date. */
  publicationId?: string;
  note?: string;
  updatedAt: string;
}

export interface LedgerDatabase {
  schemaVersion: number;
  /** Optional cloud agency UUID assigned once online sync is enabled (Phase 9D). */
  agencyId?: string;
  createdAt: string;
  updatedAt: string;
  /** False on brand-new empty installs until the owner completes or finishes the Setup Wizard. */
  setupCompleted: boolean;
  users: AuthUser[];
  publications: Publication[];
  rateRules: RateRule[];
  employees: Employee[];
  employeeSupplies: EmployeeSupplyEntry[];
  employeeReturns: EmployeeReturnEntry[];
  employeeSalesLogs: EmployeeSalesEntry[];
  attendance: AttendanceEntry[];
  salaryAdvances: SalaryAdvance[];
  extras: ExtraItem[];
  parties: Party[];
  commissionParties: CommissionParty[];
  partySupplies: PartyBulkSupplyEntry[];
  partyPayments: PartyPaymentEntry[];
  returnLogs: ReturnLogEntry[];
  monthlyBills: MonthlyBillRecord[];
  partyNameHistory: string[];
  skippedDeliveries: SkippedDeliveryEntry[];
  purchases: PurchaseEntry[];
  supplies: SupplyEntry[];
  returns: ReturnEntry[];
  payments: PaymentEntry[];
  cashHeads: CashBookHead[];
  cashEntries: CashBookEntry[];
  auditLogs: AuditLogEntry[];
  settings: AgencySettings;
}

export type SaveResult = { ok: true } | { ok: false; error: string };

export type LoadDatabaseResult =
  | {
      ok: true;
      db: LedgerDatabase;
      migratedFromVersion?: number;
      preMigrationBackupSaved?: boolean;
    }
  | {
      ok: false;
      error: string;
      rawData: string | null;
    };

export interface DashboardSummary {
  date: string;
  totalRevenuePaise: Paise;
  totalResourcesQty: number;
  openingBalancePaise: Paise;
  currentCollectionPaise: Paise;
  totalPaise: Paise;
  closingBalancePaise: Paise;
}

export interface DashboardOverview {
  date: string;
  monthISO: string;
  purchaseReceivedMonthQty: number;
  purchaseReceivedDayQty: number;
  purchaseDirectSalesPaise: Paise;
  customerMonthlyBilledPaise: Paise;
  totalRevenuePaise: Paise;
  openingBalancePaise: Paise;
  currentCollectionPaise: Paise;
  totalPaise: Paise;
  closingBalancePaise: Paise;
  billableCustomerCount: number;
}

export interface MonthlyCustomerBillLine {
  publication: Publication;
  ratePaise: Paise;
  dailyQty: number;
  billedDays: number;
  billedCopies: number;
  skippedCopies: number;
  commissionBps: BasisPoints;
  grossPaise: Paise;
  commissionPaise: Paise;
  netPaise: Paise;
}

export interface MonthlyCustomerBillExtraLine {
  date: string;
  extra: ExtraItem;
  amountPaise: Paise;
}

export interface MonthlyCustomerBill {
  party: Party;
  monthISO: string;
  daysInMonth: number;
  lines: MonthlyCustomerBillLine[];
  extraLines: MonthlyCustomerBillExtraLine[];
  extrasTotalPaise: Paise;
  totalBilledCopies: number;
  totalSkippedCopies: number;
  skippedDeductionPaise: Paise;
  grossPaise: Paise;
  commissionPaise: Paise;
  netBillPaise: Paise;
  previousBalancePaise: Paise;
  totalDuePaise: Paise;
  paidPaise: Paise;
  closingBalancePaise: Paise;
  payments: PaymentEntry[];
  skippedDatesAll: string[];
  skippedPaperKeys: string[]; // `${date}|${publicationId}`
}

export interface PurchaseRow {
  publication: Publication;
  purchaseRatePaise: Paise;
  ratePaise: Paise;
  rateRule: RateRule | null;
  receivedQty: number;
  computedSuppliedQty: number;
  suppliedQty: number;
  isSuppliedEdited: boolean;
  computedBalanceQty: number;
  balanceQty: number;
  isBalanceEdited: boolean;
  salesQty: number;
  salesAmountPaise: Paise;
  isInvalid: boolean;
  validationError: string | null;
}

export interface EmployeeSupplySheetRow {
  employee: Employee;
  suppliedQty: number;
  returnQty: number;
  salesQty: number;
  isInvalid: boolean;
  validationError: string | null;
}

export interface EmployeeSupplySheetSummary {
  date: string;
  publication: Publication;
  ratePaise: Paise;
  rows: EmployeeSupplySheetRow[];
  totalEmployees: number;
  totalSuppliedQty: number;
  totalReturnQty: number;
  netSuppliedBalanceQty: number;
  salesAmountPaise: Paise;
}

export interface StockRow {
  publication: Publication;
  purchaseRatePaise: Paise;
  ratePaise: Paise;
  rateRule: RateRule | null;
  isRateConfirmed: boolean;
  isWeekdayOverride: boolean;
  receivedQty: number;
  suppliedQty: number;
  homeQty: number;
  returnsQty: number;
  balanceQty: number;
  balanceValuePaise: Paise;
  salesValuePaise: Paise;
  hasDiscrepancy: boolean;
}

export interface StockSummary {
  date: string;
  rows: StockRow[];
  totalReceivedQty: number;
  totalSuppliedQty: number;
  totalHomeQty: number;
  totalReturnsQty: number;
  totalBalanceQty: number;
  totalBalanceValuePaise: Paise;
  totalSalesValuePaise: Paise;
}

export interface PartyBillLine {
  publication: Publication;
  suppliedQty: number;
  returnedQty: number;
  ratePaise: Paise;
  isRateConfirmed: boolean;
  commissionBps: BasisPoints;
  grossPaise: Paise;
  commissionPaise: Paise;
  returnCreditPaise: Paise;
  netPaise: Paise;
}

export interface PartyBillExtraLine {
  extra: ExtraItem;
  amountPaise: Paise; // positive for charge (income), negative for discount/credit (expense)
}

export interface PartyBill {
  party: Party;
  date: string;
  lines: PartyBillLine[];
  extraLines: PartyBillExtraLine[];
  extrasTotalPaise: Paise;
  totalSuppliedQty: number;
  totalReturnedQty: number;
  grossPaise: Paise;
  commissionPaise: Paise;
  returnCreditPaise: Paise;
  netPaise: Paise;
  previousBalancePaise: Paise;
  totalDuePaise: Paise;
  paidPaise: Paise;
  newBalancePaise: Paise;
  payments: PaymentEntry[];
}

export interface CashBookSummary {
  openingBalancePaise: Paise;
  totalIncomePaise: Paise;
  totalExpensePaise: Paise;
  netChangePaise: Paise;
  closingBalancePaise: Paise;
  byHead: Array<{
    head: CashBookHead;
    incomePaise: Paise;
    expensePaise: Paise;
    count: number;
  }>;
}

export interface SalarySheetRow {
  employee: Employee;
  daysInMonth: number;
  presentDays: number;
  absentDays: number;
  baseSalaryPaise: Paise;
  absenceDeductionPaise: Paise;
  advancesPaise: Paise;
  netPayablePaise: Paise;
}

export interface ProfitSummary {
  fromDate: string;
  toDate: string;
  purchaseDirectSalesPaise: Paise;
  customerMonthlyBilledPaise: Paise;
  salesPaise: Paise;
  purchasesPaise: Paise;
  salariesPaise: Paise;
  expensesPaise: Paise;
  extraIncomePaise: Paise;
  profitPaise: Paise;
}

export interface BackupSnapshot {
  id: string;
  createdAt: string;
  label: string;
  reason: 'auto_daily' | 'manual' | 'pre_restore' | 'pre_migration';
  schemaVersion: number;
  data: LedgerDatabase;
}
