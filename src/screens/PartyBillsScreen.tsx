import React, { useMemo, useState } from 'react';
import {
  CalendarX2,
  CheckCircle2,
  FilePlus2,
  IndianRupee,
  Printer,
  Search,
} from 'lucide-react';
import {
  computeMonthlyCustomerBill,
  formatDateIN,
  getDaysInMonth,
  isDeliverySkipped,
  resolveAssignedEmployee,
} from '../domain/calculations';
import {
  formatINR,
  formatQty,
  paiseToRupeesInput,
  rupeesToPaise,
} from '../domain/money';
import type { PaymentMode, PrinterMode } from '../domain/types';
import { STRINGS, partyLabel, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { printWithMode } from '../utils/export';
import { Badge, Button, Card, EmptyState, PageHeader, StatCard } from '../components/ui';

export const PartyBillsScreen: React.FC = () => {
  const {
    db,
    selectedDate,
    generateAllMonthlyBills,
    generateCustomerMonthlyBill,
    updateMonthlyBillServiceCharge,
    markMonthlyBillPaid,
    recordMonthlyBillPayment,
    toggleCustomerDaySkip,
    toggleCustomerPaperSkip,
    notify,
  } = useApp();

  const [monthISO, setMonthISO] = useState(selectedDate.slice(0, 7));
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'PENDING' | 'PAID' | 'ROLLED_OVER'>('all');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [previewMode, setPreviewMode] = useState<PrinterMode>(db.settings.printerMode);

  // Payment input for selected customer bill
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('cash');
  const [payNote, setPayNote] = useState('');

  const daysInMonth = useMemo(() => getDaysInMonth(monthISO), [monthISO]);

  // Strictly Customers (`Party` records only — Employees are NEVER included)
  const customers = useMemo(
    () =>
      [...db.parties]
        .filter((p) => !p.deletedAt && p.active && (!p.isHome || db.settings.billIndividualHouseCustomers))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.nameEn.localeCompare(b.nameEn)),
    [db.parties, db.settings.billIndividualHouseCustomers]
  );

  const generatedBillsForMonth = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (db.monthlyBills ?? [])
      .filter((b) => !b.deletedAt && b.monthISO === monthISO)
      .filter((b) => {
        if (statusFilter !== 'all' && b.status !== statusFilter) return false;
        if (q) {
          return (
            b.customerName.toLowerCase().includes(q) ||
            b.location.toLowerCase().includes(q) ||
            (b.assignedEmployeeName ?? '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.customerName.localeCompare(b.customerName));
  }, [db.monthlyBills, monthISO, search, statusFilter]);

  const monthSummary = useMemo(() => {
    const allMonthBills = (db.monthlyBills ?? []).filter(
      (b) => !b.deletedAt && b.monthISO === monthISO
    );
    return {
      totalCount: allMonthBills.length,
      pendingCount: allMonthBills.filter((b) => b.status === 'PENDING').length,
      paidCount: allMonthBills.filter((b) => b.status === 'PAID').length,
      rolledOverCount: allMonthBills.filter((b) => b.status === 'ROLLED_OVER').length,
      totalCurrentChargePaise: allMonthBills.reduce((s, b) => s + b.currentMonthChargePaise, 0),
      totalCarryOverPaise: allMonthBills.reduce((s, b) => s + b.previousUnpaidCarryOverPaise, 0),
      totalCollectedPaise: allMonthBills.reduce((s, b) => s + b.paidAmountPaise, 0),
      totalBalanceDuePaise: allMonthBills
        .filter((b) => b.status !== 'ROLLED_OVER')
        .reduce((s, b) => s + Math.max(0, b.balanceDuePaise), 0),
    };
  }, [db.monthlyBills, monthISO]);

  const activeCustomer =
    customers.find((c) => c.id === selectedCustomerId) ?? customers[0] ?? null;

  const activePersistedBill = useMemo(
    () =>
      activeCustomer
        ? (db.monthlyBills ?? []).find(
            (b) => b.monthISO === monthISO && b.customerId === activeCustomer.id && !b.deletedAt
          ) ?? null
        : null,
    [activeCustomer, db.monthlyBills, monthISO]
  );

  const activeComputedBill = useMemo(
    () => (activeCustomer ? computeMonthlyCustomerBill(activeCustomer, monthISO, db) : null),
    [activeCustomer, db, monthISO]
  );

  const handleBulkGenerateBills = () => {
    const { createdCount, rolledOverCount } = generateAllMonthlyBills(monthISO);
    notify(
      `Generated ${createdCount} new PENDING bill(s) for ${monthISO}` +
        (rolledOverCount > 0 ? ` • ${rolledOverCount} previous unpaid bill(s) rolled over` : ''),
      'success'
    );
  };

  const handlePartialPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePersistedBill) {
      notify('Generate the monthly bill first before recording a bill settlement.', 'warning');
      return;
    }
    const paise = rupeesToPaise(payAmount);
    if (paise <= 0) {
      notify('Enter a valid payment amount.', 'warning');
      return;
    }
    if (
      recordMonthlyBillPayment({
        billId: activePersistedBill.id,
        amountPaise: paise,
        mode: payMode,
        date: selectedDate,
        note: payNote,
      })
    ) {
      setPayAmount('');
      setPayNote('');
      notify('Payment applied to monthly bill & employee summary', 'success');
    }
  };

  const handlePrint = (mode: PrinterMode) => {
    setPreviewMode(mode);
    window.setTimeout(() => printWithMode(mode), 60);
  };

  return (
    <div>
      <PageHeader
        title={`${STRINGS.bills.title} — ${monthISO} (${daysInMonth} days)`}
        subtitle="Customer-only monthly billing • Manual bulk Generate Bills • Editable Service Charge • Paid -> Employee collection sync & unpaid rollover."
        actions={
          <>
            <input
              type="month"
              value={monthISO}
              aria-label="Billing Month"
              onChange={(e) => e.target.value && setMonthISO(e.target.value)}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-semibold text-[var(--ink-primary)]"
            />
            <Button variant="primary" size="sm" onClick={handleBulkGenerateBills}>
              <FilePlus2 className="h-4 w-4" />
              Generate Bills ({monthISO})
            </Button>
            {activeCustomer && (
              <>
                <Button variant="secondary" size="sm" onClick={() => handlePrint('a4')}>
                  <Printer className="h-4 w-4" />
                  {STRINGS.printA4}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => handlePrint('thermal80')}>
                  <Printer className="h-4 w-4" />
                  {STRINGS.printThermal}
                </Button>
              </>
            )}
          </>
        }
      />

      {/* Monthly Overview KPI Cards */}
      <div className="no-print mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Generated Bills"
          value={formatQty(monthSummary.totalCount)}
          hint={`${monthSummary.pendingCount} Pending • ${monthSummary.paidCount} Paid`}
          tone="primary"
        />
        <StatCard
          label="Current Month Charges"
          value={formatINR(monthSummary.totalCurrentChargePaise)}
          hint={`Prev Unpaid Carry-Over: ${formatINR(monthSummary.totalCarryOverPaise)}`}
          tone="default"
        />
        <StatCard
          label="Collected on Bills"
          value={formatINR(monthSummary.totalCollectedPaise)}
          tone="in"
          icon={<IndianRupee className="h-4 w-4" />}
        />
        <StatCard
          label="Outstanding Balance"
          value={formatINR(monthSummary.totalBalanceDuePaise)}
          tone={monthSummary.totalBalanceDuePaise > 0 ? 'due' : 'in'}
        />
      </div>

      {/* Generated Monthly Bills Ledger Table */}
      <Card className="no-print mb-5 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer, location, or employee..."
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] py-1.5 pl-9 pr-3 text-sm"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'PENDING' | 'PAID' | 'ROLLED_OVER')
            }
            aria-label="Filter bill status"
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-sm font-semibold"
          >
            <option value="all">All Statuses</option>
            <option value="PENDING">PENDING</option>
            <option value="PAID">PAID</option>
            <option value="ROLLED_OVER">ROLLED OVER</option>
          </select>
        </div>

        {generatedBillsForMonth.length === 0 ? (
          <EmptyState
            title={`No bills generated yet for ${monthISO}`}
            description={`Click "Generate Bills (${monthISO})" above on the 1st of the month (or use View Customers under an Employee) to create PENDING bills across all ${daysInMonth} calendar days.`}
            actionLabel={`Generate Bills (${monthISO})`}
            onAction={handleBulkGenerateBills}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-[var(--border-strong)] bg-[var(--bg-app)] font-bold text-[var(--ink-secondary)]">
                <tr>
                  <th className="px-4 py-2.5 text-left">Customer</th>
                  <th className="px-3 py-2.5 text-left">Employee</th>
                  <th className="px-3 py-2.5 text-right">Paper Total ({daysInMonth}d)</th>
                  <th className="w-32 px-3 py-2.5 text-right">Service Charge (₹)</th>
                  <th className="px-3 py-2.5 text-right">Month Charge</th>
                  <th className="px-3 py-2.5 text-right">Prev Unpaid</th>
                  <th className="px-3 py-2.5 text-right">Total Due</th>
                  <th className="px-3 py-2.5 text-right">Balance Due</th>
                  <th className="px-3 py-2.5 text-center">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                {generatedBillsForMonth.map((b) => {
                  const isSelected = activeCustomer?.id === b.customerId;
                  const statusTone =
                    b.status === 'PAID'
                      ? 'in'
                      : b.status === 'ROLLED_OVER'
                        ? 'amber'
                        : 'due';
                  return (
                    <tr
                      key={b.id}
                      onClick={() => setSelectedCustomerId(b.customerId)}
                      className={`cursor-pointer transition ${
                        isSelected ? 'bg-[var(--accent-soft)]/70' : 'hover:bg-[var(--bg-app)]'
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-[var(--ink-primary)]">
                          {b.customerName}
                        </div>
                        <div className="text-xs text-[var(--ink-muted)]">
                          {b.location || '—'} • <span className="capitalize">{b.billingType}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-[var(--ink-secondary)]">
                        {b.assignedEmployeeName || 'Unassigned'}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-right">
                        {formatINR(b.paperTotalPaise)}
                      </td>
                      <td
                        className="px-3 py-1.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="number"
                          min={0}
                          step="1"
                          disabled={b.status === 'ROLLED_OVER'}
                          value={
                            b.serviceChargePaise === 0
                              ? '0'
                              : paiseToRupeesInput(b.serviceChargePaise)
                          }
                          aria-label={`${b.customerName} service charge`}
                          onChange={(e) =>
                            updateMonthlyBillServiceCharge(
                              b.id,
                              rupeesToPaise(e.target.value)
                            )
                          }
                          className="tabular-nums w-24 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 text-right text-sm font-bold disabled:opacity-50"
                        />
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-right font-semibold">
                        {formatINR(b.currentMonthChargePaise)}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-right">
                        <div>{formatINR(b.previousUnpaidCarryOverPaise)}</div>
                        {b.previousUnpaidCarryOverPaise > 0 && b.rolledOverFromMonth && (
                          <div className="text-[11px] font-semibold text-[var(--accent-due)]">
                            {b.rolledOverFromMonth} Unpaid
                          </div>
                        )}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-right font-bold">
                        {formatINR(b.totalAmountDuePaise)}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--accent-due)]">
                        {formatINR(b.balanceDuePaise)}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <Badge tone={statusTone}>{b.status}</Badge>
                      </td>
                      <td
                        className="px-4 py-2.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {b.status === 'PENDING' && (
                          <Button
                            size="sm"
                            variant="in"
                            onClick={() => {
                              if (markMonthlyBillPaid(b.id, { date: selectedDate })) {
                                notify(
                                  `Marked ${b.customerName} (${monthISO}) as Paid — synced to employee summary.`,
                                  'success'
                                );
                              }
                            }}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Mark Paid
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Customer Detail: Non-Delivery Skip Toggles + A4/80mm Print Preview + Settlement */}
      {activeCustomer && activeComputedBill && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Customer Selector & Non-Delivery Skips */}
          <Card className="no-print space-y-4 p-4 lg:col-span-5">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-[var(--ink-secondary)]">
                Inspect Customer ({customers.length} active customers)
              </label>
              <select
                value={activeCustomer.id}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-semibold"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {partyLabel(c)} {c.area ? `(${c.area})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-subtle)] p-3 text-sm">
              <div>
                <div className="font-bold text-[var(--ink-primary)]">{partyLabel(activeCustomer)}</div>
                <div className="text-xs text-[var(--ink-secondary)]">
                  Employee:{' '}
                  <strong>
                    {resolveAssignedEmployee(activeCustomer, db.employees)?.name ?? 'Unassigned'}
                  </strong>{' '}
                  • Billing: <strong className="capitalize">{activeCustomer.billingType ?? 'monthly'}</strong>
                </div>
              </div>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  const bill = generateCustomerMonthlyBill(monthISO, activeCustomer.id);
                  if (bill) notify(`Updated bill for ${bill.customerName}`, 'success');
                }}
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                {activePersistedBill ? 'Refresh Bill' : 'Generate Bill'}
              </Button>
            </div>

            {/* Whole-Day Non-Delivery Skips */}
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[var(--ink-secondary)]">
                <CalendarX2 className="h-3.5 w-3.5 text-[var(--accent-due)]" />
                Non-Delivery Skip Days ({monthISO} — Customer × Day)
              </div>
              <div className="grid grid-cols-7 gap-1">
                {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
                  const dateISO = `${monthISO}-${String(day).padStart(2, '0')}`;
                  const { skippedAll } = isDeliverySkipped(
                    db.skippedDeliveries ?? [],
                    activeCustomer.id,
                    dateISO
                  );
                  return (
                    <button
                      key={dateISO}
                      type="button"
                      onClick={() => toggleCustomerDaySkip(dateISO, activeCustomer.id)}
                      className={`tabular-nums cursor-pointer rounded border py-1 text-xs font-bold transition ${
                        skippedAll
                          ? 'border-[var(--accent-due)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                          : 'border-[var(--border-ledger)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Individual Paper Skip for Selected Date */}
            {activeComputedBill.lines.length > 0 && (
              <div>
                <div className="mb-1.5 text-xs font-bold text-[var(--ink-secondary)]">
                  Paper Skips on {formatDateIN(selectedDate)} (Customer × Paper × Day)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(activeCustomer.defaultQty ?? {})
                    .filter(([, q]) => q > 0)
                    .map(([pubId]) => {
                      const pub = db.publications.find((p) => p.id === pubId);
                      const { skippedAll, skippedPaper } = isDeliverySkipped(
                        db.skippedDeliveries ?? [],
                        activeCustomer.id,
                        selectedDate,
                        pubId
                      );
                      return (
                        <button
                          key={pubId}
                          type="button"
                          disabled={skippedAll}
                          onClick={() =>
                            toggleCustomerPaperSkip(selectedDate, activeCustomer.id, pubId)
                          }
                          className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-semibold ${
                            skippedPaper || skippedAll
                              ? 'border-[var(--accent-due)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                              : 'border-[var(--border-ledger)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                          }`}
                        >
                          {pub ? pubLabel(pub) : pubId}
                          {skippedPaper ? ' (Skipped)' : ''}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Partial Payment Entry */}
            {activePersistedBill && activePersistedBill.status === 'PENDING' && (
              <form
                onSubmit={handlePartialPayment}
                className="space-y-2 border-t border-[var(--border-ledger)] pt-3"
              >
                <div className="text-xs font-bold text-[var(--ink-secondary)]">
                  Record Partial / Full Payment
                </div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Amount ₹"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="tabular-nums flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-right text-sm font-bold"
                  />
                  <select
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value as PaymentMode)}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs font-semibold"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank">Bank</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Note"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    className="flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs"
                  />
                  <Button type="submit" size="sm" variant="in">
                    Apply Payment
                  </Button>
                </div>
              </form>
            )}
          </Card>

          {/* A4 / 80mm Print Preview Card */}
          <div className="lg:col-span-7">
            {(() => {
              const paperTotal =
                activePersistedBill?.paperTotalPaise ?? activeComputedBill.netBillPaise;
              const serviceCharge = activePersistedBill?.serviceChargePaise ?? 0;
              const currentCharge = paperTotal + serviceCharge;
              const prevCarry =
                activePersistedBill?.previousUnpaidCarryOverPaise ??
                activeComputedBill.previousBalancePaise;
              const totalDue = currentCharge + prevCarry;
              const paid =
                activePersistedBill?.paidAmountPaise ?? activeComputedBill.paidPaise;
              const balanceDue = totalDue - paid;

              if (previewMode === 'thermal80') {
                return (
                  <div className="print-surface thermal-preview-box thermal-receipt">
                    <div className="border-b border-dashed border-[var(--border-strong)] pb-2 text-center">
                      <div className="text-sm font-bold">
                        {db.settings.agencyNameEn || STRINGS.appName}
                      </div>
                      <div className="text-[11px]">{partyLabel(activeCustomer)}</div>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        Monthly Bill • {monthISO} ({daysInMonth} days)
                      </div>
                    </div>
                    <table className="my-2 w-full text-[11px]">
                      <thead>
                        <tr className="border-b border-dashed border-[var(--border-strong)]">
                          <th className="py-1 text-left">Paper</th>
                          <th className="py-1 text-right">Days×Qty</th>
                          <th className="py-1 text-right">Net</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeComputedBill.lines.map((l) => (
                          <tr key={`${l.publication.id}-${l.ratePaise}`}>
                            <td className="py-0.5">{pubLabel(l.publication)}</td>
                            <td className="tabular-nums py-0.5 text-right">
                              {l.billedDays}×{l.dailyQty}
                            </td>
                            <td className="tabular-nums py-0.5 text-right">
                              {formatINR(l.netPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="space-y-1 border-t border-dashed border-[var(--border-strong)] pt-2 text-[11.5px]">
                      <div className="flex justify-between">
                        <span>Paper Total</span>
                        <span className="tabular-nums">{formatINR(paperTotal)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Service Charge</span>
                        <span className="tabular-nums">{formatINR(serviceCharge)}</span>
                      </div>
                      <div className="flex justify-between font-semibold">
                        <span>Current Month Charge</span>
                        <span className="tabular-nums">{formatINR(currentCharge)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Previous Unpaid</span>
                        <span className="tabular-nums">{formatINR(prevCarry)}</span>
                      </div>
                      <div className="flex justify-between font-bold">
                        <span>Total Due</span>
                        <span className="tabular-nums">{formatINR(totalDue)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Paid</span>
                        <span className="tabular-nums">−{formatINR(paid)}</span>
                      </div>
                      <div className="flex justify-between border-t border-[var(--ink-primary)] pt-1 text-sm font-bold">
                        <span>Balance Due</span>
                        <span className="tabular-nums">{formatINR(balanceDue)}</span>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <Card className="print-surface overflow-hidden">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-5 py-4">
                    <div>
                      <div className="text-lg font-bold text-[var(--ink-primary)]">
                        {partyLabel(activeCustomer)}
                      </div>
                      <div className="text-xs text-[var(--ink-secondary)]">
                        {db.settings.agencyNameEn || STRINGS.appName} • {monthISO} ({daysInMonth} days)
                        {activePersistedBill?.rolledOverFromMonth &&
                          prevCarry > 0 &&
                          ` • ${activePersistedBill.rolledOverFromMonth} Unpaid`}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs font-semibold text-[var(--ink-muted)]">Balance Due</div>
                      <div
                        className={`tabular-nums text-2xl font-bold ${
                          balanceDue > 0
                            ? 'text-[var(--status-due-ink)]'
                            : 'text-[var(--status-paid-ink)]'
                        }`}
                      >
                        {formatINR(balanceDue)}
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="border-b border-[var(--border-ledger)] bg-[var(--bg-app)] text-xs font-bold text-[var(--ink-secondary)]">
                        <tr>
                          <th className="px-4 py-2 text-left">Newspaper</th>
                          <th className="px-3 py-2 text-right">Qty / Day</th>
                          <th className="px-3 py-2 text-right">Billed Days</th>
                          <th className="px-3 py-2 text-right">Rate</th>
                          <th className="px-4 py-2 text-right">Net</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-ledger)]">
                        {activeComputedBill.lines.map((l) => (
                          <tr key={`${l.publication.id}-${l.ratePaise}`}>
                            <td className="px-4 py-2 font-semibold">{pubLabel(l.publication)}</td>
                            <td className="tabular-nums px-3 py-2 text-right">{l.dailyQty}</td>
                            <td className="tabular-nums px-3 py-2 text-right">{l.billedDays}</td>
                            <td className="tabular-nums px-3 py-2 text-right">
                              {formatINR(l.ratePaise)}
                            </td>
                            <td className="tabular-nums px-4 py-2 text-right font-semibold">
                              {formatINR(l.netPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="space-y-2 border-t-2 border-[var(--border-strong)] bg-[var(--bg-app)] p-5 text-sm">
                    <div className="flex justify-between">
                      <span className="text-[var(--ink-secondary)]">Paper Total</span>
                      <span className="tabular-nums font-semibold">{formatINR(paperTotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--ink-secondary)]">Service Charge</span>
                      <span className="tabular-nums font-semibold">{formatINR(serviceCharge)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-[var(--ink-primary)]">
                      <span>Current Month Charge</span>
                      <span className="tabular-nums">{formatINR(currentCharge)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--ink-secondary)]">
                        Previous Unpaid Carry-Over
                      </span>
                      <span className="tabular-nums font-semibold">{formatINR(prevCarry)}</span>
                    </div>
                    <div className="flex justify-between font-bold">
                      <span>Total Amount Due</span>
                      <span className="tabular-nums">{formatINR(totalDue)}</span>
                    </div>
                    <div className="flex justify-between text-[var(--status-paid-ink)]">
                      <span>Paid Amount</span>
                      <span className="tabular-nums font-bold">−{formatINR(paid)}</span>
                    </div>
                    <div className="flex justify-between border-t border-[var(--border-strong)] pt-2 text-base font-bold text-[var(--status-due-ink)]">
                      <span>Balance Due</span>
                      <span className="tabular-nums">{formatINR(balanceDue)}</span>
                    </div>
                  </div>
                </Card>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
