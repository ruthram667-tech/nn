import type { ScreenId, UserRole } from './types';

/** Screens strictly restricted to Owner accounts (blocked for Staff). */
export const OWNER_ONLY_SCREENS: ReadonlySet<ScreenId> = new Set<ScreenId>([
  'employees',
  'reports',
  'setup',
  'backup',
]);

/** Screens Staff accounts are permitted to access. */
export const STAFF_ALLOWED_SCREENS: ReadonlySet<ScreenId> = new Set<ScreenId>([
  'dashboard',
  'purchase',
  'supply',
  'customers',
  'parties',
  'returns',
  'bills',
  'cashbook',
]);

export function canAccessScreen(role: UserRole | undefined, screen: ScreenId): boolean {
  if (!role) return false;
  if (role === 'owner') return true;
  return STAFF_ALLOWED_SCREENS.has(screen);
}

/** Only Owner may add, edit, deactivate, or delete newspapers and rate rules. */
export function canEditNewspapersOrRates(role: UserRole | undefined): boolean {
  return role === 'owner';
}

/** Only Owner may delete customer or bulk party records (Staff may view, add, and edit only). */
export function canDeleteCustomerRole(role: UserRole | undefined): boolean {
  return role === 'owner';
}

/** Only Owner may add/edit/delete Employees (including the Add Employee modal on Supply Sheet). */
export function canManageEmployees(role: UserRole | undefined): boolean {
  return role === 'owner';
}
