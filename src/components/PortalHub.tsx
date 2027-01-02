import React from 'react';
import type { ScreenId } from '../domain/types';

interface HubModule {
  id: ScreenId;
  label: string;
  description: string;
  ownerOnly?: boolean;
  icon: React.FC;
}

const DashboardArt: React.FC = () => (
  <svg viewBox="0 0 96 68" className="h-16 w-24" fill="none" aria-hidden="true">
    <rect x="16" y="4" width="28" height="16" rx="3" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <rect x="20" y="9" width="14" height="2.6" rx="1.3" fill="#9CA3AF" />
    <rect x="20" y="14" width="20" height="3" rx="1.5" fill="#43A047" />
    <rect x="52" y="4" width="28" height="16" rx="3" fill="#FFFFFF" stroke="#E5E7EB" strokeWidth="1.6" />
    <rect x="56" y="9" width="12" height="2.6" rx="1.3" fill="#9CA3AF" />
    <rect x="56" y="14" width="18" height="3" rx="1.5" fill="#43A047" />
    <rect x="16" y="25" width="64" height="34" rx="4" fill="#FFFFFF" stroke="#E5E7EB" strokeWidth="1.6" />
    <rect x="24" y="44" width="7" height="10" rx="1.5" fill="#F0F2F5" stroke="#9CA3AF" strokeWidth="1.2" />
    <rect x="36" y="34" width="7" height="20" rx="1.5" fill="#E6F5E8" stroke="#43A047" strokeWidth="1.4" />
    <rect x="48" y="38" width="7" height="16" rx="1.5" fill="#43A047" />
    <rect x="60" y="41" width="7" height="13" rx="1.5" fill="#1F2937" />
    <rect x="70" y="34" width="5" height="20" rx="1.5" fill="#E53935" />
    <circle cx="24" cy="34" r="3" fill="#FFFFFF" stroke="#9CA3AF" strokeWidth="1.3" />
  </svg>
);

