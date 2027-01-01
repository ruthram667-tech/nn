import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Printer, Search, Trash2, UserCheck } from 'lucide-react';
import {
  computeEmployeeSupplySheet,
  computeEmployeeSupplySalesComparison,
  formatDateIN,
} from '../domain/calculations';
import {
  formatINR,
  formatQty,
  lineTotalPaise,
  paiseToRupeesInput,
  rupeesToPaise,
} from '../domain/money';
import { STRINGS, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { printWithMode } from '../utils/export';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';

export const SupplySheetScreen: React.FC = () => {
  const {
    db,
    isOwner,
    selectedDate,
    setEmployeeSupplyQty,
    setEmployeeReturnQty,
    setEmployeeActualSales,
    clearDayEmployeeSupplies,
    addEmployeeByName,
    notify,
  } = useApp();

  const [query, setQuery] = useState('');
  const [newEmployeeName, setNewEmployeeName] = useState('');
  const [newEmployeeArea, setNewEmployeeArea] = useState('');
  const [activePubTab, setActivePubTab] = useState<string>('all');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [cellErrors, setCellErrors] = useState<Record<string, string>>({});
  const [salesDrafts, setSalesDrafts] = useState<Record<string, string>>({});
  const addInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDrafts({});
    setCellErrors({});
    setSalesDrafts({});
  }, [selectedDate]);

  const pubs = useMemo(
    () =>
      [...db.publications]
        .filter((p) => p.active && !p.deletedAt)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [db.publications]
  );

  const effectivePubs = useMemo(
    () => (activePubTab === 'all' ? pubs : pubs.filter((p) => p.id === activePubTab)),
    [activePubTab, pubs]
  );

  const sheets = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return effectivePubs
      .map((pub) => {
        const sheet = computeEmployeeSupplySheet(selectedDate, pub.id, db);
        if (!sheet) return null;
        const comparison = computeEmployeeSupplySalesComparison(selectedDate, pub.id, db);
        const filteredRows = needle
          ? sheet.rows.filter(
              (r) =>
                r.employee.name.toLowerCase().includes(needle) ||
                r.employee.area.toLowerCase().includes(needle)
            )
          : sheet.rows;
        return { sheet, comparison, filteredRows };
      })
      .filter(
        (
          item
        ): item is {
          sheet: NonNullable<ReturnType<typeof computeEmployeeSupplySheet>>;
          comparison: ReturnType<typeof computeEmployeeSupplySalesComparison>;
          filteredRows: NonNullable<ReturnType<typeof computeEmployeeSupplySheet>>['rows'];
        } => item !== null
      );
  }, [db, effectivePubs, query, selectedDate]);

  const hasAnyDayEntries = useMemo(
    () =>
      (db.employeeSupplies ?? []).some((s) => s.date === selectedDate) ||
      (db.employeeReturns ?? []).some((r) => r.date === selectedDate),
    [db.employeeReturns, db.employeeSupplies, selectedDate]
  );

  const handleAddEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newEmployeeName.trim();
    if (!cleanName) return;
    const created = addEmployeeByName(cleanName, newEmployeeArea);
    if (created) {
      setNewEmployeeName('');
      setNewEmployeeArea('');
      notify(`Added employee "${created.name}" to Employees`, 'success');
    }
  };

  const handleCommitCell = (
    pubId: string,
    empId: string,
    field: 'sup' | 'ret',
    raw: string
  ) => {
    const cellKey = `${field}::${pubId}::${empId}`;
    const trimmed = raw.trim();
    if (trimmed === '') {
      const res =
        field === 'sup'
          ? setEmployeeSupplyQty(selectedDate, empId, pubId, 0)
          : setEmployeeReturnQty(selectedDate, empId, pubId, 0);
      if (res.ok) {
        setDrafts((d) => {
          const next = { ...d };
          delete next[cellKey];
          return next;
        });
        setCellErrors((errs) => {
          const next = { ...errs };
          delete next[cellKey];
          return next;
        });
      } else if (res.error) {
        setCellErrors((errs) => ({ ...errs, [cellKey]: res.error! }));
      }
      return;
    }

    if (!/^\d+$/.test(trimmed)) {
      setCellErrors((errs) => ({
        ...errs,
        [cellKey]: 'Enter a whole number >= 0.',
      }));
      return;
    }

    const qty = Number(trimmed);
    const res =
      field === 'sup'
        ? setEmployeeSupplyQty(selectedDate, empId, pubId, qty)
        : setEmployeeReturnQty(selectedDate, empId, pubId, qty);

    if (res.ok) {
      setDrafts((d) => {
        const next = { ...d };
        delete next[cellKey];
        return next;
      });
      setCellErrors((errs) => {
        const next = { ...errs };
        delete next[cellKey];
        return next;
      });
    } else if (res.error) {
      setCellErrors((errs) => ({ ...errs, [cellKey]: res.error! }));
    }
  };

  const handleClearDay = () => {
    if (
      !window.confirm(
        `Clear all employee supplied and return entries for ${formatDateIN(selectedDate)}?`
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
            {hasAnyDayEntries && (
              <Button variant="ghost" size="sm" onClick={handleClearDay}>
                <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                {STRINGS.supply.clearDay}
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => printWithMode('a4', true)}>
              <Printer className="h-4 w-4" />
              {STRINGS.printA4}
            </Button>
          </>
        }
      />

      {/* Search + Newspaper Filter */}
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--ink-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search employee or area..."
            className="w-64 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1.5 pl-9 pr-3 text-base text-[var(--ink-primary)]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            variant={activePubTab === 'all' ? 'primary' : 'secondary'}
            onClick={() => setActivePubTab('all')}
          >
            All Newspapers ({pubs.length})
          </Button>
          {pubs.map((p) => (
            <Button
              key={p.id}
              size="sm"
              variant={activePubTab === p.id ? 'primary' : 'secondary'}
              onClick={() => setActivePubTab(p.id)}
            >
              {pubLabel(p)}
            </Button>
          ))}
        </div>
      </div>

      {/* Add Employee Form (STRICTLY creates Employees, NEVER Customers!) */}
      {isOwner && (
        <Card className="no-print mb-4 border-[var(--accent-border)] bg-[var(--accent-soft)]/50 p-3">
          <form onSubmit={handleAddEmployee} className="flex flex-wrap items-center gap-2">
            <UserCheck className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
            <input
              ref={addInputRef}
              type="text"
              value={newEmployeeName}
              onChange={(e) => setNewEmployeeName(e.target.value)}
              placeholder="+ Add new employee name..."
              className="min-w-[200px] flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-base font-medium text-[var(--ink-primary)]"
            />
            <input
              type="text"
              value={newEmployeeArea}
              onChange={(e) => setNewEmployeeArea(e.target.value)}
              placeholder="Location / Area (optional)"
              className="w-48 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--ink-primary)]"
            />
            <Button type="submit" variant="primary" size="sm">
              <Plus className="h-4 w-4" />
              Add Employee
            </Button>
          </form>
        </Card>
      )}

      {/* Print Header */}
      <div className="print-only mb-3">
        <h2 className="text-lg font-bold">
          {db.settings.agencyNameEn || STRINGS.appName} — {STRINGS.supply.title} (
          {formatDateIN(selectedDate)})
        </h2>
      </div>

      {pubs.length === 0 ? (
        <EmptyState
          title="No active newspapers configured"
          description="Add newspapers on the Purchase or Setup screen to begin recording employee supplies."
        />
      ) : (
        <div className="space-y-6">
          {sheets.map(({ sheet, comparison, filteredRows }) => {
            const diffTotal = comparison.totalDifferencePaise;
            const diffTone =
              diffTotal === 0 ? 'in' : diffTotal > 0 ? 'in' : 'due';

            return (
              <Card key={sheet.publication.id} className="print-surface overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3">
                  <div>
                    <h2 className="text-base font-bold text-[var(--ink-primary)]">
                      {pubLabel(sheet.publication)}
                    </h2>
                    <p className="text-xs text-[var(--ink-muted)]">
                      Selling Rate: <strong className="tabular-nums">{formatINR(sheet.ratePaise)}</strong> • Employees only
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="neutral">
                      Net Supplied: {formatQty(sheet.netSuppliedBalanceQty)}
                    </Badge>
                    <Badge tone="primary">
                      Fixed Sales: {formatINR(sheet.salesAmountPaise)}
                    </Badge>
                  </div>
                </div>

                {filteredRows.length === 0 ? (
                  <EmptyState
                    title="No employees found"
                    description={
                      isOwner
                        ? 'Add an employee above using "+ Add Employee" (employees never overlap with customer records).'
                        : 'Ask the Owner to add employees.'
                    }
                    actionLabel={isOwner ? 'Add Employee' : undefined}
                    onAction={isOwner ? () => addInputRef.current?.focus() : undefined}
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-sm">
                      <thead className="border-b border-[var(--border-strong)] bg-[var(--bg-app)] font-bold text-[var(--ink-secondary)]">
                        <tr>
                          <th className="px-4 py-2.5 text-left">Employee</th>
                          <th className="w-28 px-3 py-2.5 text-right">Supplied</th>
                          <th className="w-24 px-3 py-2.5 text-right">Sales</th>
                          <th className="w-28 px-3 py-2.5 text-right">Return</th>
                          <th className="w-40 px-3 py-2.5 text-right">Sales Amount (₹)</th>
                          <th className="w-40 px-4 py-2.5 text-right">Fixed Sales Amount (₹)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                        {filteredRows.map((row) => {
                          const emp = row.employee;
                          const supKey = `sup::${sheet.publication.id}::${emp.id}`;
                          const retKey = `ret::${sheet.publication.id}::${emp.id}`;
                          const salesKey = `sales::${sheet.publication.id}::${emp.id}`;

                          const supVal =
                            supKey in drafts
                              ? drafts[supKey]
                              : row.suppliedQty === 0
                                ? ''
                                : String(row.suppliedQty);
                          const retVal =
                            retKey in drafts
                              ? drafts[retKey]
                              : row.returnQty === 0
                                ? ''
                                : String(row.returnQty);

                          const supErr = cellErrors[supKey];
                          const retErr = cellErrors[retKey];
                          const cmp = comparison.byEmployeeId[emp.id];
                          const actualPaise = cmp?.actualSalesAmountPaise ?? 0;
                          const fixedPaise =
                            cmp?.fixedSalesAmountPaise ??
                            lineTotalPaise(row.salesQty, sheet.ratePaise);
                          const diffPaise = cmp?.differencePaise ?? -fixedPaise;

                          const actualDisplay =
                            salesKey in salesDrafts
                              ? salesDrafts[salesKey]
                              : actualPaise === 0
                                ? ''
                                : paiseToRupeesInput(actualPaise);

                          return (
                            <tr key={emp.id} className="hover:bg-[var(--bg-app)]">
                              <td className="px-4 py-2">
                                <div className="flex items-center gap-2 font-semibold text-[var(--ink-primary)]">
                                  <span>{emp.name}</span>
                                  {!emp.active && <Badge tone="amber">Inactive</Badge>}
                                </div>
                                {emp.area && (
                                  <div className="text-xs text-[var(--ink-muted)]">{emp.area}</div>
                                )}
                              </td>
                              <td className="px-3 py-1.5 text-right">
                                <input
                                  type="number"
                                  min={0}
                                  step={1}
                                  value={supVal}
                                  placeholder="0"
                                  aria-label={`${emp.name} ${pubLabel(sheet.publication)} Supplied`}
                                  onChange={(e) => {
                                    const next = e.target.value;
                                    setDrafts((d) => ({ ...d, [supKey]: next }));
                                    handleCommitCell(sheet.publication.id, emp.id, 'sup', next);
                                  }}
                                  className={`tabular-nums no-print w-24 rounded-md border px-2 py-1 text-right text-base font-bold ${
                                    supErr
                                      ? 'border-[var(--accent-due)] bg-[var(--accent-due-soft)]'
                                      : 'border-[var(--border-strong)] bg-[var(--bg-elevated)]'
                                  }`}
                                />
                                <span className="print-only tabular-nums font-semibold">
                                  {formatQty(row.suppliedQty)}
                                </span>
                                {supErr && (
                                  <div className="mt-0.5 text-[11px] font-semibold text-[var(--accent-due)]">
                                    {supErr}
                                  </div>
                                )}
                              </td>
                              <td className="tabular-nums px-3 py-2 text-right font-bold text-[var(--accent-primary)]">
                                {formatQty(row.salesQty)}
                              </td>
                              <td className="px-3 py-1.5 text-right">
                                <input
                                  type="number"
                                  min={0}
                                  max={row.suppliedQty}
                                  step={1}
                                  value={retVal}
                                  placeholder="0"
                                  aria-label={`${emp.name} ${pubLabel(sheet.publication)} Return`}
                                  onChange={(e) => {
                                    const next = e.target.value;
                                    setDrafts((d) => ({ ...d, [retKey]: next }));
                                    handleCommitCell(sheet.publication.id, emp.id, 'ret', next);
                                  }}
                                  className={`tabular-nums no-print w-24 rounded-md border px-2 py-1 text-right text-base font-bold ${
                                    retErr
                                      ? 'border-[var(--accent-due)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                                      : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--accent-due)]'
                                  }`}
                                />
                                <span className="print-only tabular-nums text-[var(--accent-due)]">
                                  {formatQty(row.returnQty)}
                                </span>
                                {retErr && (
                                  <div className="mt-0.5 text-[11px] font-semibold text-[var(--accent-due)]">
                                    {retErr}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-1.5 text-right">
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={actualDisplay}
                                  placeholder="0"
                                  aria-label={`${emp.name} ${pubLabel(sheet.publication)} Sales Amount`}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setSalesDrafts((d) => ({ ...d, [salesKey]: raw }));
                                    const paise = rupeesToPaise(raw);
                                    setEmployeeActualSales(
                                      selectedDate,
                                      emp.id,
                                      sheet.publication.id,
                                      paise
                                    );
                                  }}
                                  className="tabular-nums no-print w-32 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 text-right text-sm font-bold text-[var(--ink-primary)]"
                                />
                                <span className="print-only tabular-nums">
                                  {formatINR(actualPaise)}
                                </span>
                              </td>
                              <td className="tabular-nums px-4 py-2 text-right">
                                <div className="font-bold text-[var(--ink-primary)]">
                                  {formatINR(fixedPaise)}
                                </div>
                                {(fixedPaise > 0 || actualPaise > 0) && (
                                  <div
                                    className={`text-[11px] font-semibold ${
                                      diffPaise === 0
                                        ? 'text-[var(--accent-in)]'
                                        : diffPaise > 0
                                          ? 'text-[var(--accent-in)]'
                                          : 'text-[var(--accent-due)]'
                                    }`}
                                  >
                                    {diffPaise === 0
                                      ? 'Matched'
                                      : diffPaise > 0
                                        ? `+${formatINR(diffPaise)}`
                                        : `−${formatINR(-diffPaise)}`}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>

                      {/* Bottom Summary Rows: Phase 4 + Sales Amount / Fixed Sales Amount Comparison */}
                      <tfoot className="border-t-2 border-[var(--border-strong)] text-sm font-bold">
                        <tr className="bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                          <td colSpan={4} className="px-4 py-2">
                            {STRINGS.supply.totalEmployeesRow}
                          </td>
                          <td colSpan={2} className="tabular-nums px-4 py-2 text-right text-[var(--ink-primary)]">
                            {formatQty(sheet.totalEmployees)}
                          </td>
                        </tr>
                        <tr className="border-t border-[var(--border-ledger)] bg-[var(--status-paid-bg)] text-[var(--status-paid-ink)]">
                          <td colSpan={4} className="px-4 py-2">
                            {STRINGS.supply.totalSuppliedRow}
                          </td>
                          <td colSpan={2} className="tabular-nums px-4 py-2 text-right">
                            {formatQty(sheet.totalSuppliedQty)}
                          </td>
                        </tr>
                        <tr className="border-t border-[var(--border-ledger)] bg-[var(--status-due-bg)] text-[var(--status-due-ink)]">
                          <td colSpan={4} className="px-4 py-2">
                            {STRINGS.supply.totalReturnRow}
                          </td>
                          <td colSpan={2} className="tabular-nums px-4 py-2 text-right">
                            {formatQty(sheet.totalReturnQty)}
                          </td>
                        </tr>
                        <tr className="border-t border-[var(--border-ledger)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]">
                          <td colSpan={4} className="px-4 py-2">
                            {STRINGS.supply.netBalanceRow}
                          </td>
                          <td colSpan={2} className="tabular-nums px-4 py-2 text-right">
                            {formatQty(sheet.netSuppliedBalanceQty)}
                          </td>
                        </tr>
                        <tr className="border-t border-[var(--border-ledger)] bg-[var(--bg-surface)] text-[var(--ink-primary)]">
                          <td colSpan={4} className="px-4 py-2">
                            {STRINGS.supply.salesAmountRow}{' '}
                            <span className="text-xs font-normal text-[var(--ink-muted)]">
                              (Actual cash handed over by employees)
                            </span>
                          </td>
                          <td colSpan={2} className="tabular-nums px-4 py-2 text-right">
                            <span>{formatINR(comparison.totalActualSalesPaise)}</span>
                            <Badge tone={diffTone} className="ml-2">
                              {diffTotal === 0
                                ? 'Matched'
                                : diffTotal > 0
                                  ? `+${formatINR(diffTotal)} Surplus`
                                  : `−${formatINR(-diffTotal)} Shortfall`}
                            </Badge>
                          </td>
                        </tr>
                        <tr className="border-t border-[var(--border-ledger)] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                          <td colSpan={4} className="px-4 py-2.5">
                            {STRINGS.supply.fixedSalesAmountRow}{' '}
                            <span className="text-xs font-normal text-[var(--ink-secondary)]">
                              (Expected: Net Supplied Balance × Rate — display comparison only)
                            </span>
                          </td>
                          <td colSpan={2} className="tabular-nums px-4 py-2.5 text-right">
                            {formatINR(sheet.salesAmountPaise)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
