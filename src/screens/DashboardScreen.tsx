import React, { useMemo } from 'react';
import {
  ArrowDownLeft,
  Calculator,
  IndianRupee,
  Layers,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { computeDashboardSummary, formatDateIN } from '../domain/calculations';
import { formatINR, formatQty } from '../domain/money';
import { STRINGS } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { PageHeader, StatCard } from '../components/ui';

export const DashboardScreen: React.FC = () => {
  const { db, selectedDate } = useApp();

  const summary = useMemo(
    () => computeDashboardSummary(selectedDate, db),
    [selectedDate, db]
  );

  return (
    <div>
      <PageHeader
        title={`${STRINGS.dashboard.title} — ${formatDateIN(selectedDate)}`}
      />

      {/* Strictly six read-only cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label={STRINGS.dashboard.totalRevenue}
          value={formatINR(summary.totalRevenuePaise)}
          hint="Net copies × rate, after commission"
          tone="in"
          icon={<TrendingUp className="h-5 w-5" />}
        />
        <StatCard
          label={STRINGS.dashboard.totalResources}
          value={formatQty(summary.totalResourcesQty)}
          hint="Total copies received"
          tone="primary"
          icon={<Layers className="h-5 w-5" />}
        />
        <StatCard
          label={STRINGS.dashboard.openingBalance}
          value={formatINR(summary.openingBalancePaise)}
          hint="Carried from previous date"
          tone={summary.openingBalancePaise > 0 ? 'due' : 'default'}
          icon={<Wallet className="h-5 w-5" />}
        />
        <StatCard
          label={STRINGS.dashboard.currentCollection}
          value={formatINR(summary.currentCollectionPaise)}
          hint="Payments received on this date"
          tone="in"
          icon={<ArrowDownLeft className="h-5 w-5" />}
        />
        <StatCard
          label={STRINGS.dashboard.closingBalance}
          value={formatINR(summary.closingBalancePaise)}
          hint="Opening + Revenue − Collection"
          tone={summary.closingBalancePaise > 0 ? 'due' : 'in'}
          icon={<IndianRupee className="h-5 w-5" />}
        />
        <StatCard
          label={STRINGS.dashboard.total}
          value={formatINR(summary.totalPaise)}
          hint="Opening + Revenue"
          tone="primary"
          icon={<Calculator className="h-5 w-5" />}
        />
      </div>
    </div>
  );
};