const PurchaseArt: React.FC = () => (
  <svg viewBox="0 0 96 68" className="h-16 w-24" fill="none" aria-hidden="true">
    <rect x="16" y="12" width="58" height="40" rx="5" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <rect x="22" y="19" width="24" height="12" rx="2" fill="#E6F5E8" stroke="#43A047" strokeWidth="1.2" />
    <rect x="51" y="19" width="16" height="3" rx="1.5" fill="#9CA3AF" />
    <rect x="51" y="25" width="14" height="3" rx="1.5" fill="#D1D5DB" />
    <rect x="22" y="36" width="40" height="3" rx="1.5" fill="#D1D5DB" />
    <rect x="22" y="42" width="32" height="3" rx="1.5" fill="#43A047" />
    <circle cx="71" cy="46" r="10" fill="#43A047" />
    <path d="M66.8 46.2l2.9 3 5.5-5.7" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const SupplySheetArt: React.FC = () => (
  <svg viewBox="0 0 96 68" className="h-16 w-24" fill="none" aria-hidden="true">
    <rect x="26" y="10" width="38" height="48" rx="4" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <rect x="36" y="5" width="18" height="9" rx="2.5" fill="#43A047" />
    <path d="M33 24l2 2 4-4" stroke="#43A047" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="43" y="23" width="14" height="2.6" rx="1.3" fill="#1F2937" />
    <path d="M33 34l2 2 4-4" stroke="#43A047" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="43" y="33" width="14" height="2.6" rx="1.3" fill="#1F2937" />
    <circle cx="35.5" cy="44" r="2.2" fill="#E53935" />
    <rect x="43" y="43" width="12" height="2.6" rx="1.3" fill="#9CA3AF" />
    <circle cx="64" cy="48" r="9.5" fill="#E6F5E8" stroke="#2E7D32" strokeWidth="1.6" />
    <path d="M68 48h-7.5M63.5 44.5L60 48l3.5 3.5" stroke="#2E7D32" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const EmployeesArt: React.FC = () => (
  <svg viewBox="0 0 96 68" className="h-16 w-24" fill="none" aria-hidden="true">
    <circle cx="31" cy="24" r="7.5" fill="#E6F5E8" stroke="#43A047" strokeWidth="1.5" />
    <path d="M18 46c0-6.5 5.8-11 13-11s13 4.5 13 11" stroke="#43A047" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="46" cy="22" r="6.5" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.5" />
    <path d="M37 42c1.2-5 4.6-8 9-8" stroke="#1F2937" strokeWidth="1.5" strokeLinecap="round" />
    <rect x="49" y="29" width="30" height="23" rx="3.5" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <rect x="54" y="34" width="10" height="10" rx="2" fill="#E6F5E8" stroke="#43A047" strokeWidth="1.2" />
    <rect x="67" y="35" width="8" height="2.4" rx="1.2" fill="#1F2937" />
    <rect x="67" y="40" width="6" height="2.4" rx="1.2" fill="#9CA3AF" />
    <circle cx="74" cy="47" r="2.2" fill="#E53935" />
  </svg>
);

const CustomersArt: React.FC = () => (
  <svg viewBox="0 0 96 68" className="h-16 w-24" fill="none" aria-hidden="true">
    <rect x="16" y="16" width="44" height="32" rx="4" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <circle cx="29" cy="28" r="5" fill="#E6F5E8" stroke="#43A047" strokeWidth="1.4" />
    <path d="M22 41c1.2-4 3.8-6 7-6s5.8 2 7 6" stroke="#43A047" strokeWidth="1.4" strokeLinecap="round" />
    <rect x="41" y="26" width="13" height="2.8" rx="1.4" fill="#1F2937" />
    <rect x="41" y="32" width="10" height="2.6" rx="1.3" fill="#9CA3AF" />
    <rect x="41" y="38" width="12" height="2.6" rx="1.3" fill="#D1D5DB" />
    <rect x="54" y="34" width="24" height="24" rx="4" fill="#E6F5E8" stroke="#2E7D32" strokeWidth="1.6" />
    <path d="M66 51V40M61.5 44.5L66 40l4.5 4.5" stroke="#2E7D32" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const SupplyBillArt: React.FC = () => (
  <svg viewBox="0 0 96 68" className="h-16 w-24" fill="none" aria-hidden="true">
    <path
      d="M28 10h34v47l-5.5-4-5.5 4-5.5-4-5.5 4-5.5-4-5.5 4V10z"
      fill="#FFFFFF"
      stroke="#1F2937"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <text x="34" y="27" fill="#43A047" fontSize="14" fontWeight="700" fontFamily="system-ui, sans-serif">
      ₹
    </text>
    <rect x="45" y="20" width="11" height="2.5" rx="1.25" fill="#9CA3AF" />
    <rect x="34" y="34" width="22" height="2.5" rx="1.25" fill="#1F2937" />
    <rect x="34" y="40" width="16" height="2.5" rx="1.25" fill="#D1D5DB" />
    <rect x="34" y="46" width="19" height="2.5" rx="1.25" fill="#D1D5DB" />
    <circle cx="65" cy="14" r="7.5" fill="#E53935" />
    <rect x="64" y="9.5" width="2" height="5.5" rx="1" fill="#FFFFFF" />
    <circle cx="65" cy="17.8" r="1.2" fill="#FFFFFF" />
  </svg>
);

const CashBookArt: React.FC = () => (
  <svg viewBox="0 0 96 68" className="h-16 w-24" fill="none" aria-hidden="true">
    <rect x="17" y="10" width="34" height="46" rx="4" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <rect x="17" y="10" width="7" height="46" rx="2" fill="#E6F5E8" stroke="#43A047" strokeWidth="1.4" />
    <rect x="29" y="21" width="16" height="2.6" rx="1.3" fill="#9CA3AF" />
    <rect x="29" y="28" width="14" height="2.6" rx="1.3" fill="#D1D5DB" />
    <path d="M59 13v13M55.5 22.5L59 26l3.5-3.5" stroke="#2E7D32" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M71 26V13M67.5 16.5L71 13l3.5 3.5" stroke="#E53935" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="47" y="31" width="31" height="21" rx="4" fill="#E6F5E8" stroke="#2E7D32" strokeWidth="1.6" />
    <rect x="66" y="38.5" width="12" height="6" rx="3" fill="#FFFFFF" stroke="#2E7D32" strokeWidth="1.4" />
    <circle cx="70" cy="41.5" r="1.2" fill="#2E7D32" />
  </svg>
);

const ReportsArt: React.FC = () => (
  <svg viewBox="0 0 96 68" className="h-16 w-24" fill="none" aria-hidden="true">
    <rect x="18" y="10" width="44" height="42" rx="4" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <circle cx="33" cy="26" r="8" fill="#E6F5E8" stroke="#43A047" strokeWidth="1.5" />
    <path d="M33 18v8h8" stroke="#1F2937" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="46" y="20" width="10" height="2.5" rx="1.25" fill="#9CA3AF" />
    <rect x="46" y="26" width="8" height="2.5" rx="1.25" fill="#D1D5DB" />
    <rect x="26" y="40" width="6" height="6" rx="1" fill="#9CA3AF" />
    <rect x="35" y="36" width="6" height="10" rx="1" fill="#43A047" />
    <rect x="44" y="38" width="6" height="8" rx="1" fill="#1F2937" />
    <rect x="54" y="33" width="24" height="25" rx="4" fill="#E6F5E8" stroke="#2E7D32" strokeWidth="1.6" />
    <path d="M66 39v11M61.5 45.5L66 50l4.5-4.5" stroke="#2E7D32" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const SetupWizardArt: React.FC = () => (
  <svg viewBox="0 0 96 68" className="h-16 w-24" fill="none" aria-hidden="true">
    <rect x="18" y="12" width="40" height="38" rx="4" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <path d="M25 22h26M25 31h26M25 40h26" stroke="#D1D5DB" strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="33" cy="22" r="3.4" fill="#43A047" />
    <circle cx="44" cy="31" r="3.4" fill="#1F2937" />
    <circle cx="36" cy="40" r="3.4" fill="#43A047" />
    <rect x="52" y="29" width="26" height="25" rx="4" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <rect x="52" y="29" width="26" height="7" rx="3" fill="#43A047" />
    <rect x="58" y="42" width="8" height="3" rx="1.5" fill="#1F2937" />
    <circle cx="71" cy="44" r="2.6" fill="#E53935" />
  </svg>
);

const BackupUsersArt: React.FC = () => (
  <svg viewBox="0 0 96 68" className="h-16 w-24" fill="none" aria-hidden="true">
    <path
      d="M36 9L18 16.5v16c0 12.2 7.8 20.6 18 24.5 10.2-3.9 18-12.3 18-24.5v-16L36 9z"
      fill="#E6F5E8"
      stroke="#2E7D32"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <rect x="30" y="30" width="12" height="10" rx="2" fill="#FFFFFF" stroke="#2E7D32" strokeWidth="1.6" />
    <path d="M32.5 30v-3a3.5 3.5 0 017 0v3" stroke="#2E7D32" strokeWidth="1.6" />
    <ellipse cx="66" cy="35" rx="12" ry="4.5" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <path d="M54 35v16c0 2.5 5.4 4.5 12 4.5s12-2 12-4.5V35" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <path d="M54 43c0 2.5 5.4 4.5 12 4.5s12-2 12-4.5" stroke="#43A047" strokeWidth="1.4" />
    <circle cx="67" cy="18" r="8" fill="#FFFFFF" stroke="#2E7D32" strokeWidth="1.5" />
    <path d="M63.5 18h7M67.5 15l3 3-3 3" stroke="#2E7D32" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const PartiesArt: React.FC = () => (
  <svg viewBox="0 0 96 68" className="h-16 w-24" fill="none" aria-hidden="true">
    <rect x="18" y="16" width="44" height="38" rx="4" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <path d="M16 18l4-8h40l4 8" fill="#E6F5E8" stroke="#43A047" strokeWidth="1.6" strokeLinejoin="round" />
    <rect x="25" y="27" width="14" height="10" rx="2" fill="#E6F5E8" stroke="#43A047" strokeWidth="1.2" />
    <rect x="43" y="27" width="12" height="18" rx="2" fill="#F0F2F5" stroke="#1F2937" strokeWidth="1.3" />
    <circle cx="71" cy="43" r="10.5" fill="#43A047" />
    <text x="71" y="47" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="700">%</text>
  </svg>
);

const ReturnsArt: React.FC = () => (
  <svg viewBox="0 0 96 68" className="h-16 w-24" fill="none" aria-hidden="true">
    <rect x="20" y="14" width="48" height="38" rx="4" fill="#FFFFFF" stroke="#1F2937" strokeWidth="1.6" />
    <rect x="27" y="22" width="22" height="4" rx="1.5" fill="#D1D5DB" />
    <rect x="27" y="30" width="28" height="3" rx="1.5" fill="#E5E7EB" />
    <rect x="27" y="37" width="20" height="3" rx="1.5" fill="#E5E7EB" />
    <circle cx="67" cy="42" r="11" fill="#FDECEC" stroke="#E53935" strokeWidth="1.6" />
    <path d="M71 42h-8m3.5-3.5L63 42l3.5 3.5" stroke="#E53935" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const HUB_MODULES: HubModule[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    description: 'Click here to view agency overview & 6 KPI totals',
    icon: DashboardArt,
  },
  {
    id: 'purchase',
    label: 'Purchase',
    description: 'Click here to enter daily paper purchases & tally',
    icon: PurchaseArt,
  },
  {
    id: 'supply',
    label: 'Supply Sheet',
    description: 'Click here to record employee supply, returns & sales',
    icon: SupplySheetArt,
  },
  {
    id: 'employees',
    label: 'Employees',
    description: 'Click here to manage staff, pending amounts & payroll',
    ownerOnly: true,
    icon: EmployeesArt,
  },
  {
    id: 'customers',
    label: 'Customers',
    description: 'Click here to manage customers & Excel bulk upload',
    icon: CustomersArt,
  },
  {
    id: 'parties',
    label: 'Parties',
    description: 'Click here for bulk commission parties & settlements',
    icon: PartiesArt,
  },
  {
    id: 'returns',
    label: 'Returns',
    description: 'Click here to track daily Employee & Party returns',
    icon: ReturnsArt,
  },
  {
    id: 'bills',
    label: 'Supply Bill',
    description: 'Click here to generate monthly bills & record payments',
    icon: SupplyBillArt,
  },
  {
    id: 'cashbook',
    label: 'Cash Book',
    description: 'Click here to track daily income & expenses',
    icon: CashBookArt,
  },
  {
    id: 'reports',
    label: 'Reports',
    description: 'Click here to view & export all 14 agency reports',
    ownerOnly: true,
    icon: ReportsArt,
  },
  {
    id: 'setup',
    label: 'Setup Wizard',
    description: 'Click here to configure newspapers & dated rates',
    ownerOnly: true,
    icon: SetupWizardArt,
  },
  {
    id: 'backup',
    label: 'Backup & Users',
    description: 'Click here for JSON backup, users & cloud sync',
    ownerOnly: true,
    icon: BackupUsersArt,
  },
];

export const PortalHub: React.FC<{
  isOwner: boolean;
  onSelect: (screen: ScreenId) => void;
  onSwitchAccount?: () => void;
}> = ({ isOwner, onSelect, onSwitchAccount }) => {
  const visible = HUB_MODULES.filter((m) => !m.ownerOnly || isOwner);
  // Match screenshot: 4-col rows with any remainder (e.g. 2 cards for Owner, 2 cards for Staff) centered cleanly!
  const firstRows =
    visible.length > 4 && visible.length % 4 !== 0
      ? visible.slice(0, visible.length - (visible.length % 4))
      : visible;
  const trailingRow =
    visible.length > 4 && visible.length % 4 !== 0
      ? visible.slice(visible.length - (visible.length % 4))
      : [];

  const renderCard = (mod: HubModule) => {
    const Art = mod.icon;
    return (
      <button
        key={mod.id}
        type="button"
        onClick={() => onSelect(mod.id)}
        className="group flex w-full cursor-pointer flex-col overflow-hidden rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] text-center shadow-[var(--shadow-card)] transition duration-150 hover:-translate-y-0.5 hover:border-[var(--accent-primary)] hover:shadow-[var(--shadow-elevated)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]"
      >
        <div className="flex flex-1 flex-col items-center justify-center px-5 pb-5 pt-7">
          <div className="mb-4 transition-transform duration-150 group-hover:scale-105">
            <Art />
          </div>
          <p className="max-w-[210px] text-[13px] font-medium leading-snug text-[var(--ink-secondary)]">
            {mod.description}
          </p>
        </div>
        <div className="w-full bg-[#1E6E2F] px-3 py-2.5 text-sm font-bold text-white transition group-hover:bg-[#175824]">
          {mod.label}
        </div>
      </button>
    );
  };

  return (
    <div className="mx-auto w-full max-w-[1040px] py-6 sm:py-10">
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {firstRows.map(renderCard)}
      </div>
      {trailingRow.length > 0 && (
        <div className="mt-5 flex flex-wrap justify-center gap-5">
          {trailingRow.map((mod) => (
            <div key={mod.id} className="w-full sm:w-[calc(50%-0.625rem)] lg:w-[calc(25%-0.9375rem)]">
              {renderCard(mod)}
            </div>
          ))}
        </div>
      )}
      {!isOwner && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] px-4 py-3 text-sm text-[var(--accent-amber)]">
          <div>
            <strong className="font-bold">Staff Account View:</strong>{' '}
            <strong>Employees</strong>, <strong>Reports</strong>, <strong>Setup Wizard</strong>, and{' '}
            <strong>Backup &amp; Users</strong> are only shown for <strong>Owner</strong> accounts.
          </div>
          {onSwitchAccount && (
            <button
              type="button"
              onClick={onSwitchAccount}
              className="cursor-pointer rounded-lg border border-[var(--accent-amber-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-bold text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
            >
              Switch to Owner Login
            </button>
          )}
        </div>
      )}
    </div>
  );
};
