import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Pencil, Plus, Printer, Search, Trash2, X } from 'lucide-react';
import {
  computeEmployeeSupplySheet,
  computeEmployeeSupplySalesComparison,
  formatDateIN,
  resolveRateRule,
} from '../domain/calculations';
import {
  formatINR,
  formatQty,
  paiseToRupeesInput,
  rupeesToPaise,
} from '../domain/money';
import type { Employee } from '../domain/types';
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
    setEmployeePendingAmount,
    addEmployeeByName,
    upsertEmployee,
    deleteEmployee,
    clearDayEmployeeSupplies,
    notify,
  } = useApp();

  const [query, setQuery] = useState('');
  const [newEmployeeName, setNewEmployeeName] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [editNameValue, setEditNameValue] = useState('');
  const [retDrafts, setRetDrafts] = useState<Record<string, string>>({});
  const [salesDrafts, setSalesDrafts] = useState<Record<string, string>>({});
  const [pendingDrafts, setPendingDrafts] = useState<Record<string, string>>({});
  const [cellErrors, setCellErrors] = useState<Record<string, string>>({});
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const cellRefs = useRef<Map<string, HTMLInputElement | null>>(new Map());

  useEffect(() => {
    setRetDrafts({});
    setSalesDrafts({});
    setPendingDrafts({});
    setCellErrors({});
  }, [selectedDate]);

  const pubs = useMemo(
    () =>
      [...db.publications]
        .filter((p) => p.active && !p.deletedAt)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [db.publications]
  );

  // Strictly Employees only (active employees + inactive with historical entries on selectedDate; NEVER Customers)
  const employees = useMemo(() => {
    const q = query.trim().toLowerCase();
    const withDayActivity = new Set<string>();
    for (const s of db.employeeSupplies ?? []) {
      if (s.date === selectedDate && !s.deletedAt && s.quantity > 0) withDayActivity.add(s.employeeId);
    }
    for (const r of db.employeeReturns ?? []) {
      if (r.date === selectedDate && !r.deletedAt && r.quantity > 0) withDayActivity.add(r.employeeId);
    }
    for (const l of db.employeeSalesLogs ?? []) {
      if (
        l.date === selectedDate &&
        !l.deletedAt &&
        (l.actualSalesPaise > 0 || (l.pendingAmountPaise ?? 0) > 0)
      ) {
        withDayActivity.add(l.employeeId);
      }
    }
    // Also surface any employee carrying a prior-day pending amount
    for (const pub of pubs) {
      const cmp = computeEmployeeSupplySalesComparison(selectedDate, pub.id, db);
      for (const [empId, row] of Object.entries(cmp.byEmployeeId)) {
        if (row.pendingAmountPaise > 0 || row.prevPendingAmountPaise > 0) {
          withDayActivity.add(empId);
        }
      }
    }

    return [...(db.employees ?? [])]
      .filter((e) => !e.deletedAt && (e.active || withDayActivity.has(e.id)))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
      .filter(
        (e) =>
          !q ||
          e.name.toLowerCase().includes(q) ||
          e.area.toLowerCase().includes(q) ||
          e.phone.toLowerCase().includes(q)
      );
  }, [db.employeeReturns, db.employeeSalesLogs, db.employeeSupplies, db.employees, query, selectedDate]);

  const rateByPub = useMemo(() => {
    const map = new Map<string, number>();
    for (const pub of pubs) {
      const { rule } = resolveRateRule(pub.id, selectedDate, db.rateRules);
      map.set(pub.id, rule?.ratePaise ?? 0);
    }
    return map;
  }, [db.rateRules, pubs, selectedDate]);

  const supplyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of db.employeeSupplies ?? []) {
      if (s.date === selectedDate && !s.deletedAt) {
        map.set(`${s.employeeId}::${s.publicationId}`, s.quantity);
      }
    }
    return map;
  }, [db.employeeSupplies, selectedDate]);

  const returnMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of db.employeeReturns ?? []) {
      if (r.date === selectedDate && !r.deletedAt) {
        map.set(`${r.employeeId}::${r.publicationId}`, r.quantity);
      }
    }
    return map;
  }, [db.employeeReturns, selectedDate]);

  const sheetByPub = useMemo(() => {
    const map = new Map<
      string,
      {
        sheet: NonNullable<ReturnType<typeof computeEmployeeSupplySheet>>;
        comparison: ReturnType<typeof computeEmployeeSupplySalesComparison>;
      }
    >();
    for (const pub of pubs) {
      const sheet = computeEmployeeSupplySheet(selectedDate, pub.id, db);
      if (sheet) {
        map.set(pub.id, {
          sheet,
          comparison: computeEmployeeSupplySalesComparison(selectedDate, pub.id, db),
        });
      }
    }
    return map;
  }, [db, pubs, selectedDate]);

  const footerTotals = useMemo(() => {
    let supplied = 0;
    let returns = 0;
    let actualSalesPaise = 0;
    let prevPendingAmountPaise = 0;
    let pendingAmountPaise = 0;
    for (const { sheet, comparison } of sheetByPub.values()) {
      supplied += sheet.totalSuppliedQty;
      returns += sheet.totalReturnQty;
      actualSalesPaise += comparison.totalActualSalesPaise;
      prevPendingAmountPaise += comparison.totalPrevPendingAmountPaise;
      pendingAmountPaise += comparison.totalPendingAmountPaise;
    }
    return {
      supplied,
      returns,
      net: supplied - returns,
      actualSalesPaise,
      prevPendingAmountPaise,
      pendingAmountPaise,
    };
  }, [sheetByPub]);

  const inactiveEmployeeSuggestions = useMemo(() => {
    const needle = newEmployeeName.trim().toLowerCase();
    return (db.employees ?? [])
      .filter((e) => !e.active && !e.deletedAt)
      .map((e) => e.name)
      .filter((name) => !needle || name.toLowerCase().includes(needle))
      .slice(0, 8);
  }, [db.employees, newEmployeeName]);

  // All 4 rows per employee are keyboard-navigable & editable: 0 = sup, 1 = ret, 2 = amt, 3 = pend
  const totalGridRows = employees.length * 4;

  const focusCell = (rowIdx: number, colIdx: number) => {
    if (rowIdx < 0 || rowIdx >= totalGridRows || colIdx < 0 || colIdx >= pubs.length) return;
    const emp = employees[Math.floor(rowIdx / 4)];
    const slot = rowIdx % 4;
    const kind =
      slot === 0 ? 'sup' : slot === 1 ? 'ret' : slot === 2 ? 'amt' : 'pend';
    const el = cellRefs.current.get(`${kind}::${emp.id}::${pubs[colIdx].id}`);
    if (el) {
      el.focus();
      el.select();
    }
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number
  ) => {
    switch (e.key) {
      case 'ArrowRight':
        e.preventDefault();
        focusCell(rowIdx, colIdx + 1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        focusCell(rowIdx, colIdx - 1);
        break;
      case 'ArrowDown':
      case 'Enter':
        e.preventDefault();
        if (rowIdx + 1 < totalGridRows) {
          focusCell(rowIdx + 1, colIdx);
        } else if (colIdx + 1 < pubs.length) {
          focusCell(0, colIdx + 1);
        }
        break;
      case 'ArrowUp':
        e.preventDefault();
        focusCell(rowIdx - 1, colIdx);
        break;
      case 'Escape':
        (e.target as HTMLInputElement).blur();
        break;
    }
  };

  const handleAddEmployee = (nameToAdd: string) => {
    const trimmed = nameToAdd.trim();
    if (!trimmed) return;
    const created = addEmployeeByName(trimmed);
    if (created) {
      setNewEmployeeName('');
      setShowSuggestions(false);
      notify(`Saved "${created.name}" to Employees`, 'success');
    }
  };

  const handleRenameSubmit = (emp: Employee) => {
    const trimmed = editNameValue.trim();
    if (!trimmed) return;
    upsertEmployee({ ...emp, name: trimmed, updatedAt: new Date().toISOString() });
    setEditingEmpId(null);
    setEditNameValue('');
    notify(`Renamed employee to "${trimmed}"`, 'success');
  };

  const handleDeleteEmployee = (empId: string, label: string) => {
    if (!isOwner) return;
    if (!window.confirm(`Delete employee "${label}"?`)) return;
    deleteEmployee(empId);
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

  const handleSuppliedChange = (empId: string, pubId: string, raw: string) => {
    const key = `sup::${empId}::${pubId}`;
    const qty = raw === '' ? 0 : parseInt(raw, 10);
    if (raw !== '' && (Number.isNaN(qty) || qty < 0)) {
      setCellErrors((prev) => ({ ...prev, [key]: 'Whole number >= 0 required.' }));
      return;
    }
    const res = setEmployeeSupplyQty(selectedDate, empId, pubId, Number.isNaN(qty) ? 0 : qty);
    if (res.ok) {
      setCellErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        delete next[`ret::${empId}::${pubId}`];
        return next;
      });
    } else if (res.error) {
      setCellErrors((prev) => ({ ...prev, [key]: res.error! }));
      notify(res.error, 'warning');
    }
  };

  const handleReturnChange = (empId: string, pubId: string, raw: string) => {
    const key = `ret::${empId}::${pubId}`;
    setRetDrafts((prev) => ({ ...prev, [key]: raw }));
    const qty = raw.trim() === '' ? 0 : parseInt(raw, 10);
    if (raw.trim() !== '' && (!/^\d+$/.test(raw.trim()) || Number.isNaN(qty) || qty < 0)) {
      setCellErrors((prev) => ({ ...prev, [key]: 'Whole number >= 0 required.' }));
      return;
    }
    const res = setEmployeeReturnQty(selectedDate, empId, pubId, Number.isNaN(qty) ? 0 : qty);
    if (res.ok) {
      setCellErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    } else if (res.error) {
      setCellErrors((prev) => ({ ...prev, [key]: res.error! }));
      notify(res.error, 'warning');
    }
  };

  const handleReturnBlur = (empId: string, pubId: string) => {
    const key = `ret::${empId}::${pubId}`;
    setRetDrafts((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  return (
    <div>
      <PageHeader
        title={`${STRINGS.supply.title} — ${formatDateIN(selectedDate)}`}
        subtitle="Excel-style Employee matrix across all newspapers  •  Syncs Supplied to Purchase  •  Tracks Sales Amount & Pending Amount."
        actions={
          <>
            {employees.length > 0 && (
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

      {/* Search & Keyboard Hint */}
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--ink-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search employee or area..."
            className="w-60 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1.5 pl-9 pr-3 text-base text-[var(--ink-primary)]"
          />
        </div>
        <span className="text-xs font-medium text-[var(--ink-muted)]">
          Arrow keys &amp; Enter navigate • All 4 rows editable • Clear Pending cell to reset auto
        </span>
      </div>

      {/* Print Heading */}
      <div className="print-only mb-3">
        <h2 className="text-lg font-bold">
          {db.settings.agencyNameEn || STRINGS.appName} — {STRINGS.supply.title} (
          {formatDateIN(selectedDate)})
        </h2>
      </div>

      <Card className="print-surface overflow-hidden">
        {/* Top Add Bar: Strictly saves into Employees module (NEVER Customers) */}
        {isOwner && (
          <div className="no-print relative border-b border-[var(--border-ledger)] bg-[var(--accent-soft)]/70 p-3">
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                handleAddEmployee(newEmployeeName);
              }}
            >
              <div className="relative min-w-[240px] flex-1">
                <input
                  ref={addInputRef}
                  type="text"
                  value={newEmployeeName}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => window.setTimeout(() => setShowSuggestions(false), 150)}
                  onChange={(e) => {
                    setNewEmployeeName(e.target.value);
                    setShowSuggestions(true);
                  }}
                  placeholder="+ Add employee name (saves in Employees module)..."
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-base font-medium text-[var(--ink-primary)] focus:border-[var(--accent-primary)]"
                />
                {showSuggestions && inactiveEmployeeSuggestions.length > 0 && (
                  <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)]">
                    {inactiveEmployeeSuggestions.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleAddEmployee(name);
                        }}
                        className="block w-full cursor-pointer px-3.5 py-2 text-left text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--accent-soft)]"
                      >
                        {name} (reactivate)
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <Button type="submit" variant="primary" size="md">
                <Plus className="h-4 w-4" />
                {STRINGS.supply.addName}
              </Button>
            </form>
          </div>
        )}

        {employees.length === 0 ? (
          <EmptyState
            title="No employees added yet"
            description="Add your first employee above. Employees added here save strictly in the Employees module (never Customers)."
            actionLabel={isOwner ? '+ Add Employee' : undefined}
            onAction={isOwner ? () => addInputRef.current?.focus() : undefined}
          />
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full border-collapse text-base">
              <thead className="sticky top-0 z-20 border-b border-[var(--border-strong)] bg-[var(--bg-subtle)] text-sm font-bold text-[var(--ink-primary)]">
                <tr>
                  <th className="sticky left-0 z-30 min-w-[220px] border-r border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-3 text-left">
                    {STRINGS.supply.employeeCol}
                  </th>
                  <th className="min-w-[126px] border-r border-[var(--border-ledger)] px-2 py-3 text-center">
                    Row
                  </th>
                  {pubs.map((pub) => (
                    <th
                      key={pub.id}
                      className="min-w-[90px] border-r border-[var(--border-ledger)] px-2 py-2.5 text-center"
                    >
                      <div className="truncate font-bold">{pubLabel(pub)}</div>
                      <div className="tabular-nums mt-0.5 text-xs font-medium text-[var(--ink-muted)]">
                        ₹{((rateByPub.get(pub.id) ?? 0) / 100).toString()}
                      </div>
                    </th>
                  ))}
                  <th className="min-w-[118px] bg-[var(--bg-subtle)] px-3 py-3 text-right">
                    {STRINGS.total} / Net
                  </th>
                </tr>
              </thead>

              <tbody>
                {employees.map((emp, eIdx) => {
                  const supRowIdx = eIdx * 4;
                  const retRowIdx = eIdx * 4 + 1;
                  const amtRowIdx = eIdx * 4 + 2;
                  const pendRowIdx = eIdx * 4 + 3;

                  const empSupplied = pubs.reduce(
                    (s, pub) => s + (supplyMap.get(`${emp.id}::${pub.id}`) ?? 0),
                    0
                  );
                  const empReturns = pubs.reduce(
                    (s, pub) => s + (returnMap.get(`${emp.id}::${pub.id}`) ?? 0),
                    0
                  );
                  const empNet = empSupplied - empReturns;

                  let empActualSalesPaise = 0;
                  let empPrevPendingPaise = 0;
                  let empPendingPaise = 0;
                  for (const pub of pubs) {
                    const rowCmp = sheetByPub.get(pub.id)?.comparison.byEmployeeId[emp.id];
                    empActualSalesPaise += rowCmp?.actualSalesAmountPaise ?? 0;
                    empPrevPendingPaise += rowCmp?.prevPendingAmountPaise ?? 0;
                    empPendingPaise += rowCmp?.pendingAmountPaise ?? 0;
                  }

                  return (
                    <React.Fragment key={emp.id}>
                      {/* 1. Supplied Row */}
                      <tr className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--accent-soft)]/30">
                        <td
                          rowSpan={4}
                          className="sticky left-0 z-10 border-r border-[var(--border-ledger)] bg-[var(--bg-surface)] px-3 py-2 align-middle"
                        >
                          {editingEmpId === emp.id ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                autoFocus
                                value={editNameValue}
                                onChange={(e) => setEditNameValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleRenameSubmit(emp);
                                  if (e.key === 'Escape') setEditingEmpId(null);
                                }}
                                className="w-full rounded border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-2 py-1 text-sm font-semibold text-[var(--ink-primary)]"
                              />
                              <button
                                type="button"
                                onClick={() => handleRenameSubmit(emp)}
                                className="cursor-pointer rounded p-1 text-[var(--accent-in)] hover:bg-[var(--accent-in-soft)]"
                                aria-label="Save name"
                              >
                                <Check className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingEmpId(null)}
                                className="cursor-pointer rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
                                aria-label="Cancel rename"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          ) : (
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-base font-bold text-[var(--ink-primary)]">
                                  {emp.name}
                                </span>
                                {isOwner && (
                                  <div className="no-print flex shrink-0 items-center gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingEmpId(emp.id);
                                        setEditNameValue(emp.name);
                                      }}
                                      title="Rename"
                                      aria-label={`Rename ${emp.name}`}
                                      className="cursor-pointer rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-in)]"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteEmployee(emp.id, emp.name)}
                                      title="Delete"
                                      aria-label={`Delete ${emp.name}`}
                                      className="cursor-pointer rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--accent-due-soft)] hover:text-[var(--accent-due)]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                              {emp.area && (
                                <div className="text-xs text-[var(--ink-muted)]">{emp.area}</div>
                              )}
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                <Badge tone="in">Net: {formatQty(empNet)}</Badge>
                                {empPrevPendingPaise > 0 && (
                                  <Badge tone="amber">
                                    Prev: {formatINR(empPrevPendingPaise)}
                                  </Badge>
                                )}
                                <Badge tone={empPendingPaise > 0 ? 'due' : 'in'}>
                                  {empPendingPaise > 0
                                    ? `Pending: ${formatINR(empPendingPaise)}`
                                    : 'Settled'}
                                </Badge>
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="border-r border-[var(--border-ledger)] px-2 py-1.5 text-center text-xs font-bold uppercase tracking-wide text-[var(--accent-in)]">
                          {STRINGS.supply.suppliedCol}
                        </td>

                        {pubs.map((pub, cIdx) => {
                          const key = `sup::${emp.id}::${pub.id}`;
                          const val = supplyMap.get(`${emp.id}::${pub.id}`) ?? 0;
                          const hasErr = Boolean(cellErrors[key]);
                          return (
                            <td
                              key={pub.id}
                              className="border-r border-[var(--border-ledger)] p-1 text-center"
                            >
                              <input
                                ref={(el) => {
                                  cellRefs.current.set(key, el);
                                }}
                                type="number"
                                min={0}
                                step={1}
                                value={val === 0 ? '' : val}
                                placeholder="0"
                                aria-label={`${emp.name} ${pubLabel(pub)} supplied`}
                                onFocus={(e) => e.target.select()}
                                onKeyDown={(e) => handleCellKeyDown(e, supRowIdx, cIdx)}
                                onChange={(e) => handleSuppliedChange(emp.id, pub.id, e.target.value)}
                                className={`tabular-nums no-print w-full min-w-[66px] rounded-md border px-1.5 py-1.5 text-right text-base font-bold ${
                                  hasErr
                                    ? 'border-[var(--accent-due)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                                    : 'border-[var(--border-ledger)]/70 bg-[var(--bg-surface)] text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)]'
                                }`}
                              />
                              <span className="print-only tabular-nums text-xs">
                                {val > 0 ? formatQty(val) : ''}
                              </span>
                            </td>
                          );
                        })}

                        <td className="tabular-nums bg-[var(--bg-subtle)] px-3 py-1.5 text-right font-bold text-[var(--ink-primary)]">
                          {formatQty(empSupplied)}
                        </td>
                      </tr>

                      {/* 2. Return Row (ALWAYS editable across all newspapers) */}
                      <tr className="border-t border-dashed border-[var(--border-ledger)] bg-[var(--bg-app)]/70 hover:bg-[var(--accent-due-soft)]/40">
                        <td className="border-r border-[var(--border-ledger)] px-2 py-1 text-center text-xs font-semibold uppercase tracking-wide text-[var(--accent-due)]">
                          {STRINGS.supply.returnCol}
                        </td>

                        {pubs.map((pub, cIdx) => {
                          const key = `ret::${emp.id}::${pub.id}`;
                          const supVal = supplyMap.get(`${emp.id}::${pub.id}`) ?? 0;
                          const retVal = returnMap.get(`${emp.id}::${pub.id}`) ?? 0;
                          const display =
                            key in retDrafts
                              ? retDrafts[key]
                              : retVal === 0
                                ? ''
                                : String(retVal);
                          const hasErr = Boolean(cellErrors[key]);
                          return (
                            <td
                              key={pub.id}
                              className="border-r border-[var(--border-ledger)] p-1 text-center"
                            >
                              <input
                                ref={(el) => {
                                  cellRefs.current.set(key, el);
                                }}
                                type="number"
                                min={0}
                                max={supVal > 0 ? supVal : undefined}
                                step={1}
                                value={display}
                                placeholder="0"
                                title={
                                  hasErr
                                    ? cellErrors[key]
                                    : supVal === 0
                                      ? 'Enter Supplied first or edit return'
                                      : `Max ${supVal}`
                                }
                                aria-label={`${emp.name} ${pubLabel(pub)} return`}
                                onFocus={(e) => e.target.select()}
                                onBlur={() => handleReturnBlur(emp.id, pub.id)}
                                onKeyDown={(e) => handleCellKeyDown(e, retRowIdx, cIdx)}
                                onChange={(e) => handleReturnChange(emp.id, pub.id, e.target.value)}
                                className={`tabular-nums no-print w-full min-w-[66px] rounded-md border px-1.5 py-1 text-right text-sm font-semibold text-[var(--accent-due)] focus:border-[var(--accent-due)] focus:bg-[var(--accent-due-soft)] ${
                                  hasErr
                                    ? 'border-[var(--accent-due)] bg-[var(--accent-due-soft)]'
                                    : 'border-[var(--border-ledger)]/70 bg-[var(--bg-surface)]'
                                }`}
                              />
                              <span className="print-only tabular-nums text-xs text-[var(--accent-due)]">
                                {retVal > 0 ? formatQty(retVal) : ''}
                              </span>
                            </td>
                          );
                        })}

                        <td className="tabular-nums bg-[var(--bg-subtle)] px-3 py-1 text-right text-sm font-bold text-[var(--accent-due)]">
                          {empReturns > 0 ? `−${formatQty(empReturns)}` : '0'}
                        </td>
                      </tr>

                      {/* 3. Sales Amount Row (editable actual cash handed over in ₹) */}
                      <tr className="border-t border-dashed border-[var(--border-ledger)] bg-[var(--bg-surface)]">
                        <td className="border-r border-[var(--border-ledger)] px-2 py-1 text-center text-[11px] font-bold uppercase tracking-wide text-[var(--ink-primary)]">
                          Sales Amt (₹)
                        </td>

                        {pubs.map((pub, cIdx) => {
                          const amtKey = `amt::${emp.id}::${pub.id}`;
                          const rowCmp = sheetByPub.get(pub.id)?.comparison.byEmployeeId[emp.id];
                          const actualPaise = rowCmp?.actualSalesAmountPaise ?? 0;
                          const display =
                            amtKey in salesDrafts
                              ? salesDrafts[amtKey]
                              : actualPaise === 0
                                ? ''
                                : paiseToRupeesInput(actualPaise);
                          return (
                            <td
                              key={pub.id}
                              className="border-r border-[var(--border-ledger)] p-1 text-center"
                            >
                              <input
                                ref={(el) => {
                                  cellRefs.current.set(amtKey, el);
                                }}
                                type="number"
                                min={0}
                                step="0.01"
                                value={display}
                                placeholder="₹0"
                                aria-label={`${emp.name} ${pubLabel(pub)} sales amount`}
                                onFocus={(e) => e.target.select()}
                                onKeyDown={(e) => handleCellKeyDown(e, amtRowIdx, cIdx)}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setSalesDrafts((d) => ({ ...d, [amtKey]: raw }));
                                  setEmployeeActualSales(
                                    selectedDate,
                                    emp.id,
                                    pub.id,
                                    rupeesToPaise(raw)
                                  );
                                }}
                                className="tabular-nums no-print w-full min-w-[66px] rounded-md border border-[var(--border-ledger)]/70 bg-[var(--bg-surface)] px-1.5 py-1 text-right text-sm font-bold text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)]"
                              />
                              <span className="print-only tabular-nums text-xs">
                                {actualPaise > 0 ? formatINR(actualPaise) : ''}
                              </span>
                            </td>
                          );
                        })}

                        <td className="tabular-nums bg-[var(--bg-subtle)] px-3 py-1 text-right text-sm font-bold text-[var(--ink-primary)]">
                          {formatINR(empActualSalesPaise)}
                        </td>
                      </tr>

                      {/* 4. Pending Amount Row (directly below Sales Amount — carries prior day pending forward!) */}
                      <tr className="border-t border-dotted border-[var(--border-ledger)] bg-[var(--status-due-bg)]/35">
                        <td className="border-r border-[var(--border-ledger)] px-2 py-1 text-center text-[11px] font-bold uppercase tracking-wide text-[var(--accent-due)]">
                          Pending Amt (₹)
                        </td>

                        {pubs.map((pub, cIdx) => {
                          const pendKey = `pend::${emp.id}::${pub.id}`;
                          const rowCmp = sheetByPub.get(pub.id)?.comparison.byEmployeeId[emp.id];
                          const prevPendingPaise = rowCmp?.prevPendingAmountPaise ?? 0;
                          const expectedPaise = rowCmp?.fixedSalesAmountPaise ?? 0;
                          const actualPaise = rowCmp?.actualSalesAmountPaise ?? 0;
                          const hasManualOverride = rowCmp?.isPendingEdited ?? false;
                          const effectivePendingPaise = rowCmp?.pendingAmountPaise ?? 0;
                          const display =
                            pendKey in pendingDrafts
                              ? pendingDrafts[pendKey]
                              : effectivePendingPaise === 0
                                ? ''
                                : paiseToRupeesInput(effectivePendingPaise);

                          return (
                            <td
                              key={pub.id}
                              className="border-r border-[var(--border-ledger)] p-1 text-center"
                            >
                              <input
                                ref={(el) => {
                                  cellRefs.current.set(pendKey, el);
                                }}
                                type="number"
                                min={0}
                                step="0.01"
                                value={display}
                                placeholder="₹0"
                                title={
                                  hasManualOverride
                                    ? 'Manual Pending Amount (clear to auto-calculate Prev + Expected − Sales)'
                                    : `Prev ${formatINR(prevPendingPaise)} + Expected ${formatINR(expectedPaise)} − Sales ${formatINR(actualPaise)}`
                                }
                                aria-label={`${emp.name} ${pubLabel(pub)} pending amount`}
                                onFocus={(e) => e.target.select()}
                                onBlur={() =>
                                  setPendingDrafts((d) => {
                                    if (!(pendKey in d)) return d;
                                    const next = { ...d };
                                    delete next[pendKey];
                                    return next;
                                  })
                                }
                                onKeyDown={(e) => handleCellKeyDown(e, pendRowIdx, cIdx)}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setPendingDrafts((d) => ({ ...d, [pendKey]: raw }));
                                  setEmployeePendingAmount(
                                    selectedDate,
                                    emp.id,
                                    pub.id,
                                    raw.trim() === '' ? null : rupeesToPaise(raw)
                                  );
                                }}
                                className={`tabular-nums no-print w-full min-w-[66px] rounded-md border px-1.5 py-1 text-right text-sm font-bold ${
                                  hasManualOverride
                                    ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                                    : 'border-[var(--border-ledger)]/70 bg-[var(--bg-surface)] text-[var(--accent-due)]'
                                } focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)]`}
                              />
                              {prevPendingPaise > 0 && (
                                <div className="tabular-nums mt-0.5 text-right text-[10px] font-semibold text-[var(--ink-muted)]">
                                  Prev {formatINR(prevPendingPaise)}
                                </div>
                              )}
                              <span className="print-only tabular-nums text-xs text-[var(--accent-due)]">
                                {effectivePendingPaise > 0 ? formatINR(effectivePendingPaise) : ''}
                              </span>
                            </td>
                          );
                        })}

                        <td
                          className={`tabular-nums bg-[var(--status-due-bg)]/55 px-3 py-1 text-right text-sm font-bold ${
                            empPendingPaise > 0
                              ? 'text-[var(--accent-due)]'
                              : 'text-[var(--accent-in)]'
                          }`}
                        >
                          {formatINR(empPendingPaise)}
                        </td>
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>

              {/* Sticky Excel Totals Footer */}
              <tfoot className="sticky bottom-0 z-20 border-t-2 border-[var(--border-strong)] text-sm font-bold">
                <tr className="bg-[var(--status-paid-bg)] text-[var(--status-paid-ink)]">
                  <td
                    colSpan={2}
                    className="sticky left-0 z-30 border-r border-[var(--border-ledger)] bg-[var(--status-paid-bg)] px-3 py-2"
                  >
                    Supplied Total
                  </td>
                  {pubs.map((pub) => (
                    <td
                      key={pub.id}
                      className="tabular-nums border-r border-[var(--border-ledger)] px-2 py-2 text-right"
                    >
                      {formatQty(sheetByPub.get(pub.id)?.sheet.totalSuppliedQty ?? 0)}
                    </td>
                  ))}
                  <td className="tabular-nums px-3 py-2 text-right">
                    {formatQty(footerTotals.supplied)}
                  </td>
                </tr>

                <tr className="border-t border-[var(--border-ledger)] bg-[var(--status-due-bg)] text-[var(--status-due-ink)]">
                  <td
                    colSpan={2}
                    className="sticky left-0 z-30 border-r border-[var(--border-ledger)] bg-[var(--status-due-bg)] px-3 py-1.5"
                  >
                    Return Total
                  </td>
                  {pubs.map((pub) => (
                    <td
                      key={pub.id}
                      className="tabular-nums border-r border-[var(--border-ledger)] px-2 py-1.5 text-right"
                    >
                      {formatQty(sheetByPub.get(pub.id)?.sheet.totalReturnQty ?? 0)}
                    </td>
                  ))}
                  <td className="tabular-nums px-3 py-1.5 text-right">
                    {formatQty(footerTotals.returns)}
                  </td>
                </tr>

                <tr className="border-t border-[var(--border-ledger)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]">
                  <td
                    colSpan={2}
                    className="sticky left-0 z-30 border-r border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-1.5"
                  >
                    Net Supplied / Balance
                  </td>
                  {pubs.map((pub) => (
                    <td
                      key={pub.id}
                      className="tabular-nums border-r border-[var(--border-ledger)] px-2 py-1.5 text-right"
                    >
                      {formatQty(sheetByPub.get(pub.id)?.sheet.netSuppliedBalanceQty ?? 0)}
                    </td>
                  ))}
                  <td className="tabular-nums px-3 py-1.5 text-right text-[var(--status-paid-ink)]">
                    {formatQty(footerTotals.net)}
                  </td>
                </tr>

                <tr className="border-t border-[var(--border-ledger)] bg-[var(--bg-surface)] text-[var(--ink-primary)]">
                  <td
                    colSpan={2}
                    className="sticky left-0 z-30 border-r border-[var(--border-ledger)] bg-[var(--bg-surface)] px-3 py-1.5"
                  >
                    Sales Amount
                  </td>
                  {pubs.map((pub) => (
                    <td
                      key={pub.id}
                      className="tabular-nums border-r border-[var(--border-ledger)] px-2 py-1.5 text-right"
                    >
                      {formatINR(sheetByPub.get(pub.id)?.comparison.totalActualSalesPaise ?? 0)}
                    </td>
                  ))}
                  <td className="tabular-nums px-3 py-1.5 text-right">
                    {formatINR(footerTotals.actualSalesPaise)}
                  </td>
                </tr>

                <tr className="border-t border-[var(--border-ledger)] bg-[var(--status-due-bg)] text-[var(--status-due-ink)]">
                  <td
                    colSpan={2}
                    className="sticky left-0 z-30 border-r border-[var(--border-ledger)] bg-[var(--status-due-bg)] px-3 py-2"
                  >
                    Pending Amount
                    {footerTotals.prevPendingAmountPaise > 0 && (
                      <div className="text-[11px] font-medium">
                        (Incl. Prev Day: {formatINR(footerTotals.prevPendingAmountPaise)})
                      </div>
                    )}
                  </td>
                  {pubs.map((pub) => (
                    <td
                      key={pub.id}
                      className="tabular-nums border-r border-[var(--border-ledger)] px-2 py-2 text-right"
                    >
                      {formatINR(sheetByPub.get(pub.id)?.comparison.totalPendingAmountPaise ?? 0)}
                    </td>
                  ))}
                  <td className="tabular-nums px-3 py-2 text-right">
                    {formatINR(footerTotals.pendingAmountPaise)}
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
