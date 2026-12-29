import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Printer, Search, Trash2 } from 'lucide-react';
import {
  computeEmployeeSupplySheet,
  computeEmployeeSupplySheetsForDate,
  formatDateIN,
  parseWholeNumberInput,
} from '../domain/calculations';
import { formatINR, formatQty } from '../domain/money';
import type { EmployeeSupplySheetRow } from '../domain/types';
import { STRINGS, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { printWithMode } from '../utils/export';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';

type EditableField = 'supplied' | 'return';

function draftKey(empId: string, field: EditableField): string {
  return `${empId}:${field}`;
}

export const SupplySheetScreen: React.FC = () => {
  const {
    db,
    isOwner,
    selectedDate,
    setEmployeeSupplyQty,
    setEmployeeReturnQty,
    clearDayEmployeeSupplies,
    setActiveScreen,
  } = useApp();

  const [selectedPubId, setSelectedPubId] = useState<string>('');
  const [query, setQuery] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const cellRefs = useRef<Array<Array<HTMLInputElement | null>>>([]);

  const allSheets = useMemo(
    () => computeEmployeeSupplySheetsForDate(selectedDate, db),
    [selectedDate, db]
  );

  const activePubId = useMemo(() => {
    if (selectedPubId && allSheets.some((s) => s.publication.id === selectedPubId)) {
      return selectedPubId;
    }
    return allSheets[0]?.publication.id ?? '';
  }, [allSheets, selectedPubId]);

  const activeSheet = useMemo(
    () => (activePubId ? computeEmployeeSupplySheet(selectedDate, activePubId, db) : null),
    [activePubId, db, selectedDate]
  );

  // Clear local drafts & validation errors when switching date or newspaper
  useEffect(() => {
    setDrafts({});
    setRowErrors({});
  }, [selectedDate, activePubId]);

  const visibleRows = useMemo(() => {
    if (!activeSheet) return [];
    const q = query.trim().toLowerCase();
    if (!q) return activeSheet.rows;
    return activeSheet.rows.filter(
      (r) =>
        r.employee.name.toLowerCase().includes(q) ||
        r.employee.area.toLowerCase().includes(q) ||
        r.employee.role.toLowerCase().includes(q)
    );
  }, [activeSheet, query]);

  const dayHasEntries = useMemo(
    () =>
      db.employeeSupplies.some((s) => s.date === selectedDate) ||
      db.employeeReturns.some((r) => r.date === selectedDate),
    [db.employeeReturns, db.employeeSupplies, selectedDate]
  );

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

  const clearDraft = (empId: string, field: EditableField) => {
    const key = draftKey(empId, field);
    setDrafts((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const clearRowError = (empId: string) => {
    setRowErrors((prev) => {
      if (!(empId in prev)) return prev;
      const next = { ...prev };
      delete next[empId];
      return next;
    });
  };

  const handleFieldChange = (row: EmployeeSupplySheetRow, field: EditableField, raw: string) => {
    if (!activePubId) return;
    const empId = row.employee.id;
    const key = draftKey(empId, field);
    setDrafts((prev) => ({ ...prev, [key]: raw }));

    const parsed = parseWholeNumberInput(raw);
    if (!parsed.ok) {
      setRowErrors((prev) => ({ ...prev, [empId]: parsed.error }));
      return;
    }

    const res =
      field === 'supplied'
        ? setEmployeeSupplyQty(selectedDate, empId, activePubId, parsed.value)
        : setEmployeeReturnQty(selectedDate, empId, activePubId, parsed.value);

    if (!res.ok) {
      setRowErrors((prev) => ({ ...prev, [empId]: res.error ?? 'Invalid entry.' }));
      return;
    }

    clearDraft(empId, field);
    clearRowError(empId);
  };

  const handleFieldBlur = (empId: string, field: EditableField) => {
    const key = draftKey(empId, field);
    if (key in drafts && !rowErrors[empId]) {
      clearDraft(empId, field);
    }
  };

  const handleRevertRow = (empId: string) => {
    clearDraft(empId, 'supplied');
    clearDraft(empId, 'return');
    clearRowError(empId);
  };

  const displayValue = (empId: string, field: EditableField, current: number): string => {
    const key = draftKey(empId, field);
    if (key in drafts) return drafts[key];
    return current === 0 ? '' : String(current);
  };

  const handleClearDay = () => {
    if (
      !window.confirm(
        `Clear all employee supply and return entries for ${formatDateIN(selectedDate)}? (Legacy customer supply records stay untouched.)`
      )
    ) {
      return;
    }
    clearDayEmployeeSupplies(selectedDate);
  };

  return (
    <div>
      <PageHeader
        title={`${STRINGS.supply.title} — ${formatDateIN(selectedDate)}`}
        subtitle={STRINGS.supply.subtitle}
        actions={
          <>
            {dayHasEntries && (
              <Button variant="ghost" size="sm" onClick={handleClearDay}>
                <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                {STRINGS.supply.clearDay}
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => printWithMode('a4')}>
              <Printer className="h-4 w-4" />
              {STRINGS.printA4}
            </Button>
          </>
        }
      />

      {/* Newspaper Tabs */}
      {allSheets.length > 0 && (
        <div className="no-print mb-3 flex flex-wrap items-center gap-1.5">
          {allSheets.map((sheet) => {
            const active = sheet.publication.id === activePubId;
            return (
              <button
                key={sheet.publication.id}
                type="button"
                onClick={() => setSelectedPubId(sheet.publication.id)}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-semibold transition ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--ink-on-accent)]'
                    : 'border-[var(--border-ledger)] bg-[var(--bg-elevated)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <span>{pubLabel(sheet.publication)}</span>
                <span className="tabular-nums text-xs opacity-80">
                  {formatINR(sheet.ratePaise)}
                </span>
                {sheet.totalEmployees > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none ${
                      active
                        ? 'bg-black/20 text-[var(--ink-on-accent)]'
                        : 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    }`}
                  >
                    {sheet.totalEmployees}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Search & Hint */}
      {activeSheet && activeSheet.rows.length > 0 && (
        <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search employees..."
              className="w-60 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] py-1.5 pl-9 pr-3 text-base"
            />
          </div>
          <span className="text-xs font-medium text-[var(--ink-muted)]">
            {STRINGS.supply.keyboardHint}
          </span>
        </div>
      )}

      {/* Print Heading */}
      {activeSheet && (
        <div className="print-only mb-3">
          <h2 className="text-lg font-bold">
            {db.settings.agencyNameEn} — {STRINGS.supply.title}: {pubLabel(activeSheet.publication)} (
            {formatDateIN(selectedDate)})
          </h2>
          <p className="text-xs">Rate: {formatINR(activeSheet.ratePaise)}</p>
        </div>
      )}

      <Card className="print-surface overflow-hidden">
        {allSheets.length === 0 ? (
          <EmptyState
            title="No newspapers configured yet"
            description={
              isOwner
                ? 'Add newspapers on the Purchase screen or Setup before entering employee supply sheets.'
                : 'Ask the Owner to add newspapers first.'
            }
            actionLabel={isOwner ? 'Go to Purchase' : undefined}
            onAction={isOwner ? () => setActiveScreen('purchase') : undefined}
          />
        ) : !activeSheet || activeSheet.rows.length === 0 ? (
          <EmptyState
            title="No employees added yet"
            description={
              isOwner
                ? 'The Supply Sheet tracks employees only (never customers). Add employees to start recording daily supplied and returned copies.'
                : 'The Supply Sheet tracks employees only. Ask the Owner to add active employees.'
            }
            actionLabel={isOwner ? 'Go to Employees' : undefined}
            onAction={isOwner ? () => setActiveScreen('employees') : undefined}
          />
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-2.5">
              <div className="flex items-center gap-2 text-base font-bold text-[var(--ink-primary)]">
                <span>{pubLabel(activeSheet.publication)}</span>
                <Badge tone="neutral">{formatINR(activeSheet.ratePaise)} / copy</Badge>
              </div>
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Employees only • Sales Amount is display-only
              </span>
            </div>

            <table className="w-full border-collapse text-base">
              <thead className="sticky top-0 z-10 border-b border-[var(--border-strong)] bg-[var(--bg-app)] text-sm font-bold text-[var(--ink-secondary)]">
                <tr>
                  <th className="px-4 py-3 text-left">{STRINGS.supply.employeeCol}</th>
                  <th className="w-36 px-3 py-3 text-right">{STRINGS.supply.suppliedCol}</th>
                  <th className="w-32 px-3 py-3 text-right">{STRINGS.supply.salesCol}</th>
                  <th className="w-36 px-4 py-3 text-right">{STRINGS.supply.returnCol}</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                {visibleRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-8 text-center text-sm text-[var(--ink-muted)]"
                    >
                      No employees match &ldquo;{query}&rdquo;.
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row, rIdx) => {
                    const empId = row.employee.id;
                    const errorMsg = rowErrors[empId] ?? row.validationError;
                    const hasError = Boolean(errorMsg);
                    return (
                      <React.Fragment key={empId}>
                        <tr
                          className={
                            hasError
                              ? 'bg-[var(--accent-due-soft)]/45'
                              : 'hover:bg-[var(--accent-soft)]/35'
                          }
                        >
                          {/* Employee */}
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[var(--ink-primary)]">
                                {row.employee.name}
                              </span>
                              {!row.employee.active && <Badge tone="amber">Inactive</Badge>}
                            </div>
                            <div className="text-xs text-[var(--ink-muted)]">
                              {row.employee.role}
                              {row.employee.area ? ` • ${row.employee.area}` : ''}
                            </div>
                          </td>

                          {/* Supplied */}
                          <td className="px-3 py-2 text-right">
                            <input
                              ref={(el) => setRef(rIdx, 0, el)}
                              type="text"
                              inputMode="numeric"
                              aria-label={`${row.employee.name} Supplied`}
                              value={displayValue(empId, 'supplied', row.suppliedQty)}
                              placeholder="0"
                              onFocus={(e) => e.target.select()}
                              onKeyDown={(e) => handleKeyDown(e, rIdx, 0)}
                              onChange={(e) => handleFieldChange(row, 'supplied', e.target.value)}
                              onBlur={() => handleFieldBlur(empId, 'supplied')}
                              className={`tabular-nums no-print w-24 rounded-lg border px-2.5 py-1.5 text-right text-base font-bold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] ${
                                draftKey(empId, 'supplied') in drafts && rowErrors[empId]
                                  ? 'border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                                  : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--ink-primary)]'
                              }`}
                            />
                            <span className="print-only tabular-nums font-bold">
                              {formatQty(row.suppliedQty)}
                            </span>
                          </td>

                          {/* Sales (read-only: Supplied - Return) */}
                          <td
                            className={`tabular-nums px-3 py-2 text-right font-bold ${
                              row.isInvalid
                                ? 'text-[var(--accent-due)]'
                                : 'text-[var(--accent-primary)]'
                            }`}
                          >
                            {row.isInvalid ? '—' : formatQty(row.salesQty)}
                          </td>

                          {/* Return */}
                          <td className="px-4 py-2 text-right">
                            <input
                              ref={(el) => setRef(rIdx, 1, el)}
                              type="text"
                              inputMode="numeric"
                              aria-label={`${row.employee.name} Return`}
                              value={displayValue(empId, 'return', row.returnQty)}
                              placeholder="0"
                              onFocus={(e) => e.target.select()}
                              onKeyDown={(e) => handleKeyDown(e, rIdx, 1)}
                              onChange={(e) => handleFieldChange(row, 'return', e.target.value)}
                              onBlur={() => handleFieldBlur(empId, 'return')}
                              className={`tabular-nums no-print w-24 rounded-lg border px-2.5 py-1.5 text-right text-base font-semibold focus:border-[var(--accent-due)] focus:bg-[var(--accent-due-soft)] ${
                                draftKey(empId, 'return') in drafts && rowErrors[empId]
                                  ? 'border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                                  : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--accent-due)]'
                              }`}
                            />
                            <span className="print-only tabular-nums font-semibold text-[var(--accent-due)]">
                              {formatQty(row.returnQty)}
                            </span>
                          </td>
                        </tr>

                        {hasError && (
                          <tr className="no-print bg-[var(--accent-due-soft)]/70">
                            <td
                              colSpan={4}
                              className="px-4 py-1.5 text-xs font-semibold text-[var(--accent-due)]"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5">
                                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                  {errorMsg}
                                </span>
                                {rowErrors[empId] && (
                                  <button
                                    type="button"
                                    onClick={() => handleRevertRow(empId)}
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
                  })
                )}
              </tbody>

              {/* Exact 5 Bottom Summary Rows (per newspaper, display-only Sales Amount) */}
              <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] text-sm font-bold">
                <tr>
                  <td colSpan={3} className="px-4 py-2 text-[var(--ink-secondary)]">
                    {STRINGS.supply.totalEmployeesRow}
                  </td>
                  <td className="tabular-nums px-4 py-2 text-right text-[var(--ink-primary)]">
                    {formatQty(activeSheet.totalEmployees)}
                  </td>
                </tr>
                <tr className="border-t border-[var(--border-ledger)]">
                  <td colSpan={3} className="px-4 py-2 text-[var(--accent-primary)]">
                    {STRINGS.supply.totalSuppliedRow}
                  </td>
                  <td className="tabular-nums px-4 py-2 text-right text-[var(--accent-primary)]">
                    {formatQty(activeSheet.totalSuppliedQty)}
                  </td>
                </tr>
                <tr className="border-t border-[var(--border-ledger)]">
                  <td colSpan={3} className="px-4 py-2 text-[var(--accent-due)]">
                    {STRINGS.supply.totalReturnRow}
                  </td>
                  <td className="tabular-nums px-4 py-2 text-right text-[var(--accent-due)]">
                    {formatQty(activeSheet.totalReturnQty)}
                  </td>
                </tr>
                <tr className="border-t border-[var(--border-ledger)]">
                  <td colSpan={3} className="px-4 py-2 text-[var(--ink-primary)]">
                    {STRINGS.supply.netBalanceRow}
                  </td>
                  <td className="tabular-nums px-4 py-2 text-right text-[var(--ink-primary)]">
                    {formatQty(activeSheet.netSuppliedBalanceQty)}
                  </td>
                </tr>
                <tr className="border-t border-[var(--border-strong)] bg-[var(--bg-app)] text-base">
                  <td colSpan={3} className="px-4 py-2.5 text-[var(--accent-in)]">
                    {STRINGS.supply.salesAmountRow}{' '}
                    <span className="text-xs font-medium text-[var(--ink-muted)]">
                      (display-only)
                    </span>
                  </td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-[var(--accent-in)]">
                    {formatINR(activeSheet.salesAmountPaise)}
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
