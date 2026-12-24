import React, { useMemo, useRef } from 'react';
import { Copy, Printer } from 'lucide-react';
import {
  computeStockSummary,
  findPreviousPurchaseDate,
  formatDateIN,
} from '../domain/calculations';
import { formatINR, formatQty, lineTotalPaise, paiseToRupeesInput, rupeesToPaise } from '../domain/money';
import { STRINGS, pickText, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { printWithMode } from '../utils/export';
import { Badge, Button, Card, DayLockBanner, PageHeader } from '../components/ui';

export const PurchaseScreen: React.FC = () => {
  const {
    db,
    language,
    selectedDate,
    isDateLocked,
    setPurchaseQty,
    upsertRateRule,
    copyPurchasesFromDate,
    notify,
  } = useApp();

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const prevDate = useMemo(() => findPreviousPurchaseDate(selectedDate, db), [selectedDate, db]);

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

  const activeRows = stock.rows.filter((r) => r.publication.active);

  const prevQtyByPub = useMemo(() => {
    const map = new Map<string, number>();
    if (!prevDate) return map;
    for (const p of db.purchases) {
      if (p.date === prevDate) map.set(p.publicationId, p.quantity);
    }
    return map;
  }, [prevDate, db.purchases]);

  const totalPurchaseValuePaise = activeRows.reduce(
    (sum, r) => sum + lineTotalPaise(r.receivedQty, r.ratePaise),
    0
  );

  const handleCopyPrevious = () => {
    if (!prevDate) {
      notify(
        pickText(language, 'முந்தைய வரவு பதிவு இல்லை', 'No previous purchase date found'),
        'info'
      );
      return;
    }
    if (copyPurchasesFromDate(prevDate, selectedDate)) {
      notify(
        pickText(
          language,
          `${formatDateIN(prevDate)} வரவு நகலெடுக்கப்பட்டது`,
          `Copied purchase quantities from ${formatDateIN(prevDate)}`
        ),
        'success'
      );
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, idx: number) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      inputRefs.current[idx + 1]?.focus();
      inputRefs.current[idx + 1]?.select();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      inputRefs.current[idx - 1]?.focus();
      inputRefs.current[idx - 1]?.select();
    }
  };

  return (
    <div>
      <PageHeader
        title={`${STRINGS.purchase.title[language]} — ${formatDateIN(selectedDate)}`}
        subtitle={STRINGS.purchase.subtitle[language]}
        actions={
          <>
            <Button
              variant="secondary"
              onClick={handleCopyPrevious}
              disabled={!prevDate || isDateLocked}
            >
              <Copy className="h-4 w-4" />
              {STRINGS.purchase.copyPrev[language]}
              {prevDate && <span className="text-xs opacity-75">({formatDateIN(prevDate)})</span>}
            </Button>
            <Button variant="secondary" onClick={() => printWithMode('a4')}>
              <Printer className="h-4 w-4" />
              {STRINGS.print[language]}
            </Button>
          </>
        }
      />

      <DayLockBanner />

      <div className="print-only mb-3">
        <h2 className="text-lg font-bold">
          {pickText(language, db.settings.agencyNameTa, db.settings.agencyNameEn)} —{' '}
          {STRINGS.purchase.title[language]} ({formatDateIN(selectedDate)})
        </h2>
      </div>

      <Card className="print-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-subtle)] text-xs font-bold text-[var(--ink-secondary)]">
              <tr>
                <th className="w-10 px-3 py-3 text-center">#</th>
                <th className="px-4 py-3 text-left">{pickText(language, 'நாளிதழ்', 'Publication')}</th>
                <th className="px-3 py-3 text-right">{STRINGS.rate[language]}</th>
                <th className="px-3 py-3 text-right">
                  {STRINGS.purchase.yesterday[language]}
                  {prevDate && (
                    <span className="ml-1 font-normal text-[var(--ink-muted)]">
                      ({formatDateIN(prevDate).slice(0, 5)})
                    </span>
                  )}
                </th>
                <th className="w-40 px-4 py-3 text-right">
                  {pickText(language, 'வந்த பிரதிகள் (வரவு)', 'Received Qty')}
                </th>
                <th className="px-3 py-3 text-right">{STRINGS.purchase.suppliedNow[language]}</th>
                <th className="px-3 py-3 text-right">{STRINGS.purchase.balanceNow[language]}</th>
                <th className="px-4 py-3 text-right">{STRINGS.value[language]}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-ledger)]">
              {activeRows.map((row, idx) => {
                const prevQty = prevQtyByPub.get(row.publication.id) ?? 0;
                const purchaseValue = lineTotalPaise(row.receivedQty, row.ratePaise);
                return (
                  <tr key={row.publication.id} className="hover:bg-[var(--bg-paper)]">
                    <td className="tabular-nums px-3 py-2.5 text-center text-xs text-[var(--ink-muted)]">
                      {idx + 1}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-[var(--ink-primary)]">
                          {pubLabel(row.publication, language)}
                        </span>
                        <span className="text-xs text-[var(--ink-muted)]">
                          ({language === 'ta' ? row.publication.nameEn : row.publication.nameTa})
                        </span>
                        {!row.isRateConfirmed && (
                          <Badge tone="ochre">{STRINGS.confirmBadge[language]}</Badge>
                        )}
                        {row.isWeekdayOverride && (
                          <Badge tone="primary">{pickText(language, 'சிறப்பு விலை', 'Day Rate')}</Badge>
                        )}
                      </div>
                    </td>
                    <td className="tabular-nums px-3 py-2 text-right font-medium text-[var(--ink-secondary)]">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        disabled={isDateLocked}
                        value={row.ratePaise === 0 ? '' : paiseToRupeesInput(row.ratePaise)}
                        placeholder="0"
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => {
                          const paise = rupeesToPaise(e.target.value);
                          upsertRateRule({
                            id: row.rateRule?.id ?? `rate-${row.publication.id}-${selectedDate}`,
                            publicationId: row.publication.id,
                            effectiveFrom: row.rateRule?.effectiveFrom ?? selectedDate,
                            weekday: row.rateRule?.weekday ?? null,
                            ratePaise: paise,
                            isConfirmed: paise > 0,
                          });
                        }}
                        className="tabular-nums no-print w-20 rounded-md border border-[var(--border-ledger)] bg-white px-2 py-1 text-right text-sm font-semibold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] disabled:bg-[var(--bg-subtle)]"
                      />
                      <span className="print-only tabular-nums">
                        {row.isRateConfirmed ? formatINR(row.ratePaise) : '—'}
                      </span>
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-[var(--ink-muted)]">
                      {prevDate ? formatQty(prevQty) : '—'}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <input
                        ref={(el) => {
                          inputRefs.current[idx] = el;
                        }}
                        type="number"
                        min={0}
                        step={1}
                        disabled={isDateLocked}
                        value={row.receivedQty === 0 ? '' : row.receivedQty}
                        placeholder="0"
                        onFocus={(e) => e.target.select()}
                        onKeyDown={(e) => handleKeyDown(e, idx)}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setPurchaseQty(
                            selectedDate,
                            row.publication.id,
                            raw === '' ? 0 : parseInt(raw, 10) || 0
                          );
                        }}
                        className="tabular-nums no-print w-28 rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-right text-base font-bold text-[var(--ink-primary)] transition focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] disabled:bg-[var(--bg-subtle)]"
                      />
                      <span className="print-only tabular-nums font-bold">
                        {formatQty(row.receivedQty)}
                      </span>
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-[var(--ink-secondary)]">
                      {formatQty(row.suppliedQty)}
                    </td>
                    <td
                      className={`tabular-nums px-3 py-2.5 text-right font-bold ${
                        row.hasDiscrepancy
                          ? 'text-[var(--accent-danger)]'
                          : 'text-[var(--accent-primary)]'
                      }`}
                    >
                      {formatQty(row.balanceQty)}
                    </td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-semibold">
                      {formatINR(purchaseValue)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] text-sm font-bold">
              <tr>
                <td className="px-4 py-3" colSpan={4}>
                  {STRINGS.total[language]}
                </td>
                <td className="tabular-nums px-4 py-3 text-right text-base text-[var(--accent-primary)]">
                  {formatQty(stock.totalReceivedQty)}
                </td>
                <td className="tabular-nums px-3 py-3 text-right">{formatQty(stock.totalSuppliedQty)}</td>
                <td className="tabular-nums px-3 py-3 text-right">{formatQty(stock.totalBalanceQty)}</td>
                <td className="tabular-nums px-4 py-3 text-right text-base text-[var(--accent-primary)]">
                  {formatINR(totalPurchaseValuePaise)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
};
