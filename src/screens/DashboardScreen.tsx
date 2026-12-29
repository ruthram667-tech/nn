import React, { useMemo } from 'react';
import {
  ArrowDownLeft,
  Calculator,
  IndianRupee,
  Layers,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { computeDashboardOverview, formatDateIN } from '../domain/calculations';
import { formatINR, formatQty } from '../domain/money';
import { STRINGS } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { PageHeader, StatCard } from '../components/ui';

function formatMonthLabel(monthISO: string): string {
  const [y, m] = monthISO.split('-').map((n) => parseInt(n, 10));
  if (!y || !m) return monthISO;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export const DashboardScreen: React.FC = () => {
  const { db, selectedDate } = useApp();

  const overview = useMemo(
    () => computeDashboardOverview(selectedDate, db),
    [selectedDate, db]
  );

  const monthLabel = formatMonthLabel(overview.monthISO);

  return (
    <div>
      <PageHeader
        title={`${STRINGS.dashboard.title} — ${formatDateIN(selectedDate)}`}
        subtitle={`Monthly billing & Purchase overview for ${monthLabel} (${overview.billableCustomerCount} customer(s))`}
      />

      {/* Exact 6 read-only cards (zero double-counting of Employee Supply Sheet) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label={STRINGS.dashboard.totalRevenue}
          value={formatINR(overview.totalRevenuePaise)}
          hint={`Purchase Sales ${formatINR(overview.purchaseDirectSalesPaise)} + Customer Bills ${formatINR(overview.customerMonthlyBilledPaise)}`}
          tone="in"
          icon={<TrendingUp className="h-5 w-5" />}
        />
        <StatCard
          label={STRINGS.dashboard.totalResources}
          value={formatQty(overview.purchaseReceivedMonthQty)}
          hint={`Copies received in ${monthLabel} • Selected day: ${formatQty(overview.purchaseReceivedDayQty)}`}
          tone="primary"
          icon={<Layers className="h-5 w-5" />}
        />
        <StatCard
          label={STRINGS.dashboard.openingBalance}
          value={formatINR(overview.openingBalancePaise)}
          hint={`Customer balance entering ${monthLabel}`}
          tone={overview.openingBalancePaise > 0 ? 'due' : 'default'}
          icon={<Wallet className="h-5 w-5" />}
        />
        <StatCard
          label={STRINGS.dashboard.currentCollection}
          value={formatINR(overview.currentCollectionPaise)}
          hint={`Customer payments received in ${monthLabel}`}
          tone="in"
          icon={<ArrowDownLeft className="h-5 w-5" />}
        />
        <StatCard
          label={STRINGS.dashboard.closingBalance}
          value={formatINR(overview.closingBalancePaise)}
          hint="Opening + Revenue − Collection"
          tone={overview.closingBalancePaise > 0 ? 'due' : 'in'}
          icon={<IndianRupee className="h-5 w-5" />}
        />
        <StatCard
          label={STRINGS.dashboard.total}
          value={formatINR(overview.totalPaise)}
          hint="Opening + Revenue"
          tone="primary"
          icon={<Calculator className="h-5 w-5" />}
        />
      </div>
    </div>
  );
};
