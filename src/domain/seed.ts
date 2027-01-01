import type { AgencySettings, LedgerDatabase } from './types';

export const CURRENT_SCHEMA_VERSION = 6;

export function createDefaultSettings(): AgencySettings {
  return {
    agencyNameTa: '',
    agencyNameEn: '',
    ownerName: '',
    address: '',
    phone: '',
    platformTarget: 'web_pwa',
    billingCycle: 'daily',
    returnMode: 'credit_and_restock',
    returnCreditBasis: 'net_after_commission',
    commissionScope: 'per_party',
    includeHomeInStock: true,
    billIndividualHouseCustomers: false,
    deductAbsenceFromSalary: false,
    backupReminderDays: 7,
    printerMode: 'a4',
    cashBookOpeningBalancePaise: 0,
    cashBookSecondPageConfirmed: true,
    sundayRateConfirmed: true,
    usersCount: 1,
    pcsCount: 1,
    textScale: 'normal',
    autoBackupEnabled: true,
    lastAutoBackupDate: null,
    lastManualBackupDate: null,
  };
}

/**
 * Completely empty starting database for a brand-new agency.
 * Zero pre-loaded newspapers, rates, employees, parties, extras, cash heads, or ledger records.
 */
export function createEmptyDatabase(): LedgerDatabase {
  const now = new Date().toISOString();
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    setupCompleted: false,
    users: [],
    publications: [],
    rateRules: [],
    employees: [],
    employeeSupplies: [],
    employeeReturns: [],
    employeeSalesLogs: [],
    attendance: [],
    salaryAdvances: [],
    extras: [],
    parties: [],
    commissionParties: [],
    partySupplies: [],
    partyPayments: [],
    returnLogs: [],
    monthlyBills: [],
    partyNameHistory: [],
    skippedDeliveries: [],
    purchases: [],
    supplies: [],
    returns: [],
    payments: [],
    cashHeads: [],
    cashEntries: [],
    auditLogs: [],
    settings: createDefaultSettings(),
  };
}
