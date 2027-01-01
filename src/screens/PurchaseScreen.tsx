import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Copy, Plus, Printer, RotateCcw, X } from 'lucide-react';
import {
  computePurchaseRows,
  findPreviousPurchaseDate,
  formatDateIN,
  parseWholeNumberInput,
} from '../domain/calculations';
import { formatINR, formatQty, paiseToRupeesInput, rupeesToPaise } from '../domain/money';
import type { PurchaseRow } from '../domain/types';
import { STRINGS, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { printWithMode } from '../utils/export';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';

type EditableField = 'received' | 'supplied' | 'balance';

function draftKey(pubId: string, field: EditableField): string {
  return `${pubId}:${field}`;
}

export const PurchaseScreen: React.FC = () => {
  const {
    db,
    isOwner,
    selectedDate,
    setPurchaseQty,
    setPurchaseSuppliedOverride,
    setPurchaseBalanceOverride,
    upsertPublication,
    upsertRateRule,
    copyPurchasesFromDate,
    notify,
  } = useApp();

  const cellRefs = useRef<Array<Array<HTMLInputElement | null>>>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  // Add New Newspaper inline panel (Owner/Admin only)
  const [showAddPaper, setShowAddPaper] = useState(false);
  const [newPaperName, setNewPaperName] = useState('');
  const [newPaperRate, setNewPaperRate] = useState('');
  const [newPaperBuyRate, setNewPaperBuyRate] = useState('');
  const [addPaperError, setAddPaperError] = useState<string | null>(null);

  // Clear local drafts & validation errors whenever the user switches dates
  useEffect(() => {
    setDrafts({});
    setRowErrors({});
  }, [selectedDate]);

  const prevDate = useMemo(() => findPreviousPurchaseDate(selectedDate, db), [selectedDate, db]);
  const rows = useMemo(() => computePurchaseRows(selectedDate, db), [selectedDate, db]);

  const totalReceived = rows.reduce((s, r) => s + r.receivedQty, 0);
  const totalSupplied = rows.reduce((s, r) => s + r.suppliedQty, 0);
  const totalSales = rows.reduce((s, r) => s + r.salesQty, 0);
  const totalBalance = rows.reduce((s, r) => s + r.balanceQty, 0);
  const totalSalesAmountPaise = rows.reduce((s, r) => s + r.salesAmountPaise, 0);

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

  const clearDraft = (pubId: string, field: EditableField) => {
    const key = draftKey(pubId, field);
    setDrafts((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const clearRowError = (pubId: string) => {
    setRowErrors((prev) => {
      if (!(pubId in prev)) return prev;
      const next = { ...prev };
      delete next[pubId];
      return next;
    });
  };

  const handleFieldChange = (row: PurchaseRow, field: EditableField, raw: string) => {
    const pubId = row.publication.id;
    const key = draftKey(pubId, field);
    setDrafts((prev) => ({ ...prev, [key]: raw }));

    // Clearing Supplied or Balance resets to auto-sum (Supplied <- Supply Sheet, Balance <- Returns)
    if ((field === 'supplied' || field === 'balance') && raw.trim() === '') {
      const res =
        field === 'supplied'
          ? setPurchaseSuppliedOverride(selectedDate, pubId, null)
          : setPurchaseBalanceOverride(selectedDate, pubId, null);
      if (!res.ok) {
        setRowErrors((prev) => ({ ...prev, [pubId]: res.error ?? `Invalid ${field} value.` }));
        return;
      }
      clearDraft(pubId, field);
      clearRowError(pubId);
      return;
    }

    const parsed = parseWholeNumberInput(raw);
    if (!parsed.ok) {
      setRowErrors((prev) => ({ ...prev, [pubId]: parsed.error }));
      return;
    }

    const res =
      field === 'received'
        ? setPurchaseQty(selectedDate, pubId, parsed.value)
        : field === 'supplied'
        ? setPurchaseSuppliedOverride(selectedDate, pubId, parsed.value)
        : setPurchaseBalanceOverride(selectedDate, pubId, parsed.value);

    if (!res.ok) {
      setRowErrors((prev) => ({ ...prev, [pubId]: res.error ?? 'Invalid tally.' }));
      return;
    }

    clearDraft(pubId, field);
    clearRowError(pubId);
  };

  const handleFieldBlur = (pubId: string, field: EditableField) => {
    // Only clear drafts that are empty/valid; keep invalid drafts visible so the user sees why it was blocked.
    const key = draftKey(pubId, field);
    if (key in drafts && !rowErrors[pubId]) {
      clearDraft(pubId, field);
    }
  };

  const handleRevertRow = (pubId: string) => {
    clearDraft(pubId, 'received');
    clearDraft(pubId, 'supplied');
    clearDraft(pubId, 'balance');
    clearRowError(pubId);
  };

  const handleResetSuppliedToAuto = (row: PurchaseRow) => {
    const pubId = row.publication.id;
    const res = setPurchaseSuppliedOverride(selectedDate, pubId, null);
    if (!res.ok) {
      setRowErrors((prev) => ({
        ...prev,
        [pubId]: res.error ?? 'Cannot reset Supplied while it exceeds Received.',
      }));
      return;
    }
    clearDraft(pubId, 'supplied');
    clearRowError(pubId);
  };

  const handleResetBalanceToAuto = (row: PurchaseRow) => {
    const pubId = row.publication.id;
    const res = setPurchaseBalanceOverride(selectedDate, pubId, null);
    if (!res.ok) {
      setRowErrors((prev) => ({
        ...prev,
        [pubId]: res.error ?? 'Cannot reset Balance while Supplied + Balance exceeds Received.',
      }));
      return;
    }
    clearDraft(pubId, 'balance');
    clearRowError(pubId);
  };

  const handleCopyPrevious = () => {
    if (!prevDate) return;
    copyPurchasesFromDate(prevDate, selectedDate);
    notify(`Copied received quantities from ${formatDateIN(prevDate)}`, 'success');
  };

  const handleAddNewspaper = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setAddPaperError(null);

    const name = newPaperName.trim();
    if (!name) {
      setAddPaperError('Enter a newspaper name.');
      return;
    }
    const lower = name.toLowerCase();
    const duplicate = db.publications.some(
      (p) => p.nameEn.trim().toLowerCase() === lower || p.nameTa.trim().toLowerCase() === lower
    );
    if (duplicate) {
      setAddPaperError(`"${name}" already exists.`);
      return;
    }

    const rateTrimmed = newPaperRate.trim();
    if (rateTrimmed === '' || Number.isNaN(Number(rateTrimmed)) || Number(rateTrimmed) < 0) {
      setAddPaperError('Enter a valid selling rate (0 or more).');
      return;
    }
    const sellPaise = rupeesToPaise(rateTrimmed);

    const buyTrimmed = newPaperBuyRate.trim();
    if (buyTrimmed !== '' && (Number.isNaN(Number(buyTrimmed)) || Number(buyTrimmed) < 0)) {
      setAddPaperError('Purchase rate cannot be negative.');
      return;
    }
    const buyPaise = buyTrimmed === '' ? sellPaise : rupeesToPaise(buyTrimmed);

    const pubId = `pub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const maxSort = db.publications.reduce((m, p) => Math.max(m, p.sortOrder), 0);
    upsertPublication({
      id: pubId,
      nameTa: name,
      nameEn: name,
      shortName: name.slice(0, 6),
      sortOrder: maxSort + 1,
      active: true,
      rateConfirmed: true,
    });
    upsertRateRule({
      id: `rate-${pubId}-${selectedDate}`,
      publicationId: pubId,
      effectiveFrom: selectedDate,
      weekday: null,
      purchaseRatePaise: buyPaise,
      ratePaise: sellPaise,
      isConfirmed: true,
    });

    setNewPaperName('');
    setNewPaperRate('');
    setNewPaperBuyRate('');
    setShowAddPaper(false);
    notify(`Added newspaper "${name}" (${formatINR(sellPaise)})`, 'success');
  };

  const displayValue = (pubId: string, field: EditableField, current: number): string => {
    const key = draftKey(pubId, field);
    if (key in drafts) return drafts[key];
    return current === 0 ? '' : String(current);
  };

  return (
    <div>
      <PageHeader
        title={`${STRINGS.purchase.title} — ${formatDateIN(selectedDate)}`}
        subtitle={STRINGS.purchase.subtitle}
        actions={
          <>
            {isOwner && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setAddPaperError(null);
                  setShowAddPaper((v) => !v);
                }}
              >
                <Plus className="h-4 w-4" />
                {STRINGS.purchase.addNewspaper}
              </Button>
            )}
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

      {isOwner && showAddPaper && (
        <Card className="no-print mb-4 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--ink-primary)]">
              {STRINGS.purchase.addNewspaper}
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowAddPaper(false);
                setAddPaperError(null);
              }}
              className="cursor-pointer rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {addPaperError && (
            <div className="mb-3 rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-3 py-2 text-sm text-[var(--accent-due)]">
              {addPaperError}
            </div>
          )}
          <form onSubmit={handleAddNewspaper} className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
                Paper Name *
              </label>
              <input
                type="text"
                value={newPaperName}
                onChange={(e) => setNewPaperName(e.target.value)}
                placeholder="e.g. Dinamalar"
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
                Rate (₹) *
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={newPaperRate}
                onChange={(e) => setNewPaperRate(e.target.value)}
                placeholder="8"
                className="tabular-nums w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base font-bold"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
                Buy Rate (₹)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={newPaperBuyRate}
                onChange={(e) => setNewPaperBuyRate(e.target.value)}
                placeholder="Optional"
                className="tabular-nums w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base"
              />
            </div>
            <div className="flex items-end gap-2 sm:col-span-2">
              <Button type="submit" variant="primary" className="w-full">
                {STRINGS.add}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <div className="print-only mb-3">
        <h2 className="text-lg font-bold">
          {db.settings.agencyNameEn} — {STRINGS.purchase.title} ({formatDateIN(selectedDate)})
        </h2>
      </div>

      <Card className="print-surface overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState
            title="No newspapers configured yet"
            description={
              isOwner
                ? 'Click "Add New Newspaper" above to add a paper name and rate.'
                : 'Ask the Owner to add newspapers before recording daily purchases.'
            }
            actionLabel={isOwner ? STRINGS.purchase.addNewspaper : undefined}
            onAction={isOwner ? () => setShowAddPaper(true) : undefined}
          />
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full border-collapse text-base">
              <thead className="sticky top-0 z-10 border-b border-[var(--border-strong)] bg-[var(--bg-subtle)] text-sm font-bold text-[var(--ink-secondary)]">
                <tr>
                  <th className="px-4 py-3 text-left">Newspaper</th>
                  <th className="w-32 px-3 py-3 text-right">{STRINGS.purchase.received}</th>
                  <th className="w-28 px-3 py-3 text-right">{STRINGS.rate} (₹)</th>
                  <th className="w-40 px-3 py-3 text-right">{STRINGS.purchase.supplied}</th>
                  <th className="w-28 px-3 py-3 text-right">{STRINGS.purchase.sales}</th>
                  <th className="w-32 px-3 py-3 text-right">{STRINGS.purchase.balance}</th>
                  <th className="w-36 px-4 py-3 text-right">{STRINGS.purchase.salesAmount}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                {rows.map((row, rIdx) => {
                  const pubId = row.publication.id;
                  const errorMsg = rowErrors[pubId] ?? row.validationError;
                  const hasError = Boolean(errorMsg);
                  return (
                    <React.Fragment key={pubId}>
                      <tr
                        className={
                          hasError
                            ? 'bg-[var(--accent-due-soft)]/45'
                            : 'hover:bg-[var(--accent-soft)]/35'
                        }
                      >
                        {/* Newspaper */}
                        <td className="px-4 py-2 font-semibold text-[var(--ink-primary)]">
                          {pubLabel(row.publication)}
                        </td>

                        {/* Received */}
                        <td className="px-3 py-2 text-right">
                          <input
                            ref={(el) => setRef(rIdx, 0, el)}
                            type="text"
                            inputMode="numeric"
                            aria-label={`${pubLabel(row.publication)} Received`}
                            value={displayValue(pubId, 'received', row.receivedQty)}
                            placeholder="0"
                            onFocus={(e) => e.target.select()}
                            onKeyDown={(e) => handleKeyDown(e, rIdx, 0)}
                            onChange={(e) => handleFieldChange(row, 'received', e.target.value)}
                            onBlur={() => handleFieldBlur(pubId, 'received')}
                            className={`tabular-nums no-print w-24 rounded-lg border px-2.5 py-1.5 text-right text-base font-bold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] ${
                              draftKey(pubId, 'received') in drafts && rowErrors[pubId]
                                ? 'border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                                : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--ink-primary)]'
                            }`}
                          />
                          <span className="print-only tabular-nums font-bold">
                            {formatQty(row.receivedQty)}
                          </span>
                        </td>

                        {/* Rate (editable by Owner only; creates dated rule for selectedDate so past dates never change) */}
                        <td className="px-3 py-2 text-right">
                          {isOwner ? (
                            <input
                              ref={(el) => setRef(rIdx, 1, el)}
                              type="number"
                              min={0}
                              step="0.01"
                              aria-label={`${pubLabel(row.publication)} Rate`}
                              value={row.ratePaise === 0 ? '' : paiseToRupeesInput(row.ratePaise)}
                              placeholder="0"
                              onFocus={(e) => e.target.select()}
                              onKeyDown={(e) => handleKeyDown(e, rIdx, 1)}
                              onChange={(e) => {
                                const rawVal = e.target.value;
                                if (rawVal.trim().startsWith('-')) return;
                                const paise = rupeesToPaise(rawVal);
                                const sameDayRule = row.rateRule?.effectiveFrom === selectedDate;
                                const preservedWeekday = row.rateRule ? row.rateRule.weekday : null;
                                upsertRateRule({
                                  id: sameDayRule
                                    ? row.rateRule!.id
                                    : `rate-${pubId}-${selectedDate}-${preservedWeekday ?? 'all'}`,
                                  publicationId: pubId,
                                  effectiveFrom: selectedDate,
                                  weekday: preservedWeekday,
                                  purchaseRatePaise: row.purchaseRatePaise,
                                  ratePaise: paise,
                                  isConfirmed: true,
                                });
                              }}
                              className="tabular-nums no-print w-22 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-right text-base font-semibold text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)]"
                            />
                          ) : (
                            <span className="tabular-nums no-print text-base font-semibold text-[var(--ink-secondary)]">
                              {formatINR(row.ratePaise)}
                            </span>
                          )}
                          <span className="print-only tabular-nums">{formatINR(row.ratePaise)}</span>
                        </td>

                        {/* Supplied (auto from Employee Supply Sheet; manual override with Manual badge + Reset) */}
                        <td className="px-3 py-2 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {row.isSuppliedEdited && (
                              <button
                                type="button"
                                onClick={() => handleResetSuppliedToAuto(row)}
                                title={`Reset to auto (${row.computedSuppliedQty})`}
                                aria-label={`Reset ${pubLabel(row.publication)} Supplied to auto`}
                                className="no-print cursor-pointer text-[var(--accent-primary)] hover:opacity-80"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <input
                              ref={(el) => setRef(rIdx, 2, el)}
                              type="text"
                              inputMode="numeric"
                              aria-label={`${pubLabel(row.publication)} Supplied`}
                              value={displayValue(pubId, 'supplied', row.suppliedQty)}
                              placeholder="0"
                              onFocus={(e) => e.target.select()}
                              onKeyDown={(e) => handleKeyDown(e, rIdx, 2)}
                              onChange={(e) => handleFieldChange(row, 'supplied', e.target.value)}
                              onBlur={() => handleFieldBlur(pubId, 'supplied')}
                              className={`tabular-nums no-print w-24 rounded-lg border px-2.5 py-1.5 text-right text-base font-semibold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] ${
                                draftKey(pubId, 'supplied') in drafts && rowErrors[pubId]
                                  ? 'border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                                  : row.isSuppliedEdited
                                  ? 'border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] text-[var(--ink-primary)]'
                                  : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--ink-primary)]'
                              }`}
                            />
                            <span className="print-only tabular-nums">
                              {formatQty(row.suppliedQty)}
                            </span>
                          </div>
                          {row.isSuppliedEdited && (
                            <div className="no-print mt-1 flex items-center justify-end gap-1.5">
                              <Badge tone="amber">{STRINGS.purchase.manual}</Badge>
                              <button
                                type="button"
                                onClick={() => handleResetSuppliedToAuto(row)}
                                className="cursor-pointer text-xs font-semibold text-[var(--accent-primary)] underline"
                              >
                                Auto ({row.computedSuppliedQty})
                              </button>
                            </div>
                          )}
                        </td>

                        {/* Sales (Read-only: Received - Supplied - Balance) */}
                        <td
                          className={`tabular-nums px-3 py-2 text-right font-bold ${
                            row.isInvalid
                              ? 'text-[var(--accent-due)]'
                              : 'text-[var(--accent-primary)]'
                          }`}
                        >
                          {row.isInvalid ? '—' : formatQty(row.salesQty)}
                        </td>

                        {/* Balance (auto-filled from Supply Sheet + Returns return total; manual override + Reset) */}
                        <td className="px-3 py-2 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {row.isBalanceEdited && (
                              <button
                                type="button"
                                onClick={() => handleResetBalanceToAuto(row)}
                                title={`Reset to returns total (${row.computedBalanceQty})`}
                                aria-label={`Reset ${pubLabel(row.publication)} Balance to auto`}
                                className="no-print cursor-pointer text-[var(--accent-primary)] hover:opacity-80"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <input
                              ref={(el) => setRef(rIdx, 3, el)}
                              type="text"
                              inputMode="numeric"
                              aria-label={`${pubLabel(row.publication)} Balance`}
                              value={displayValue(pubId, 'balance', row.balanceQty)}
                              placeholder="0"
                              onFocus={(e) => e.target.select()}
                              onKeyDown={(e) => handleKeyDown(e, rIdx, 3)}
                              onChange={(e) => handleFieldChange(row, 'balance', e.target.value)}
                              onBlur={() => handleFieldBlur(pubId, 'balance')}
                              className={`tabular-nums no-print w-24 rounded-lg border px-2.5 py-1.5 text-right text-base font-semibold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] ${
                                draftKey(pubId, 'balance') in drafts && rowErrors[pubId]
                                  ? 'border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                                  : row.isBalanceEdited
                                  ? 'border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] text-[var(--ink-primary)]'
                                  : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--ink-primary)]'
                              }`}
                            />
                            <span className="print-only tabular-nums font-semibold">
                              {formatQty(row.balanceQty)}
                            </span>
                          </div>
                          {row.isBalanceEdited && (
                            <div className="no-print mt-1 flex items-center justify-end gap-1.5">
                              <Badge tone="amber">{STRINGS.purchase.manual}</Badge>
                              <button
                                type="button"
                                onClick={() => handleResetBalanceToAuto(row)}
                                className="cursor-pointer text-xs font-semibold text-[var(--accent-primary)] underline"
                              >
                                Auto ({row.computedBalanceQty})
                              </button>
                            </div>
                          )}
                        </td>

                        {/* Sales Amount (strictly Sales × Rate) */}
                        <td className="tabular-nums px-4 py-2 text-right font-bold text-[var(--accent-in)]">
                          {formatINR(row.salesAmountPaise)}
                        </td>
                      </tr>

                      {hasError && (
                        <tr className="no-print bg-[var(--accent-due-soft)]/70">
                          <td colSpan={7} className="px-4 py-1.5 text-xs font-semibold text-[var(--accent-due)]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                {errorMsg}
                              </span>
                              {rowErrors[pubId] && (
                                <button
                                  type="button"
                                  onClick={() => handleRevertRow(pubId)}
                                  className="cursor-pointer underline"
                                >
                                  Revert input
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
              <tfoot className="sticky bottom-0 z-10 border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] text-base font-bold">
                <tr>
                  <td className="px-4 py-3">{STRINGS.total}</td>
                  <td className="tabular-nums px-3 py-3 text-right text-[var(--accent-primary)]">
                    {formatQty(totalReceived)}
                  </td>
                  <td className="px-3 py-3 text-right text-[var(--ink-muted)]">—</td>
                  <td className="tabular-nums px-3 py-3 text-right">{formatQty(totalSupplied)}</td>
                  <td className="tabular-nums px-3 py-3 text-right text-[var(--accent-primary)]">
                    {formatQty(totalSales)}
                  </td>
                  <td className="tabular-nums px-3 py-3 text-right">{formatQty(totalBalance)}</td>
                  <td className="tabular-nums px-4 py-3 text-right text-[var(--accent-in)]">
                    {formatINR(totalSalesAmountPaise)}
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
