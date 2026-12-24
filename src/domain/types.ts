export type TextScale = 'normal' | 'large' | 'xlarge';

export type ReturnMode = 'credit_and_restock' | 'credit_only' | 'restock_only';
export type ReturnCreditBasis = 'net_after_commission' | 'gross_rate';
export type BillingCycle = 'daily' | 'weekly' | 'monthly';
export type CommissionScope = 'per_party' | 'per_party_publication';
export type PrinterMode = 'a4' | 'thermal80';
export type PlatformTarget = 'web_pwa' | 'windows_desktop' | 'android';
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0=Sun..6=Sat

export type ScreenId =
  | 'dashboard'
  | 'purchase'
  | 'supply'
  | 'stock'
  | 'bills'
  | 'cashbook'
  | 'reports'
  | 'masters'
  | 'backup';

export type ReportId =
  | 'daily_supply'
  | 'purchase_vs_supply'
  | 'party_statement'
  | 'monthly_bill'
  | 'outstanding_list'
  | 'publication_sales'
  | 'cash_book';

/** All money values are integer paise (₹1 = 100 paise). */
export type Paise = number;

/** Percentages stored as integer basis points (10% = 1000 bps, 7.5% = 750 bps). */
export type BasisPoints = number;

export interface Publication {
  id: string;
  nameTa: string;
  nameEn: string;
  shortName: string;
  sortOrder: number;
  active: boolean;
  rateConfirmed: boolean;
}

export interface RateRule {
  id: string;
  publicationId: string;
  effectiveFrom: string; // YYYY-MM-DD
  /** If null, applies to all days unless a weekday override exists. */
  weekday: WeekdayIndex | null;
  /** Optional special edition label (e.g. Pongal/Deepavali/Sunday supplement). */
  label?: string;
  ratePaise: Paise;
  isConfirmed: boolean;
}

export interface Party {
  id: string;
  nameTa: string;
  nameEn: string;
  phone: string;
  area: string;
  /** True for legacy home/own distribution rows preserved in storage. */
  isHome: boolean;
  /** True for individual house customer (vs agent/shop/line). */
  isIndividualHouse: boolean;
  /** Default commission in basis points (e.g. 1000 = 10%). */
  commissionBps: BasisPoints;
  /** Optional per-publication commission overrides (bps). */
  publicationCommissionBps: Record<string, BasisPoints>;
  /** Opening balance as of openingBalanceDate (paise, positive = due to agency). */
  openingBalancePaise: Paise;
  openingBalanceDate: string;
  /** Default daily supply quantities per publicationId. */
  defaultQty: Record<string, number>;
  sortOrder: number;
  active: boolean;
  /** True when the row is a clearly labeled sample breakdown (not from snippet). */
  isDemoSample?: boolean;
}

/** Purchase / Paper received entry keyed by date + publicationId. */
export interface PurchaseEntry {
  id: string;
  date: string; // YYYY-MM-DD
  publicationId: string;
  quantity: number;
  /** Optional manual override for Supplied copies on the Purchase screen. */
  suppliedOverride?: number | null;
  /** Optional manual override for Balance copies on the Purchase screen. */
  balanceOverride?: number | null;
  note?: string;
  updatedAt: string;
}

/** Daily supply entry keyed by date + partyId + publicationId. */
export interface SupplyEntry {
  id: string;
  date: string;
  partyId: string;
  publicationId: string;
  quantity: number;
  updatedAt: string;
}

/** Unsold return entry keyed by date + partyId + publicationId. */
export interface ReturnEntry {
  id: string;
  date: string;
  partyId: string;
  publicationId: string;
  quantity: number;
  updatedAt: string;
}

/** Payment received from a party. */
export interface PaymentEntry {
  id: string;
  date: string;
  partyId: string;
  amountPaise: Paise;
  mode: 'cash' | 'upi' | 'bank' | 'cheque';
  note?: string;
  createdAt: string;
}

export interface CashBookHead {
  id: string;
  nameTa: string;
  nameEn: string;
  category: 'bank' | 'hand_loan' | 'person' | 'place' | 'collection' | 'expense' | 'other';
  defaultType: 'income' | 'expense';
  active: boolean;
}

export interface CashBookEntry {
  id: string;
  date: string;
  type: 'income' | 'expense';
  headId: string;
  description: string;
  amountPaise: Paise;
  createdAt: string;
  /** Optional link to the originating PaymentEntry so deleting the payment cleans up cleanly. */
  linkedPaymentId?: string;
  isDemoSample?: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  screen: ScreenId | 'system';
  action: 'create' | 'update' | 'delete' | 'unlock' | 'backup' | 'restore' | 'settings';
  entityType: string;
  entityId: string;
  summary: string;
  before?: string;
  after?: string;
}

export interface AgencySettings {
  agencyNameTa: string;
  agencyNameEn: string;
  address: string;
  phone: string;
  platformTarget: PlatformTarget;
  billingCycle: BillingCycle;
  returnMode: ReturnMode;
  returnCreditBasis: ReturnCreditBasis;
  commissionScope: CommissionScope;
  includeHomeInStock: boolean;
  billIndividualHouseCustomers: boolean;
  printerMode: PrinterMode;
  cashBookOpeningBalancePaise: Paise;
  cashBookSecondPageConfirmed: boolean;
  sundayRateConfirmed: boolean;
  usersCount: number;
  pcsCount: number;
  textScale: TextScale;
  autoBackupEnabled: boolean;
  lastAutoBackupDate: string | null;
}

export interface LedgerDatabase {
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
  publications: Publication[];
  rateRules: RateRule[];
  parties: Party[];
  /** Previously used party/customer names for autocomplete across Supply Sheet & Supply Bill. */
  partyNameHistory: string[];
  purchases: PurchaseEntry[];
  supplies: SupplyEntry[];
  returns: ReturnEntry[];
  payments: PaymentEntry[];
  cashHeads: CashBookHead[];
  cashEntries: CashBookEntry[];
  auditLogs: AuditLogEntry[];
  settings: AgencySettings;
}

export interface DashboardSummary {
  date: string;
  totalRevenuePaise: Paise;
  totalResourcesQty: number;
  openingBalancePaise: Paise;
  currentCollectionPaise: Paise;
  totalPaise: Paise;
  closingBalancePaise: Paise;
}

export interface PurchaseRow {
  publication: Publication;
  ratePaise: Paise;
  rateRule: RateRule | null;
  receivedQty: number;
  computedSuppliedQty: number;
  suppliedQty: number;
  isSuppliedEdited: boolean;
  computedBalanceQty: number;
  balanceQty: number;
  isBalanceEdited: boolean;
  purchaseValuePaise: Paise;
}

export interface StockRow {
  publication: Publication;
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

export interface PartyBill {
  party: Party;
  date: string;
  lines: PartyBillLine[];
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

export interface BackupSnapshot {
  id: string;
  createdAt: string;
  label: string;
  reason: 'auto_daily' | 'manual' | 'pre_restore';
  schemaVersion: number;
  data: LedgerDatabase;
}
