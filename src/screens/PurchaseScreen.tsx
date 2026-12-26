import React, { useMemo, useRef } from 'react';
import { Copy, Printer, RotateCcw } from 'lucide-react';
import {
  computePurchaseRows,
  findPreviousPurchaseDate,
  formatDateIN,
} from '../domain/calculations';
import { formatINR, formatQty, paiseToRupeesInput, rupeesToPaise } from '../domain/money';
import { STRINGS, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { printWithMode } from '../utils/export';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';

export const PurchaseScreen: React.FC = () => {
  const {
    db,
    isOwner,
    selectedDate,
    setPurchaseQty,
    setPurchaseSuppliedOverride,
    setPurchaseBalanceOverride,
    resetPurchaseOverrides,
    upsertRateRule,
    copyPurchasesFromDate,
    setActiveScreen,
    notify,
  } = useApp();

  const cellRefs = useRef<Array<Array<HTMLInputElement | null>>>([]);
  const prevDate = useMemo(() => findPreviousPurchaseDate(selectedDate, db), [selectedDate, db]);
  const rows = useMemo(() => computePurchaseRows(selectedDate, db), [selectedDate, db]);

  const totalReceived = rows.reduce((s, r) => s + r.receivedQty, 0);
  const totalSupplied = rows.reduce((s, r) => s + r.suppliedQty, 0);
  const totalBalance = rows.reduce((s, r) => s + r.balanceQty, 0);
  const totalValuePaise = rows.reduce((s, r) => s + r.purchaseValuePaise, 0);

  const setRef = (rIdx: number, cIdx: number, el: HTMLInputElement | null) => {
    if (!cellRefs.current[rIdx]) cellRefs.current[rIdx] = [];
    cellRefs.current[rIdx][cIdx] = el;
  };

  const focusCell = (rIdx: number, cIdx: number) => {
    const el = cellRefs.current[rIdx]?.[cIdx];
    if (el) {
      el.focus();
      el.select();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, rIdx: number, cIdx: number) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      focusCell(rIdx + 1, cIdx);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusCell(rIdx - 1, cIdx);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      focusCell(rIdx, cIdx + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusCell(rIdx, cIdx - 1);
    } else if (e.key === 'Escape') {
      (e.target as HTMLInputElement).blur();
    }
  };

  const handleCopyPrevious = () => {
    if (!prevDate) return;
    copyPurchasesFromDate(prevDate, selectedDate);
    notify(`Copied received quantities from ${formatDateIN(prevDate)}`, 'success');
  };

  return (
    <div>
      <PageHeader
        title={`${STRINGS.purchase.title} — ${formatDateIN(selectedDate)}`}
        subtitle={STRINGS.purchase.subtitle}
        actions={
          <>
            {prevDate && (
              <Button variant="secondary" size="sm" onClick={handleCopyPrevious}>
                <Copy className="h-4 w-4" />
                {STRINGS.purchase.copyPrev}
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => printWithMode('a4')}>
              <Printer className="h-4 w-4" />
              {STRINGS.print}
            </Button>
          </>
        }
      />

      <div className="print-only mb-3">
        <h2 className="text-lg font-bold">
          {db.settings.agencyNameEn} — {STRINGS.purchase.title} ({formatDateIN(selectedDate)})
        </h2>
      </div>

      <Card className="print-surface overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState
            title="No newspapers configured yet"
            description="Add your newspapers in Masters to start recording daily purchases."
            actionLabel="Go to Masters"
            onAction={() => setActiveScreen('masters')}
          />
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full border-collapse text-base">
              <thead className="sticky top-0 z-10 border-b border-[var(--border-strong)] bg-[var(--bg-subtle)] text-sm font-bold text-[var(--ink-secondary)]">
                <tr>
                  <th className="w-10 px-3 py-3 text-center">#</th>
                  <th className="px-4 py-3 text-left">Newspaper</th>
                  <th className="w-36 px-3 py-3 text-right">{STRINGS.purchase.received}</th>
                  <th className="w-32 px-3 py-3 text-right">{STRINGS.rate} (₹)</th>
                  <th className="w-40 px-3 py-3 text-right">{STRINGS.purchase.supplied}</th>
                  <th className="w-44 px-3 py-3 text-right">{STRINGS.purchase.balance}</th>
                  <th className="w-36 px-4 py-3 text-right">{STRINGS.value}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)] bg-white">
                {rows.map((row, rIdx) => (
                  <tr key={row.publication.id} className="hover:bg-[var(--accent-soft)]/35">
                    <td className="tabular-nums px-3 py-2 text-center text-sm text-[var(--ink-muted)]">
                      {rIdx + 1}
                    </td>
                    <td className="px-4 py-2 font-semibold text-[var(--ink-primary)]">
                      {pubLabel(row.publication)}
                    </td>

                    {/* Received */}
                    <td className="px-3 py-2 text-right">
                      <input
                        ref={(el) => setRef(rIdx, 0, el)}
                        type="number"
                        min={0}
                        step={1}
                        value={row.receivedQty === 0 ? '' : row.receivedQty}
                        placeholder="0"
                        onFocus={(e) => e.target.select()}
                        onKeyDown={(e) => handleKeyDown(e, rIdx, 0)}
                        onChange={(e) =>
                          setPurchaseQty(
                            selectedDate,
                            row.publication.id,
                            e.target.value === '' ? 0 : parseInt(e.target.value, 10) || 0
                          )
                        }
                        className="tabular-nums no-print w-28 rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-right text-base font-bold text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)]"
                      />
                      <span className="print-only tabular-nums font-bold">
                        {formatQty(row.receivedQty)}
                      </span>
                    </td>

                    {/* Rate (editable by Owner only; Staff sees read-only rate) */}
                    <td className="px-3 py-2 text-right">
                      {isOwner ? (
                        <input
                          ref={(el) => setRef(rIdx, 1, el)}
                          type="number"
                          min={0}
                          step="0.01"
                          value={row.ratePaise === 0 ? '' : paiseToRupeesInput(row.ratePaise)}
                          placeholder="0"
                          onFocus={(e) => e.target.select()}
                          onKeyDown={(e) => handleKeyDown(e, rIdx, 1)}
                          onChange={(e) => {
                            const paise = rupeesToPaise(e.target.value);
                            upsertRateRule({
                              id: row.rateRule?.id ?? `rate-${row.publication.id}-${selectedDate}`,
                              publicationId: row.publication.id,
                              effectiveFrom: row.rateRule?.effectiveFrom ?? selectedDate,
                              weekday: row.rateRule?.weekday ?? null,
                              purchaseRatePaise: row.purchaseRatePaise,
                              ratePaise: paise,
                              isConfirmed: true,
                            });
                          }}
                          className="tabular-nums no-print w-24 rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-right text-base font-semibold text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)]"
                        />
                      ) : (
                        <span className="tabular-nums no-print text-base font-semibold text-[var(--ink-secondary)]">
                          {formatINR(row.ratePaise)}
                        </span>
                      )}
                      <span className="print-only tabular-nums">{formatINR(row.ratePaise)}</span>
                    </td>

                    {/* Supplied (editable override with reset) */}
                    <td className="px-3 py-2 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {row.isSuppliedEdited && (
                          <button
                            type="button"
                            onClick={() => setPurchaseSuppliedOverride(selectedDate, row.publication.id, null)}
                            title={`Reset to ${row.computedSuppliedQty}`}
                            className="no-print cursor-pointer text-[var(--accent-primary)] hover:opacity-80"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <input
                          ref={(el) => setRef(rIdx, 2, el)}
                          type="number"
                          min={0}
                          step={1}
                          value={row.suppliedQty === 0 ? '' : row.suppliedQty}
                          placeholder="0"
                          onFocus={(e) => e.target.select()}
                          onKeyDown={(e) => handleKeyDown(e, rIdx, 2)}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setPurchaseSuppliedOverride(
                              selectedDate,
                              row.publication.id,
                              raw === '' ? null : Math.max(0, parseInt(raw, 10) || 0)
                            );
                          }}
                          className={`tabular-nums no-print w-24 rounded-lg border px-2.5 py-1.5 text-right text-base font-semibold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] ${
                            row.isSuppliedEdited
                              ? 'border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] text-[var(--ink-primary)]'
                              : 'border-[var(--border-strong)] bg-white text-[var(--ink-primary)]'
                          }`}
                        />
                        <span className="print-only tabular-nums">{formatQty(row.suppliedQty)}</span>
                      </div>
                      {row.isSuppliedEdited && (
                        <div className="mt-0.5 flex justify-end">
                          <Badge tone="amber">{STRINGS.edited}</Badge>
                        </div>
                      )}
                    </td>

                    {/* Balance (defaults to Received - Supplied; editable override + edited badge + reset) */}
                    <td className="px-3 py-2 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {row.isBalanceEdited && (
                          <button
                            type="button"
                            onClick={() =>
                              setPurchaseBalanceOverride(selectedDate, row.publication.id, null)
                            }
                            title={`Reset to ${row.computedBalanceQty}`}
                            className="no-print cursor-pointer text-[var(--accent-primary)] hover:opacity-80"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <input
                          ref={(el) => setRef(rIdx, 3, el)}
                          type="number"
                          step={1}
                          value={row.balanceQty}
                          onFocus={(e) => e.target.select()}
                          onKeyDown={(e) => handleKeyDown(e, rIdx, 3)}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw === '') {
                              setPurchaseBalanceOverride(selectedDate, row.publication.id, null);
                            } else {
                              setPurchaseBalanceOverride(
                                selectedDate,
                                row.publication.id,
                                parseInt(raw, 10) || 0
                              );
                            }
                          }}
                          className={`tabular-nums no-print w-24 rounded-lg border px-2.5 py-1.5 text-right text-base font-bold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] ${
                            row.isBalanceEdited
                              ? 'border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
                              : row.balanceQty < 0
                              ? 'border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                              : 'border-[var(--border-strong)] bg-white text-[var(--accent-primary)]'
                          }`}
                        />
                        <span className="print-only tabular-nums font-bold">
                          {formatQty(row.balanceQty)}
                        </span>
                      </div>
                      {row.isBalanceEdited && (
                        <div className="no-print mt-1 flex items-center justify-end gap-1.5">
                          <Badge tone="amber">{STRINGS.edited}</Badge>
                          <button
                            type="button"
                            onClick={() => resetPurchaseOverrides(selectedDate, row.publication.id)}
                            className="cursor-pointer text-xs font-semibold text-[var(--accent-primary)] underline"
                          >
                            {STRINGS.reset}
                          </button>
                        </div>
                      )}
                    </td>

                    <td className="tabular-nums px-4 py-2 text-right font-semibold text-[var(--accent-in)]">
                      {formatINR(row.purchaseValuePaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0 z-10 border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] text-base font-bold">
                <tr>
                  <td className="px-4 py-3" colSpan={2}>
                    {STRINGS.total}
                  </td>
                  <td className="tabular-nums px-3 py-3 text-right text-[var(--accent-primary)]">
                    {formatQty(totalReceived)}
                  </td>
                  <td className="px-3 py-3 text-right text-[var(--ink-muted)]">—</td>
                  <td className="tabular-nums px-3 py-3 text-right">{formatQty(totalSupplied)}</td>
                  <td
                    className={`tabular-nums px-3 py-3 text-right ${
                      totalBalance < 0 ? 'text-[var(--accent-due)]' : 'text-[var(--accent-primary)]'
                    }`}
                  >
                    {formatQty(totalBalance)}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right text-[var(--accent-in)]">
                    {formatINR(totalValuePaise)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
