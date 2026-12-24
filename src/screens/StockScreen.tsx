import React, { useMemo } from 'react';
import { AlertTriangle, FileSpreadsheet, Printer } from 'lucide-react';
import { computeStockSummary, formatDateIN } from '../domain/calculations';
import { formatINR, formatQty } from '../domain/money';
import { STRINGS, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { exportToExcel, printWithMode } from '../utils/export';
import { Badge, Button, Card, PageHeader } from '../components/ui';

export const StockScreen: React.FC = () => {
  const { db, selectedDate } = useApp();

  const stock = useMemo(
    () =>
      computeStockSummary(
        selectedDate,
        db.publications,
        db.purchases,
        db.supplies,
        db.returns,
        db.parties,
        db.rateRules,
        db.settings
      ),
    [selectedDate, db]
  );

  const hasMismatch = stock.rows.some((r) => r.hasDiscrepancy);

  const handleExport = () => {
    const header = [
      'Newspaper',
      'Rate (Rs)',
      'Received',
      'Supplied',
      'Returns',
      'Balance',
      'Balance Value (Rs)',
      'Sales Value (Rs)',
    ];
    const dataRows = stock.rows.map((r) => [
      pubLabel(r.publication),
      r.ratePaise / 100,
      r.receivedQty,
      r.suppliedQty,
      r.returnsQty,
      r.balanceQty,
      r.balanceValuePaise / 100,
      r.salesValuePaise / 100,
    ]);
    dataRows.push([
      'Total',
      '',
      stock.totalReceivedQty,
      stock.totalSuppliedQty,
      stock.totalReturnsQty,
      stock.totalBalanceQty,
      stock.totalBalanceValuePaise / 100,
      stock.totalSalesValuePaise / 100,
    ]);
    exportToExcel(`stock-${selectedDate}.xlsx`, [{ name: `Stock ${selectedDate}`, rows: [header, ...dataRows] }]);
  };

  return (
    <div>
      <PageHeader
        title={`${STRINGS.stock.title} — ${formatDateIN(selectedDate)}`}
        subtitle={STRINGS.stock.subtitle}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleExport}>
              <FileSpreadsheet className="h-4 w-4" />
              {STRINGS.exportExcel}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => printWithMode('a4')}>
              <Printer className="h-4 w-4" />
              {STRINGS.printA4}
            </Button>
          </>
        }
      />

      {hasMismatch && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-4 py-3 text-sm font-semibold text-[var(--accent-due)]">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>{STRINGS.stock.mismatchAlert}</span>
        </div>
      )}

      <div className="print-only mb-3">
        <h2 className="text-lg font-bold">
          {db.settings.agencyNameEn} — {STRINGS.stock.title} ({formatDateIN(selectedDate)})
        </h2>
      </div>

      <Card className="print-surface overflow-hidden">
        <div className="max-h-[72vh] overflow-auto">
          <table className="w-full border-collapse text-base">
            <thead className="sticky top-0 z-10 border-b border-[var(--border-strong)] bg-[var(--bg-subtle)] text-sm font-bold text-[var(--ink-secondary)]">
              <tr>
                <th className="px-4 py-3 text-left">Newspaper</th>
                <th className="px-3 py-3 text-right">{STRINGS.rate}</th>
                <th className="px-3 py-3 text-right">{STRINGS.stock.received}</th>
                <th className="px-3 py-3 text-right">{STRINGS.stock.supplied}</th>
                <th className="px-3 py-3 text-right">{STRINGS.stock.returns}</th>
                <th className="px-3 py-3 text-right">{STRINGS.stock.balance}</th>
                <th className="px-4 py-3 text-right">{STRINGS.value}</th>
                <th className="px-4 py-3 text-right">{STRINGS.stock.salesVal}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-ledger)] bg-white">
              {stock.rows.map((r) => (
                <tr
                  key={r.publication.id}
                  className={r.hasDiscrepancy ? 'bg-[var(--accent-due-soft)]/60' : 'hover:bg-[var(--bg-app)]'}
                >
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--ink-primary)]">
                        {pubLabel(r.publication)}
                      </span>
                      {r.isWeekdayOverride && <Badge tone="primary">Day Rate</Badge>}
                    </div>
                  </td>
                  <td className="tabular-nums px-3 py-2.5 text-right text-[var(--ink-secondary)]">
                    {formatINR(r.ratePaise)}
                  </td>
                  <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(r.receivedQty)}</td>
                  <td className="tabular-nums px-3 py-2.5 text-right">
                    {formatQty(r.suppliedQty)}
                    {r.homeQty > 0 && (
                      <div className="text-xs text-[var(--ink-muted)]">(Home: {r.homeQty})</div>
                    )}
                  </td>
                  <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(r.returnsQty)}</td>
                  <td
                    className={`tabular-nums px-3 py-2.5 text-right font-bold ${
                      r.hasDiscrepancy ? 'text-[var(--accent-due)]' : 'text-[var(--ink-primary)]'
                    }`}
                  >
                    {formatQty(r.balanceQty)}
                  </td>
                  <td className="tabular-nums px-4 py-2.5 text-right font-bold text-[var(--accent-primary)]">
                    {formatINR(r.balanceValuePaise)}
                  </td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-[var(--accent-in)]">
                    {formatINR(r.salesValuePaise)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="sticky bottom-0 z-10 border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] text-base font-bold">
              <tr>
                <td className="px-4 py-3" colSpan={2}>
                  {STRINGS.total}
                </td>
                <td className="tabular-nums px-3 py-3 text-right">{formatQty(stock.totalReceivedQty)}</td>
                <td className="tabular-nums px-3 py-3 text-right">{formatQty(stock.totalSuppliedQty)}</td>
                <td className="tabular-nums px-3 py-3 text-right">{formatQty(stock.totalReturnsQty)}</td>
                <td className="tabular-nums px-3 py-3 text-right">{formatQty(stock.totalBalanceQty)}</td>
                <td className="tabular-nums px-4 py-3 text-right text-[var(--accent-primary)]">
                  {formatINR(stock.totalBalanceValuePaise)}
                </td>
                <td className="tabular-nums px-4 py-3 text-right text-[var(--accent-in)]">
                  {formatINR(stock.totalSalesValuePaise)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
};
