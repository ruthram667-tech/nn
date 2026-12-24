import React, { useMemo } from 'react';
import { AlertTriangle, FileSpreadsheet, Printer } from 'lucide-react';
import { computeStockSummary, formatDateIN } from '../domain/calculations';
import { formatINR, formatQty, paiseToRupeesInput, rupeesToPaise } from '../domain/money';
import { STRINGS, pickText, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { exportToExcel, printWithMode } from '../utils/export';
import { Badge, Button, Card, PageHeader } from '../components/ui';

export const StockScreen: React.FC = () => {
  const { db, language, selectedDate, isDateLocked, setPurchaseQty, upsertRateRule } = useApp();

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
      'Publication (TA)',
      'Publication (EN)',
      'Rate (Rs)',
      'Received',
      'Supplied',
      'Returns',
      'Balance',
      'Balance Value (Rs)',
      'Sales Value (Rs)',
    ];
    const dataRows = stock.rows.map((r) => [
      r.publication.nameTa,
      r.publication.nameEn,
      r.ratePaise / 100,
      r.receivedQty,
      r.suppliedQty,
      r.returnsQty,
      r.balanceQty,
      r.balanceValuePaise / 100,
      r.salesValuePaise / 100,
    ]);
    dataRows.push([
      'மொத்தம்',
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
        title={`${STRINGS.stock.title[language]} — ${formatDateIN(selectedDate)}`}
        subtitle={STRINGS.stock.formula[language]}
        actions={
          <>
            <Button variant="secondary" onClick={handleExport}>
              <FileSpreadsheet className="h-4 w-4" />
              {STRINGS.exportExcel[language]}
            </Button>
            <Button variant="secondary" onClick={() => printWithMode('a4')}>
              <Printer className="h-4 w-4" />
              {STRINGS.printA4[language]}
            </Button>
          </>
        }
      />

      {hasMismatch && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#f3c4c0] bg-[var(--accent-danger-soft)] px-4 py-3 text-sm font-semibold text-[var(--accent-danger)]">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>{STRINGS.stock.mismatchAlert[language]}</span>
        </div>
      )}

      <div className="print-only mb-3">
        <h2 className="text-lg font-bold">
          {pickText(language, db.settings.agencyNameTa, db.settings.agencyNameEn)} —{' '}
          {STRINGS.stock.title[language]} ({formatDateIN(selectedDate)})
        </h2>
      </div>

      <Card className="print-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-subtle)] text-xs font-bold text-[var(--ink-secondary)]">
              <tr>
                <th className="px-4 py-3 text-left">{pickText(language, 'நாளிதழ்', 'Publication')}</th>
                <th className="px-3 py-3 text-right">{STRINGS.rate[language]}</th>
                <th className="px-3 py-3 text-right">{STRINGS.stock.received[language]}</th>
                <th className="px-3 py-3 text-right">{STRINGS.stock.supplied[language]}</th>
                <th className="px-3 py-3 text-right">{STRINGS.stock.returns[language]}</th>
                <th className="px-3 py-3 text-right">{STRINGS.stock.balance[language]}</th>
                <th className="px-4 py-3 text-right">{STRINGS.value[language]}</th>
                <th className="px-4 py-3 text-right">{STRINGS.stock.salesVal[language]}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-ledger)]">
              {stock.rows.map((r) => (
                <tr key={r.publication.id} className={r.hasDiscrepancy ? 'bg-[var(--accent-danger-soft)]' : 'hover:bg-[var(--bg-paper)]'}>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--ink-primary)]">
                        {pubLabel(r.publication, language)}
                      </span>
                      {!r.isRateConfirmed && (
                        <Badge tone="ochre">{STRINGS.confirmBadge[language]}</Badge>
                      )}
                      {r.isWeekdayOverride && (
                        <Badge tone="primary">{pickText(language, 'கிழமை விலை', 'Weekday Rate')}</Badge>
                      )}
                    </div>
                  </td>
                  <td className="tabular-nums px-3 py-2 text-right">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      disabled={isDateLocked}
                      value={r.ratePaise === 0 ? '' : paiseToRupeesInput(r.ratePaise)}
                      placeholder="0"
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const paise = rupeesToPaise(e.target.value);
                        upsertRateRule({
                          id: r.rateRule?.id ?? `rate-${r.publication.id}-${selectedDate}`,
                          publicationId: r.publication.id,
                          effectiveFrom: r.rateRule?.effectiveFrom ?? selectedDate,
                          weekday: r.rateRule?.weekday ?? null,
                          ratePaise: paise,
                          isConfirmed: paise > 0,
                        });
                      }}
                      className="tabular-nums no-print w-20 rounded-md border border-[var(--border-ledger)] bg-white px-2 py-1 text-right text-sm font-semibold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] disabled:bg-[var(--bg-subtle)]"
                    />
                    <span className="print-only tabular-nums">
                      {r.isRateConfirmed ? formatINR(r.ratePaise) : '—'}
                    </span>
                  </td>
                  <td className="tabular-nums px-3 py-2 text-right">
                    <input
                      type="number"
                      min={0}
                      step={1}
                      disabled={isDateLocked}
                      value={r.receivedQty === 0 ? '' : r.receivedQty}
                      placeholder="0"
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setPurchaseQty(
                          selectedDate,
                          r.publication.id,
                          raw === '' ? 0 : parseInt(raw, 10) || 0
                        );
                      }}
                      className="tabular-nums no-print w-20 rounded-md border border-[var(--border-ledger)] bg-white px-2 py-1 text-right text-sm font-semibold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] disabled:bg-[var(--bg-subtle)]"
                    />
                    <span className="print-only tabular-nums">{formatQty(r.receivedQty)}</span>
                  </td>
                  <td className="tabular-nums px-3 py-2.5 text-right">
                    {formatQty(r.suppliedQty)}
                    {r.homeQty > 0 && (
                      <div className="text-[10.5px] text-[var(--ink-muted)]">
                        ({pickText(language, 'வீட்டில்', 'Home')}: {r.homeQty})
                      </div>
                    )}
                  </td>
                  <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(r.returnsQty)}</td>
                  <td
                    className={`tabular-nums px-3 py-2.5 text-right text-base font-bold ${
                      r.hasDiscrepancy ? 'text-[var(--accent-danger)]' : 'text-[var(--ink-primary)]'
                    }`}
                  >
                    {formatQty(r.balanceQty)}
                  </td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-base font-bold text-[var(--accent-primary)]">
                    {formatINR(r.balanceValuePaise)}
                  </td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-[var(--ink-secondary)]">
                    {formatINR(r.salesValuePaise)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] text-sm font-bold">
              <tr>
                <td className="px-4 py-3" colSpan={2}>
                  {STRINGS.total[language]}
                </td>
                <td className="tabular-nums px-3 py-3 text-right">{formatQty(stock.totalReceivedQty)}</td>
                <td className="tabular-nums px-3 py-3 text-right">{formatQty(stock.totalSuppliedQty)}</td>
                <td className="tabular-nums px-3 py-3 text-right">{formatQty(stock.totalReturnsQty)}</td>
                <td className="tabular-nums px-3 py-3 text-right text-base">{formatQty(stock.totalBalanceQty)}</td>
                <td className="tabular-nums px-4 py-3 text-right text-lg text-[var(--accent-primary)]">
                  {formatINR(stock.totalBalanceValuePaise)}
                </td>
                <td className="tabular-nums px-4 py-3 text-right text-[var(--ink-secondary)]">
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
