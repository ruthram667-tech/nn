import type { WeekdayIndex } from '../domain/types';

export const WEEKDAYS: Record<WeekdayIndex, string> = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

export function weekdayLabel(idx: WeekdayIndex): string {
  return WEEKDAYS[idx];
}

/** Prefer English display name; fall back to Tamil text if user typed a Tamil name. */
export function pubLabel(pub: { nameEn: string; nameTa: string }): string {
  return pub.nameEn?.trim() || pub.nameTa?.trim() || '';
}

export function partyLabel(party: { nameEn: string; nameTa: string }): string {
  return party.nameEn?.trim() || party.nameTa?.trim() || '';
}

export function headLabel(head: { nameEn: string; nameTa: string }): string {
  return head.nameEn?.trim() || head.nameTa?.trim() || '';
}

export const STRINGS = {
  appName: 'Newspaper Ledger',
  offlineBadge: 'Offline',
  saved: 'Saved',
  saving: 'Saving...',
  today: 'Today',
  prevDay: 'Previous day',
  nextDay: 'Next day',
  save: 'Save',
  cancel: 'Cancel',
  add: 'Add',
  edit: 'Edit',
  delete: 'Delete',
  reset: 'Reset',
  undo: 'Undo',
  edited: 'edited',
  print: 'Print',
  printA4: 'Print A4 / PDF',
  printThermal: 'Print 80mm Receipt',
  exportExcel: 'Export Excel',
  exportCsv: 'Export CSV',
  search: 'Search...',
  total: 'Total',
  copies: 'Copies',
  rate: 'Rate',
  value: 'Value',
  amount: 'Amount',
  date: 'Date',
  note: 'Note',
  actions: 'Actions',
  noData: 'No entries yet',
  active: 'Active',
  disabled: 'Disabled',
  more: 'More',

  nav: {
    dashboard: 'Dashboard',
    purchase: 'Purchase',
    supply: 'Supply Sheet',
    stock: 'Stock',
    bills: 'Supply Bill',
    cashbook: 'Cash Book',
    employees: 'Employees',
    reports: 'Reports',
    setup: 'Setup',
    masters: 'Masters',
    backup: 'Backup',
  },

  dashboard: {
    title: 'Dashboard',
    totalRevenue: 'Total Revenue',
    totalResources: 'Total Resources',
    openingBalance: 'Opening Balance',
    currentCollection: 'Current Collection',
    closingBalance: 'Closing Balance',
    total: 'Total',
  },

  purchase: {
    title: 'Purchase',
    subtitle: 'Received = Supplied + Sales + Balance  •  Sales Amount = Sales × Rate',
    received: 'Received',
    supplied: 'Supplied',
    sales: 'Sales',
    balance: 'Balance',
    salesAmount: 'Sales Amount',
    copyPrev: 'Copy Previous Date',
    addNewspaper: 'Add New Newspaper',
    manual: 'Manual',
  },

  supply: {
    title: 'Supply Sheet',
    subtitle: 'Employees only  •  Sales = Supplied − Return  •  Syncs Supplied to Purchase.',
    employeeCol: 'Employee',
    suppliedCol: 'Supplied',
    salesCol: 'Sales',
    returnCol: 'Return',
    totalEmployeesRow: 'Total (Employees)',
    totalSuppliedRow: 'Total Supplied',
    totalReturnRow: 'Return',
    netBalanceRow: 'Net Supplied Balance',
    salesAmountRow: 'Sales Amount',
    clearDay: 'Clear Day',
    keyboardHint: 'Arrow keys move • Enter moves down • Sales Amount is display-only',
  },

  stock: {
    title: 'Stock',
    subtitle: 'Balance = Received − Supplied + Returns  •  Value = Balance × Rate',
    received: 'Received',
    supplied: 'Supplied',
    returns: 'Returns',
    balance: 'Balance',
    salesVal: 'Sales Value',
    mismatchAlert: 'Warning: Supplied copies exceed received copies for one or more newspapers.',
  },

  bills: {
    title: 'Supply Bill',
    subtitle: 'Generate customer bills and record payments on the same screen.',
    addBill: 'Add',
    allParties: 'Customers',
    gross: 'Gross Sales',
    commission: 'Commission',
    returnCredit: 'Return Credit',
    netBill: 'Net Bill',
    oldBalance: 'Opening Balance',
    totalDue: 'Total Due',
    paidToday: 'Payment Received',
    newBalance: 'Closing Balance',
    recordPayment: 'Record Payment',
    paymentMode: 'Mode',
    cash: 'Cash',
    upi: 'UPI',
    bank: 'Bank',
    cheque: 'Cheque',
    a4: 'A4 Bill',
    thermal: '80mm Receipt',
    receiptTitle: 'Newspaper Bill',
  },

  cashbook: {
    title: 'Cash Book',
    subtitle: 'Track dated income and expense entries by head.',
    income: 'Income',
    expense: 'Expense',
    openingCash: 'Opening Cash',
    closingCash: 'Closing Cash',
    head: 'Head',
    description: 'Description',
    addEntry: 'Add Entry',
    manageHeads: 'Manage Heads',
    fromDate: 'From',
    toDate: 'To',
    allHeads: 'All Heads',
  },

  reports: {
    title: 'Reports',
    daily_supply: 'Daily Supply Sheet',
    purchase_vs_supply: 'Purchase vs Supply',
    party_statement: 'Party Statement',
    monthly_bill: 'Monthly Bill',
    outstanding_list: 'Outstanding List',
    publication_sales: 'Publication Sales',
    cash_book: 'Cash Book Report',
    employee_collection: 'Employee Collection',
    attendance_report: 'Attendance',
    salary_sheet: 'Salary Sheet',
    extras_summary: 'Extras Summary',
    profit_report: 'Profit Report',
  },

  masters: {
    title: 'Masters',
    publicationsTab: 'Newspapers',
    ratesTab: 'Rates',
    partiesTab: 'Parties',
  },

  backup: {
    title: 'Backup',
    rulesTab: 'Agency & Rules',
    backupTab: 'Backup & Restore',
    auditTab: 'Audit Log',
    guideTab: 'User Guide',
  },
} as const;
