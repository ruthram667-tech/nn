import React, { useMemo, useState } from 'react';
import { CalendarOff, IndianRupee, Pencil, Plus, Printer, Search, Trash2, X } from 'lucide-react';
import {
  computeAllMonthlyCustomerBills,
  computeAllPartyBillsForDate,
  computeMonthlyCustomerBill,
  computePartyBill,
  formatDateIN,
  resolveRateRule,
} from '../domain/calculations';
import {
  bpsToPercentLabel,
  formatINR,
  formatQty,
  lineTotalPaise,
  paiseToRupeesInput,
  percentToBps,
  rupeesToPaise,
} from '../domain/money';
import type { PaymentEntry, PrinterMode } from '../domain/types';
import { STRINGS, partyLabel, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { printWithMode } from '../utils/export';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';

type BillViewMode = 'monthly' | 'daily';

const SIDEBAR_LIMIT = 50;

function formatMonthLabel(monthISO: string): string {
  const [y, m] = monthISO.split('-').map((n) => parseInt(n, 10));
  if (!y || !m) return monthISO;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export const PartyBillsScreen: React.FC = () => {
  const {
    db,
    isOwner,
    selectedDate,
    addPayment,
    updatePayment,
    deletePayment,
    setSupplyQty,
    setReturnQty,
    upsertParty,
    upsertRateRule,
    toggleCustomerDaySkip,
    toggleCustomerPaperSkip,
    createQuickSupplyBill,
    notify,
  } = useApp();

  const [viewMode, setViewMode] = useState<BillViewMode>('monthly');
  const [monthISO, setMonthISO] = useState<string>(() => selectedDate.slice(0, 7));
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState<string>('');
  const [previewMode, setPreviewMode] = useState<PrinterMode>(db.settings.printerMode);
  const [payDate, setPayDate] = useState<string>(selectedDate);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<PaymentEntry['mode']>('cash');
  const [payNote, setPayNote] = useState('');
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [showAllPubLines, setShowAllPubLines] = useState(false);

  // Per-paper skip customization day picker (YYYY-MM-DD inside monthISO)
  const [customizeSkipDay, setCustomizeSkipDay] = useState<string>('');

  // Quick "+ Add" Daily Supply Bill modal state
  const [showAddBill, setShowAddBill] = useState(false);
  const [quickCustomerName, setQuickCustomerName] = useState('');
  const [checkedPubs, setCheckedPubs] = useState<Record<string, boolean>>({});
  const [quickQty, setQuickQty] = useState<Record<string, string>>({});

  const pubs = useMemo(
    () => [...db.publications].filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [db.publications]
  );

  // Strictly Customers (`Party` records) only — Employees never appear anywhere in Billing!
  const billableCustomers = useMemo(
    () =>
      [...db.parties]
        .filter((p) => p.active && (!p.isHome || db.settings.billIndividualHouseCustomers))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.nameEn.localeCompare(b.nameEn)),
    [db.parties, db.settings.billIndividualHouseCustomers]
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return billableCustomers;
    return billableCustomers.filter(
      (p) =>
        p.nameEn.toLowerCase().includes(q) ||
        p.nameTa.toLowerCase().includes(q) ||
        p.area.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q)
    );
  }, [billableCustomers, customerSearch]);

  const visibleSidebarCustomers = useMemo(
    () => filteredCustomers.slice(0, SIDEBAR_LIMIT),
    [filteredCustomers]
  );

  const activeParty =
    billableCustomers.find((p) => p.id === selectedPartyId) ??
    filteredCustomers[0] ??
    billableCustomers[0];

  const monthlyBill = useMemo(
    () => (activeParty ? computeMonthlyCustomerBill(activeParty, monthISO, db) : null),
    [activeParty, monthISO, db]
  );

  const dailyBill = useMemo(
    () => (activeParty ? computePartyBill(activeParty, selectedDate, db) : null),
    [activeParty, selectedDate, db]
  );

  const sidebarMonthlyMap = useMemo(() => {
    if (viewMode !== 'monthly') return null;
    // Compute only for visible sidebar rows so 2,000 customers remain instant
    const map = new Map<string, { netPaise: number; paidPaise: number; closingPaise: number }>();
    for (const c of visibleSidebarCustomers) {
      const b = computeMonthlyCustomerBill(c, monthISO, db);
      map.set(c.id, {
        netPaise: b.netBillPaise,
        paidPaise: b.paidPaise,
        closingPaise: b.closingBalancePaise,
      });
    }
    return map;
  }, [db, monthISO, viewMode, visibleSidebarCustomers]);

  const sidebarDailyMap = useMemo(() => {
    if (viewMode !== 'daily') return null;
    const all = computeAllPartyBillsForDate(selectedDate, db);
    return new Map(
      all.map((b) => [
        b.party.id,
        { netPaise: b.netPaise, paidPaise: b.paidPaise, closingPaise: b.newBalancePaise },
      ])
    );
  }, [db, selectedDate, viewMode]);

  const allMonthlySummary = useMemo(() => {
    if (viewMode !== 'monthly') return null;
    // Quick aggregate count for header (avoids recomputing if searching)
    return computeAllMonthlyCustomerBills(monthISO, db).length;
  }, [db, monthISO, viewMode]);

  const assignedPubsForActive = useMemo(() => {
    if (!activeParty) return [];
    return pubs.filter((pub) => (activeParty.defaultQty?.[pub.id] ?? 0) > 0);
  }, [activeParty, pubs]);

  const activeCustomizeDate = useMemo(() => {
    if (customizeSkipDay && customizeSkipDay.startsWith(`${monthISO}-`)) return customizeSkipDay;
    return `${monthISO}-01`;
  }, [customizeSkipDay, monthISO]);

  const quickBillEstimatePaise = useMemo(() => {
    return pubs.reduce((sum, pub) => {
      if (!checkedPubs[pub.id]) return sum;
      const qty = parseInt(quickQty[pub.id] ?? '', 10) || 0;
      const { rule } = resolveRateRule(pub.id, selectedDate, db.rateRules);
      return sum + lineTotalPaise(qty, rule?.ratePaise ?? 0);
    }, 0);
  }, [pubs, checkedPubs, quickQty, selectedDate, db.rateRules]);

  const handleCreateQuickBill = (e: React.FormEvent) => {
    e.preventDefault();
    const name = quickCustomerName.trim();
    if (!name) {
      notify('Enter a customer name.', 'warning');
      return;
    }
    const items = pubs
      .filter((pub) => checkedPubs[pub.id])
      .map((pub) => ({
        publicationId: pub.id,
        quantity: parseInt(quickQty[pub.id] ?? '', 10) || 0,
      }))
      .filter((i) => i.quantity > 0);

    if (items.length === 0) {
      notify('Tick at least one newspaper and enter quantity.', 'warning');
      return;
    }

    const partyId = createQuickSupplyBill(selectedDate, name, items);
    if (partyId) {
      setSelectedPartyId(partyId);
      setViewMode('daily');
      setQuickCustomerName('');
      setCheckedPubs({});
      setQuickQty({});
      setShowAddBill(false);
      notify(`Bill generated for ${name}`, 'success');
    }
  };

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeParty) return;
    const paise = rupeesToPaise(payAmount);
    if (paise <= 0) {
      notify('Enter a valid amount.', 'warning');
      return;
    }
    const targetDate = viewMode === 'monthly' ? (payDate || `${monthISO}-01`) : selectedDate;
    if (editingPaymentId) {
      const existing = db.payments.find((p) => p.id === editingPaymentId);
      if (
        existing &&
        updatePayment({
          ...existing,
          date: targetDate,
          amountPaise: paise,
          mode: payMode,
          note: payNote.trim() || undefined,
        })
      ) {
        setEditingPaymentId(null);
        setPayAmount('');
        setPayNote('');
        notify('Payment updated', 'success');
      }
      return;
    }
    if (
      addPayment({
        date: targetDate,
        partyId: activeParty.id,
        amountPaise: paise,
        mode: payMode,
        note: payNote.trim() || undefined,
      })
    ) {
      setPayAmount('');
      setPayNote('');
      notify('Payment recorded', 'success');
    }
  };

  const handlePrint = (mode: PrinterMode) => {
    setPreviewMode(mode);
    window.setTimeout(() => printWithMode(mode), 60);
  };

  const handlePaperSkipClick = (date: string, pubId: string) => {
    if (!activeParty) return;
    const res = toggleCustomerPaperSkip(date, activeParty.id, pubId);
    if (!res.ok) notify(res.error ?? 'Could not toggle skip.', 'warning');
  };

  const hasActiveBill = viewMode === 'monthly' ? Boolean(monthlyBill) : Boolean(dailyBill);
  const currentPayments = viewMode === 'monthly' ? (monthlyBill?.payments ?? []) : (dailyBill?.payments ?? []);

  return (
    <div>
      <PageHeader
        title={
          viewMode === 'monthly'
            ? `${STRINGS.bills.title} — ${formatMonthLabel(monthISO)}`
            : `${STRINGS.bills.title} — ${formatDateIN(selectedDate)}`
        }
        subtitle="Customers only • Monthly billing with non-delivery skips, payments, extras, commission, A4 & 80mm print."
        actions={
          <>
            <div className="no-print flex rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('monthly')}
                className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-semibold ${
                  viewMode === 'monthly'
                    ? 'bg-[var(--accent-primary)] text-[var(--ink-on-accent)]'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                Monthly Bill
              </button>
              <button
                type="button"
                onClick={() => setViewMode('daily')}
                className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-semibold ${
                  viewMode === 'daily'
                    ? 'bg-[var(--accent-primary)] text-[var(--ink-on-accent)]'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                Daily Bill
              </button>
            </div>
            {viewMode === 'monthly' && (
              <input
                type="month"
                value={monthISO}
                onChange={(e) => {
                  if (e.target.value) {
                    setMonthISO(e.target.value);
                    setPayDate(`${e.target.value}-01`);
                  }
                }}
                aria-label="Billing month"
                className="no-print rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-sm font-semibold"
              />
            )}
            <Button variant="primary" size="sm" onClick={() => setShowAddBill(true)}>
              <Plus className="h-4 w-4" />
              {STRINGS.bills.addBill}
            </Button>
            {hasActiveBill && (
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

      {/* Quick "+ Add" Daily Supply Bill Modal (Customers only) */}
      {showAddBill && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 p-4 backdrop-blur-[1px]">
          <Card className="max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-ledger)] pb-3">
              <div>
                <h2 className="text-lg font-bold text-[var(--ink-primary)]">
                  Add Daily Customer Bill ({formatDateIN(selectedDate)})
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  Customers only • Rates load automatically for the selected date.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddBill(false)}
                className="cursor-pointer rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateQuickBill} className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-semibold text-[var(--ink-primary)]">
                  Customer Name
                </label>
                <input
                  type="text"
                  autoFocus
                  list="bill-customer-history"
                  value={quickCustomerName}
                  onChange={(e) => setQuickCustomerName(e.target.value)}
                  placeholder="Enter customer name"
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-base font-medium"
                />
                <datalist id="bill-customer-history">
                  {billableCustomers.map((c) => (
                    <option key={c.id} value={partyLabel(c)} />
                  ))}
                </datalist>
              </div>

              <div>
                <div className="mb-2 text-sm font-semibold text-[var(--ink-primary)]">
                  Select Newspapers &amp; Quantities
                </div>
                <div className="divide-y divide-[var(--border-ledger)] rounded-xl border border-[var(--border-ledger)]">
                  {pubs.map((pub) => {
                    const checked = Boolean(checkedPubs[pub.id]);
                    const { rule } = resolveRateRule(pub.id, selectedDate, db.rateRules);
                    const ratePaise = rule?.ratePaise ?? 0;
                    const qty = parseInt(quickQty[pub.id] ?? '', 10) || 0;
                    return (
                      <div
                        key={pub.id}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${
                          checked ? 'bg-[var(--accent-soft)]/60' : 'bg-[var(--bg-elevated)]'
                        }`}
                      >
                        <label className="flex flex-1 cursor-pointer items-center gap-3 text-base font-medium">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked;
                              setCheckedPubs((prev) => ({ ...prev, [pub.id]: next }));
                              if (next && !quickQty[pub.id]) {
                                setQuickQty((prev) => ({ ...prev, [pub.id]: '1' }));
                              }
                            }}
                            className="h-4 w-4 accent-[var(--accent-primary)]"
                          />
                          <span>{pubLabel(pub)}</span>
                          <span className="tabular-nums text-xs text-[var(--ink-muted)]">
                            ({formatINR(ratePaise)}/copy)
                          </span>
                        </label>
                        {checked && (
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={1}
                              step={1}
                              value={quickQty[pub.id] ?? ''}
                              onChange={(e) =>
                                setQuickQty((prev) => ({ ...prev, [pub.id]: e.target.value }))
                              }
                              placeholder="Qty"
                              className="tabular-nums w-20 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-right text-base font-bold"
                            />
                            <span className="tabular-nums w-20 text-right text-sm font-semibold text-[var(--accent-primary)]">
                              {formatINR(lineTotalPaise(qty, ratePaise))}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-ledger)] pt-3">
                <div className="text-base font-bold text-[var(--ink-primary)]">
                  Estimated Bill:{' '}
                  <span className="tabular-nums text-[var(--accent-primary)]">
                    {formatINR(quickBillEstimatePaise)}
                  </span>
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => setShowAddBill(false)}>
                    {STRINGS.cancel}
                  </Button>
                  <Button type="submit" variant="primary">
                    Generate &amp; Save Bill
                  </Button>
                </div>
              </div>
            </form>
          </Card>
        </div>
      )}

      {billableCustomers.length === 0 ? (
        <Card>
          <EmptyState
            title="No customers yet"
            description="Add customers on the Customers screen (or import via Excel) to generate monthly bills."
            actionLabel="+ Add Bill"
            onAction={() => setShowAddBill(true)}
          />
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Customer Selector Sidebar (strictly Customers only, searchable + capped for 2,000+) */}
          <Card className="no-print overflow-hidden lg:col-span-4">
            <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3">
              <div className="mb-2 text-sm font-bold text-[var(--ink-secondary)]">
                {STRINGS.bills.allParties} ({allMonthlySummary ?? billableCustomers.length})
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-[var(--ink-muted)]" />
                <input
                  type="text"
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Search customers..."
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] py-1.5 pl-8 pr-2.5 text-sm"
                />
              </div>
            </div>
            <div className="max-h-[70vh] divide-y divide-[var(--border-ledger)] overflow-y-auto">
              {visibleSidebarCustomers.map((customer) => {
                const selected = activeParty?.id === customer.id;
                const stats =
                  viewMode === 'monthly'
                    ? sidebarMonthlyMap?.get(customer.id)
                    : sidebarDailyMap?.get(customer.id);
                return (
                  <button
                    key={customer.id}
                    type="button"
                    onClick={() => setSelectedPartyId(customer.id)}
                    className={`flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left transition ${
                      selected
                        ? 'bg-[var(--accent-soft)] ring-1 ring-inset ring-[var(--accent-primary)]'
                        : 'hover:bg-[var(--bg-app)]'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate text-base font-bold text-[var(--ink-primary)]">
                        {partyLabel(customer)}
                      </div>
                      <div className="tabular-nums mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                        {customer.area ? `${customer.area} • ` : ''}
                        Net: {formatINR(stats?.netPaise ?? 0)} • Paid: {formatINR(stats?.paidPaise ?? 0)}
                      </div>
                    </div>
                    <div className="tabular-nums shrink-0 text-right">
                      <div
                        className={`text-base font-bold ${
                          (stats?.closingPaise ?? 0) > 0
                            ? 'text-[var(--accent-due)]'
                            : 'text-[var(--accent-in)]'
                        }`}
                      >
                        {formatINR(stats?.closingPaise ?? 0)}
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]">Due</div>
                    </div>
                  </button>
                );
              })}
              {filteredCustomers.length > SIDEBAR_LIMIT && (
                <div className="bg-[var(--bg-subtle)] px-4 py-2.5 text-center text-xs text-[var(--ink-muted)]">
                  Showing first {SIDEBAR_LIMIT} of {filteredCustomers.length}. Search to narrow down.
                </div>
              )}
              {filteredCustomers.length === 0 && (
                <div className="px-4 py-8 text-center text-sm text-[var(--ink-muted)]">
                  No customers match &ldquo;{customerSearch}&rdquo;.
                </div>
              )}
            </div>
          </Card>

          {/* Active Bill & Controls */}
          {activeParty && (viewMode === 'monthly' ? monthlyBill : dailyBill) && (
            <div className="space-y-4 lg:col-span-8">
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <div className="flex rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('a4')}
                    className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-semibold ${
                      previewMode === 'a4'
                        ? 'bg-[var(--accent-primary)] text-[var(--ink-on-accent)]'
                        : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    {STRINGS.bills.a4}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('thermal80')}
                    className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-semibold ${
                      previewMode === 'thermal80'
                        ? 'bg-[var(--accent-primary)] text-[var(--ink-on-accent)]'
                        : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    {STRINGS.bills.thermal}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {viewMode === 'daily' && (
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
                      <input
                        type="checkbox"
                        checked={showAllPubLines}
                        onChange={(e) => setShowAllPubLines(e.target.checked)}
                        className="accent-[var(--accent-primary)]"
                      />
                      Show all newspapers
                    </label>
                  )}
                  <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-ledger)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-semibold">
                    Comm %:
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.25"
                      value={bpsToPercentLabel(activeParty.commissionBps)}
                      onChange={(e) =>
                        upsertParty({ ...activeParty, commissionBps: percentToBps(e.target.value) })
                      }
                      className="tabular-nums w-12 bg-transparent text-right font-bold outline-none"
                    />
                  </label>
                </div>
              </div>

              {/* Monthly Non-Delivery Skip Controls (Both customer×day AND customer×paper×day) */}
              {viewMode === 'monthly' && monthlyBill && assignedPubsForActive.length > 0 && (
                <Card className="no-print p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
                      <CalendarOff className="h-4 w-4 text-[var(--accent-amber)]" />
                      Non-Delivery Days ({formatMonthLabel(monthISO)})
                    </div>
                    <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                      <span>Click a day to skip/resume all papers</span>
                      {monthlyBill.totalSkippedCopies > 0 && (
                        <Badge tone="amber">
                          {monthlyBill.totalSkippedCopies} skipped (−{formatINR(monthlyBill.skippedDeductionPaise)})
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Fast Customer × Day grid */}
                  <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-11">
                    {Array.from({ length: monthlyBill.daysInMonth }, (_, i) => {
                      const day = i + 1;
                      const dateStr = `${monthISO}-${String(day).padStart(2, '0')}`;
                      const isWholeSkipped = monthlyBill.skippedDatesAll.includes(dateStr);
                      const hasPaperSkip = assignedPubsForActive.some((pub) =>
                        monthlyBill.skippedPaperKeys.includes(`${dateStr}|${pub.id}`)
                      );
                      const isSelectedCustom = activeCustomizeDate === dateStr;
                      return (
                        <button
                          key={dateStr}
                          type="button"
                          onClick={() => {
                            toggleCustomerDaySkip(dateStr, activeParty.id);
                            setCustomizeSkipDay(dateStr);
                          }}
                          title={
                            isWholeSkipped
                              ? `${formatDateIN(dateStr)}: All papers skipped (click to resume)`
                              : hasPaperSkip
                              ? `${formatDateIN(dateStr)}: Partial skip (click to skip all)`
                              : `${formatDateIN(dateStr)}: Delivered (click to skip all)`
                          }
                          className={`tabular-nums cursor-pointer rounded-md border py-1.5 text-center text-xs font-bold transition ${
                            isWholeSkipped
                              ? 'border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                              : hasPaperSkip
                              ? 'border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
                              : 'border-[var(--border-ledger)] bg-[var(--bg-elevated)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
                          } ${isSelectedCustom ? 'ring-1 ring-[var(--accent-primary)]' : ''}`}
                        >
                          {day}
                          {isWholeSkipped ? ' ×' : hasPaperSkip ? ' ~' : ''}
                        </button>
                      );
                    })}
                  </div>

                  {/* Individual Customer × Paper × Day customization */}
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-ledger)] pt-3">
                    <label className="text-xs font-semibold text-[var(--ink-secondary)]">
                      Per-paper skip for:
                      <input
                        type="date"
                        min={`${monthISO}-01`}
                        max={`${monthISO}-${String(monthlyBill.daysInMonth).padStart(2, '0')}`}
                        value={activeCustomizeDate}
                        onChange={(e) => e.target.value && setCustomizeSkipDay(e.target.value)}
                        className="ml-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 text-xs font-semibold"
                      />
                    </label>

                    {monthlyBill.skippedDatesAll.includes(activeCustomizeDate) ? (
                      <div className="flex items-center gap-2 text-xs text-[var(--accent-due)]">
                        <span>Whole day is skipped.</span>
                        <button
                          type="button"
                          onClick={() => toggleCustomerDaySkip(activeCustomizeDate, activeParty.id)}
                          className="cursor-pointer font-bold underline"
                        >
                          Resume day to customize papers
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {assignedPubsForActive.map((pub) => {
                          const isSkipped = monthlyBill.skippedPaperKeys.includes(
                            `${activeCustomizeDate}|${pub.id}`
                          );
                          return (
                            <button
                              key={pub.id}
                              type="button"
                              onClick={() => handlePaperSkipClick(activeCustomizeDate, pub.id)}
                              className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-semibold transition ${
                                isSkipped
                                  ? 'border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                                  : 'border-[var(--border-ledger)] bg-[var(--bg-app)] text-[var(--ink-primary)] hover:bg-[var(--accent-soft)]'
                              }`}
                            >
                              {pubLabel(pub)} {isSkipped ? '(Skipped)' : '(Delivered)'}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </Card>
              )}

              {/* MONTHLY BILL VIEW (A4 & 80mm) */}
              {viewMode === 'monthly' && monthlyBill && (
                previewMode === 'thermal80' ? (
                  <div className="print-surface thermal-preview-box thermal-receipt">
                    <div className="border-b border-dashed border-[var(--border-strong)] pb-2 text-center">
                      <div className="text-sm font-bold">{db.settings.agencyNameEn}</div>
                      <div className="text-[11px] text-[var(--ink-secondary)]">Monthly Newspaper Bill</div>
                      <div className="mt-1 text-[11px]">
                        {formatMonthLabel(monthISO)} • {partyLabel(monthlyBill.party)}
                      </div>
                    </div>
                    <table className="my-2 w-full text-[11px]">
                      <thead className="border-b border-dashed border-[var(--border-strong)]">
                        <tr>
                          <th className="py-1 text-left">Paper</th>
                          <th className="py-1 text-right">Qty</th>
                          <th className="py-1 text-right">Rate</th>
                          <th className="py-1 text-right">Amt</th>
                        </tr>
                      </thead>
                      <tbody>
                        {monthlyBill.lines.map((l) => (
                          <tr key={`${l.publication.id}-${l.ratePaise}`}>
                            <td className="py-0.5">{pubLabel(l.publication)}</td>
                            <td className="tabular-nums py-0.5 text-right">{l.billedCopies}</td>
                            <td className="tabular-nums py-0.5 text-right">{formatINR(l.ratePaise)}</td>
                            <td className="tabular-nums py-0.5 text-right">{formatINR(l.grossPaise)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="space-y-1 border-t border-dashed border-[var(--border-strong)] pt-2 text-[11.5px]">
                      <div className="flex justify-between">
                        <span>Gross ({monthlyBill.totalBilledCopies} copies)</span>
                        <span className="tabular-nums">{formatINR(monthlyBill.grossPaise)}</span>
                      </div>
                      {monthlyBill.totalSkippedCopies > 0 && (
                        <div className="flex justify-between text-[var(--ink-secondary)]">
                          <span>Skipped ({monthlyBill.totalSkippedCopies} deducted)</span>
                          <span className="tabular-nums">−{formatINR(monthlyBill.skippedDeductionPaise)}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span>Commission</span>
                        <span className="tabular-nums">−{formatINR(monthlyBill.commissionPaise)}</span>
                      </div>
                      {monthlyBill.extraLines.map((xl, idx) => (
                        <div key={`${xl.extra.id}-${xl.date}-${idx}`} className="flex justify-between">
                          <span>{xl.extra.name}</span>
                          <span className="tabular-nums">
                            {xl.amountPaise >= 0 ? formatINR(xl.amountPaise) : `−${formatINR(-xl.amountPaise)}`}
                          </span>
                        </div>
                      ))}
                      <div className="flex justify-between border-t border-dotted border-[var(--border-strong)] pt-1 font-bold">
                        <span>Net Bill</span>
                        <span className="tabular-nums">{formatINR(monthlyBill.netBillPaise)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Previous Balance</span>
                        <span className="tabular-nums">{formatINR(monthlyBill.previousBalancePaise)}</span>
                      </div>
                      <div className="flex justify-between font-bold">
                        <span>Total Due</span>
                        <span className="tabular-nums">{formatINR(monthlyBill.totalDuePaise)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Paid</span>
                        <span className="tabular-nums">−{formatINR(monthlyBill.paidPaise)}</span>
                      </div>
                      <div className="flex justify-between border-t border-[var(--accent-primary)] pt-1 text-sm font-bold">
                        <span>Closing Balance</span>
                        <span className="tabular-nums">{formatINR(monthlyBill.closingBalancePaise)}</span>
                      </div>
                    </div>
                    <div className="mt-3 border-t border-dashed border-[var(--border-strong)] pt-1.5 text-center text-[10px] text-[var(--ink-muted)]">
                      Thank you!
                    </div>
                  </div>
                ) : (
                  <Card className="print-surface overflow-hidden">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-5 py-4">
                      <div>
                        <div className="text-lg font-bold text-[var(--ink-primary)]">
                          {partyLabel(monthlyBill.party)}
                        </div>
                        <div className="text-xs text-[var(--ink-secondary)]">
                          {db.settings.agencyNameEn} • {formatMonthLabel(monthISO)}
                          {monthlyBill.party.area ? ` • ${monthlyBill.party.area}` : ''}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs font-semibold text-[var(--ink-muted)]">
                          {STRINGS.bills.newBalance}
                        </div>
                        <div
                          className={`tabular-nums text-2xl font-bold ${
                            monthlyBill.closingBalancePaise > 0
                              ? 'text-[var(--accent-due)]'
                              : 'text-[var(--accent-in)]'
                          }`}
                        >
                          {formatINR(monthlyBill.closingBalancePaise)}
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="border-b border-[var(--border-ledger)] bg-[var(--bg-app)] text-xs font-bold text-[var(--ink-secondary)]">
                          <tr>
                            <th className="px-4 py-2.5 text-left">Newspaper</th>
                            <th className="px-3 py-2.5 text-right">Days × Qty</th>
                            <th className="px-3 py-2.5 text-right">Copies</th>
                            <th className="px-3 py-2.5 text-right">Rate</th>
                            <th className="px-3 py-2.5 text-right">Gross</th>
                            <th className="px-3 py-2.5 text-right">Comm</th>
                            <th className="px-4 py-2.5 text-right">Net</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-ledger)]">
                          {monthlyBill.lines.map((l) => (
                            <tr key={`${l.publication.id}-${l.ratePaise}`}>
                              <td className="px-4 py-2.5 font-semibold">{pubLabel(l.publication)}</td>
                              <td className="tabular-nums px-3 py-2.5 text-right text-[var(--ink-secondary)]">
                                {l.billedDays} × {l.dailyQty}
                              </td>
                              <td className="tabular-nums px-3 py-2.5 text-right font-semibold">
                                {formatQty(l.billedCopies)}
                              </td>
                              <td className="tabular-nums px-3 py-2.5 text-right">
                                {formatINR(l.ratePaise)}
                              </td>
                              <td className="tabular-nums px-3 py-2.5 text-right font-medium">
                                {formatINR(l.grossPaise)}
                              </td>
                              <td className="tabular-nums px-3 py-2.5 text-right text-[var(--ink-secondary)]">
                                {l.commissionPaise > 0 ? `−${formatINR(l.commissionPaise)}` : '—'}
                              </td>
                              <td className="tabular-nums px-4 py-2.5 text-right font-bold text-[var(--accent-primary)]">
                                {formatINR(l.netPaise)}
                              </td>
                            </tr>
                          ))}
                          {monthlyBill.lines.length === 0 && (
                            <tr>
                              <td colSpan={7} className="px-4 py-6 text-center text-[var(--ink-muted)]">
                                {assignedPubsForActive.length === 0
                                  ? 'No newspapers assigned to this customer yet. Edit them on the Customers screen.'
                                  : 'All delivery days are skipped or before customer start date.'}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="grid gap-3 border-t-2 border-[var(--border-strong)] bg-[var(--bg-app)] p-5 sm:grid-cols-2">
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <span className="text-[var(--ink-secondary)]">
                            {STRINGS.bills.gross} ({formatQty(monthlyBill.totalBilledCopies)} copies)
                          </span>
                          <span className="tabular-nums font-semibold">{formatINR(monthlyBill.grossPaise)}</span>
                        </div>
                        {monthlyBill.totalSkippedCopies > 0 && (
                          <div className="flex justify-between text-[var(--accent-amber)]">
                            <span>Skipped ({formatQty(monthlyBill.totalSkippedCopies)} copies)</span>
                            <span className="tabular-nums font-semibold">
                              −{formatINR(monthlyBill.skippedDeductionPaise)} deducted
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-[var(--ink-secondary)]">{STRINGS.bills.commission}</span>
                          <span className="tabular-nums font-semibold">−{formatINR(monthlyBill.commissionPaise)}</span>
                        </div>
                        {monthlyBill.extraLines.map((xl, idx) => (
                          <div key={`${xl.extra.id}-${xl.date}-${idx}`} className="flex justify-between">
                            <span className="text-[var(--ink-secondary)]">
                              {xl.extra.name}{' '}
                              <span className="text-xs text-[var(--ink-muted)]">({formatDateIN(xl.date)})</span>
                            </span>
                            <span className="tabular-nums font-semibold">
                              {xl.amountPaise >= 0 ? `+${formatINR(xl.amountPaise)}` : `−${formatINR(-xl.amountPaise)}`}
                            </span>
                          </div>
                        ))}
                        <div className="flex justify-between border-t border-[var(--border-ledger)] pt-2 text-base font-bold text-[var(--accent-primary)]">
                          <span>{STRINGS.bills.netBill}</span>
                          <span className="tabular-nums">{formatINR(monthlyBill.netBillPaise)}</span>
                        </div>
                      </div>
                      <div className="space-y-2 rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-elevated)] p-4 text-sm">
                        <div className="flex justify-between">
                          <span className="text-[var(--ink-secondary)]">{STRINGS.bills.oldBalance}</span>
                          <span className="tabular-nums font-semibold">{formatINR(monthlyBill.previousBalancePaise)}</span>
                        </div>
                        <div className="flex justify-between font-bold">
                          <span>{STRINGS.bills.totalDue}</span>
                          <span className="tabular-nums">{formatINR(monthlyBill.totalDuePaise)}</span>
                        </div>
                        <div className="flex justify-between text-[var(--accent-in)]">
                          <span>Paid in {formatMonthLabel(monthISO)}</span>
                          <span className="tabular-nums font-bold">−{formatINR(monthlyBill.paidPaise)}</span>
                        </div>
                        <div className="flex justify-between border-t border-[var(--border-strong)] pt-2 text-base font-bold text-[var(--accent-due)]">
                          <span>{STRINGS.bills.newBalance}</span>
                          <span className="tabular-nums">{formatINR(monthlyBill.closingBalancePaise)}</span>
                        </div>
                      </div>
                    </div>
                  </Card>
                )
              )}

              {/* LEGACY DAILY BILL VIEW (A4 & 80mm) */}
              {viewMode === 'daily' && dailyBill && (
                previewMode === 'thermal80' ? (
                  <div className="print-surface thermal-preview-box thermal-receipt">
                    <div className="border-b border-dashed border-[var(--border-strong)] pb-2 text-center">
                      <div className="text-sm font-bold">{db.settings.agencyNameEn}</div>
                      <div className="text-[11px] text-[var(--ink-secondary)]">{STRINGS.bills.receiptTitle}</div>
                      <div className="tabular-nums mt-1 text-[11px]">
                        {formatDateIN(selectedDate)} • {partyLabel(dailyBill.party)}
                      </div>
                    </div>
                    <table className="my-2 w-full text-[11px]">
                      <thead className="border-b border-dashed border-[var(--border-strong)]">
                        <tr>
                          <th className="py-1 text-left">Item</th>
                          <th className="py-1 text-right">Qty</th>
                          <th className="py-1 text-right">Rate</th>
                          <th className="py-1 text-right">Amt</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dailyBill.lines
                          .filter((l) => l.suppliedQty > 0 || l.returnedQty > 0)
                          .map((l) => (
                            <tr key={l.publication.id}>
                              <td className="py-0.5">{pubLabel(l.publication)}</td>
                              <td className="tabular-nums py-0.5 text-right">{l.suppliedQty}</td>
                              <td className="tabular-nums py-0.5 text-right">{formatINR(l.ratePaise)}</td>
                              <td className="tabular-nums py-0.5 text-right">{formatINR(l.grossPaise)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                    <div className="space-y-1 border-t border-dashed border-[var(--border-strong)] pt-2 text-[11.5px]">
                      <div className="flex justify-between">
                        <span>Gross</span>
                        <span className="tabular-nums">{formatINR(dailyBill.grossPaise)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Commission</span>
                        <span className="tabular-nums">−{formatINR(dailyBill.commissionPaise)}</span>
                      </div>
                      {dailyBill.returnCreditPaise > 0 && (
                        <div className="flex justify-between">
                          <span>Returns</span>
                          <span className="tabular-nums">−{formatINR(dailyBill.returnCreditPaise)}</span>
                        </div>
                      )}
                      {dailyBill.extraLines.map((xl) => (
                        <div key={xl.extra.id} className="flex justify-between">
                          <span>{xl.extra.name}</span>
                          <span className="tabular-nums">
                            {xl.amountPaise >= 0 ? formatINR(xl.amountPaise) : `−${formatINR(-xl.amountPaise)}`}
                          </span>
                        </div>
                      ))}
                      <div className="flex justify-between border-t border-dotted border-[var(--border-strong)] pt-1 font-bold">
                        <span>Net Bill</span>
                        <span className="tabular-nums">{formatINR(dailyBill.netPaise)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Opening Balance</span>
                        <span className="tabular-nums">{formatINR(dailyBill.previousBalancePaise)}</span>
                      </div>
                      <div className="flex justify-between font-bold">
                        <span>Total Due</span>
                        <span className="tabular-nums">{formatINR(dailyBill.totalDuePaise)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Paid</span>
                        <span className="tabular-nums">−{formatINR(dailyBill.paidPaise)}</span>
                      </div>
                      <div className="flex justify-between border-t border-[var(--accent-primary)] pt-1 text-sm font-bold">
                        <span>Closing Balance</span>
                        <span className="tabular-nums">{formatINR(dailyBill.newBalancePaise)}</span>
                      </div>
                    </div>
                    <div className="mt-3 border-t border-dashed border-[var(--border-strong)] pt-1.5 text-center text-[10px] text-[var(--ink-muted)]">
                      Thank you!
                    </div>
                  </div>
                ) : (
                  <Card className="print-surface overflow-hidden">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-5 py-4">
                      <div>
                        <div className="text-lg font-bold text-[var(--ink-primary)]">
                          {partyLabel(dailyBill.party)}
                        </div>
                        <div className="text-xs text-[var(--ink-secondary)]">
                          {db.settings.agencyNameEn} • {formatDateIN(selectedDate)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs font-semibold text-[var(--ink-muted)]">
                          {STRINGS.bills.newBalance}
                        </div>
                        <div
                          className={`tabular-nums text-2xl font-bold ${
                            dailyBill.newBalancePaise > 0
                              ? 'text-[var(--accent-due)]'
                              : 'text-[var(--accent-in)]'
                          }`}
                        >
                          {formatINR(dailyBill.newBalancePaise)}
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="border-b border-[var(--border-ledger)] bg-[var(--bg-app)] text-xs font-bold text-[var(--ink-secondary)]">
                          <tr>
                            <th className="px-4 py-2.5 text-left">Newspaper</th>
                            <th className="px-3 py-2.5 text-right">{STRINGS.copies}</th>
                            <th className="px-3 py-2.5 text-right">{STRINGS.rate}</th>
                            <th className="px-3 py-2.5 text-right">Gross</th>
                            <th className="px-3 py-2.5 text-right">Comm %</th>
                            <th className="px-3 py-2.5 text-right">Comm</th>
                            <th className="px-3 py-2.5 text-right">Return</th>
                            <th className="px-4 py-2.5 text-right">Net</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-ledger)]">
                          {dailyBill.lines
                            .filter((l) => showAllPubLines || l.suppliedQty > 0 || l.returnedQty > 0)
                            .map((l) => (
                              <tr key={l.publication.id}>
                                <td className="px-4 py-2 font-semibold">{pubLabel(l.publication)}</td>
                                <td className="tabular-nums px-2 py-1.5 text-right">
                                  <input
                                    type="number"
                                    min={0}
                                    step={1}
                                    value={l.suppliedQty === 0 ? '' : l.suppliedQty}
                                    placeholder="0"
                                    onFocus={(e) => e.target.select()}
                                    onChange={(e) =>
                                      setSupplyQty(
                                        selectedDate,
                                        dailyBill.party.id,
                                        l.publication.id,
                                        e.target.value === '' ? 0 : parseInt(e.target.value, 10) || 0
                                      )
                                    }
                                    className="tabular-nums no-print w-16 rounded border border-[var(--border-ledger)] bg-[var(--bg-elevated)] px-1.5 py-1 text-right text-sm font-semibold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)]"
                                  />
                                  <span className="print-only tabular-nums">{formatQty(l.suppliedQty)}</span>
                                </td>
                                <td className="tabular-nums px-2 py-1.5 text-right">
                                  {isOwner ? (
                                    <input
                                      type="number"
                                      min={0}
                                      step="0.01"
                                      value={l.ratePaise === 0 ? '' : paiseToRupeesInput(l.ratePaise)}
                                      placeholder="0"
                                      onFocus={(e) => e.target.select()}
                                      onChange={(e) => {
                                        const paise = rupeesToPaise(e.target.value);
                                        upsertRateRule({
                                          id: `rate-${l.publication.id}-${selectedDate}`,
                                          publicationId: l.publication.id,
                                          effectiveFrom: selectedDate,
                                          weekday: null,
                                          purchaseRatePaise: l.ratePaise,
                                          ratePaise: paise,
                                          isConfirmed: true,
                                        });
                                      }}
                                      className="tabular-nums no-print w-16 rounded border border-[var(--border-ledger)] bg-[var(--bg-elevated)] px-1.5 py-1 text-right text-sm focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)]"
                                    />
                                  ) : (
                                    <span className="no-print text-sm">{formatINR(l.ratePaise)}</span>
                                  )}
                                  <span className="print-only tabular-nums">{formatINR(l.ratePaise)}</span>
                                </td>
                                <td className="tabular-nums px-3 py-2 text-right font-medium">
                                  {formatINR(l.grossPaise)}
                                </td>
                                <td className="tabular-nums px-3 py-2 text-right text-[var(--ink-muted)]">
                                  {bpsToPercentLabel(l.commissionBps)}%
                                </td>
                                <td className="tabular-nums px-3 py-2 text-right text-[var(--ink-secondary)]">
                                  −{formatINR(l.commissionPaise)}
                                </td>
                                <td className="tabular-nums px-2 py-1.5 text-right text-[var(--accent-due)]">
                                  <input
                                    type="number"
                                    min={0}
                                    max={l.suppliedQty}
                                    step={1}
                                    disabled={l.suppliedQty === 0 && l.returnedQty === 0}
                                    value={l.returnedQty === 0 ? '' : l.returnedQty}
                                    placeholder="0"
                                    onFocus={(e) => e.target.select()}
                                    onChange={(e) =>
                                      setReturnQty(
                                        selectedDate,
                                        dailyBill.party.id,
                                        l.publication.id,
                                        e.target.value === '' ? 0 : parseInt(e.target.value, 10) || 0
                                      )
                                    }
                                    className="tabular-nums no-print w-14 rounded border border-[var(--border-ledger)] bg-[var(--bg-elevated)] px-1.5 py-1 text-right text-sm focus:border-[var(--accent-due)] focus:bg-[var(--accent-due-soft)] disabled:opacity-40"
                                  />
                                  <span className="print-only tabular-nums">
                                    {l.returnedQty > 0 ? `${l.returnedQty} (−${formatINR(l.returnCreditPaise)})` : '—'}
                                  </span>
                                </td>
                                <td className="tabular-nums px-4 py-2 text-right font-bold text-[var(--accent-primary)]">
                                  {formatINR(l.netPaise)}
                                </td>
                              </tr>
                            ))}
                          {!showAllPubLines && dailyBill.totalSuppliedQty === 0 && dailyBill.totalReturnedQty === 0 && (
                            <tr>
                              <td colSpan={8} className="px-4 py-6 text-center text-[var(--ink-muted)]">
                                No items on this date. Toggle &ldquo;Show all newspapers&rdquo; or click + Add.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="grid gap-3 border-t-2 border-[var(--border-strong)] bg-[var(--bg-app)] p-5 sm:grid-cols-2">
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <span className="text-[var(--ink-secondary)]">{STRINGS.bills.gross}</span>
                          <span className="tabular-nums font-semibold">{formatINR(dailyBill.grossPaise)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[var(--ink-secondary)]">{STRINGS.bills.commission}</span>
                          <span className="tabular-nums font-semibold">−{formatINR(dailyBill.commissionPaise)}</span>
                        </div>
                        {dailyBill.returnCreditPaise > 0 && (
                          <div className="flex justify-between">
                            <span className="text-[var(--ink-secondary)]">{STRINGS.bills.returnCredit}</span>
                            <span className="tabular-nums font-semibold">−{formatINR(dailyBill.returnCreditPaise)}</span>
                          </div>
                        )}
                        {dailyBill.extraLines.map((xl) => (
                          <div key={xl.extra.id} className="flex justify-between">
                            <span className="text-[var(--ink-secondary)]">{xl.extra.name}</span>
                            <span className="tabular-nums font-semibold">
                              {xl.amountPaise >= 0 ? `+${formatINR(xl.amountPaise)}` : `−${formatINR(-xl.amountPaise)}`}
                            </span>
                          </div>
                        ))}
                        <div className="flex justify-between border-t border-[var(--border-ledger)] pt-2 text-base font-bold text-[var(--accent-primary)]">
                          <span>{STRINGS.bills.netBill}</span>
                          <span className="tabular-nums">{formatINR(dailyBill.netPaise)}</span>
                        </div>
                      </div>
                      <div className="space-y-2 rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-elevated)] p-4 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[var(--ink-secondary)]">{STRINGS.bills.oldBalance}</span>
                          <span className="tabular-nums font-semibold">{formatINR(dailyBill.previousBalancePaise)}</span>
                        </div>
                        <div className="flex justify-between font-bold">
                          <span>{STRINGS.bills.totalDue}</span>
                          <span className="tabular-nums">{formatINR(dailyBill.totalDuePaise)}</span>
                        </div>
                        <div className="flex justify-between text-[var(--accent-in)]">
                          <span>{STRINGS.bills.paidToday}</span>
                          <span className="tabular-nums font-bold">−{formatINR(dailyBill.paidPaise)}</span>
                        </div>
                        <div className="flex justify-between border-t border-[var(--border-strong)] pt-2 text-base font-bold text-[var(--accent-due)]">
                          <span>{STRINGS.bills.newBalance}</span>
                          <span className="tabular-nums">{formatINR(dailyBill.newBalancePaise)}</span>
                        </div>
                      </div>
                    </div>
                  </Card>
                )
              )}

              {/* Payment on the same screen */}
              <Card className="no-print p-4">
                <div className="mb-3 flex items-center gap-2 text-base font-bold text-[var(--ink-primary)]">
                  <IndianRupee className="h-4 w-4 text-[var(--accent-in)]" />
                  {STRINGS.bills.recordPayment} — {partyLabel(activeParty)}
                </div>
                <form onSubmit={handleRecordPayment} className="grid gap-3 sm:grid-cols-12">
                  {viewMode === 'monthly' && (
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
                        {STRINGS.date}
                      </label>
                      <input
                        type="date"
                        value={payDate}
                        onChange={(e) => e.target.value && setPayDate(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm font-semibold"
                      />
                    </div>
                  )}
                  <div className={viewMode === 'monthly' ? 'sm:col-span-2' : 'sm:col-span-3'}>
                    <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
                      {STRINGS.amount} (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      placeholder="0"
                      className="tabular-nums w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-bold"
                    />
                  </div>
                  <div className={viewMode === 'monthly' ? 'sm:col-span-2' : 'sm:col-span-3'}>
                    <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
                      {STRINGS.bills.paymentMode}
                    </label>
                    <select
                      value={payMode}
                      onChange={(e) => setPayMode(e.target.value as PaymentEntry['mode'])}
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base"
                    >
                      <option value="cash">{STRINGS.bills.cash}</option>
                      <option value="upi">{STRINGS.bills.upi}</option>
                      <option value="bank">{STRINGS.bills.bank}</option>
                      <option value="cheque">{STRINGS.bills.cheque}</option>
                    </select>
                  </div>
                  <div className={viewMode === 'monthly' ? 'sm:col-span-3' : 'sm:col-span-4'}>
                    <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
                      {STRINGS.note}
                    </label>
                    <input
                      type="text"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      placeholder="Optional note"
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base"
                    />
                  </div>
                  <div className="flex items-end gap-1.5 sm:col-span-2">
                    <Button type="submit" variant="in" className="w-full">
                      {editingPaymentId ? STRINGS.save : STRINGS.add}
                    </Button>
                    {editingPaymentId && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditingPaymentId(null);
                          setPayAmount('');
                          setPayNote('');
                        }}
                      >
                        ×
                      </Button>
                    )}
                  </div>
                </form>

                {currentPayments.length > 0 && (
                  <div className="mt-4 border-t border-[var(--border-ledger)] pt-3">
                    <div className="mb-2 text-xs font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                      {viewMode === 'monthly'
                        ? `Payments in ${formatMonthLabel(monthISO)}`
                        : `Payments on ${formatDateIN(selectedDate)}`}
                    </div>
                    <div className="space-y-1.5">
                      {currentPayments.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="tabular-nums text-xs text-[var(--ink-muted)]">
                              {formatDateIN(p.date)}
                            </span>
                            <span className="tabular-nums font-bold text-[var(--accent-in)]">
                              {formatINR(p.amountPaise)}
                            </span>
                            <Badge tone="neutral">{STRINGS.bills[p.mode]}</Badge>
                            {p.note && (
                              <span className="text-xs text-[var(--ink-secondary)]">{p.note}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-0.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setEditingPaymentId(p.id);
                                setPayDate(p.date);
                                setPayAmount(paiseToRupeesInput(p.amountPaise));
                                setPayMode(p.mode);
                                setPayNote(p.note ?? '');
                              }}
                              aria-label="Edit payment"
                            >
                              <Pencil className="h-4 w-4 text-[var(--accent-primary)]" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                if (window.confirm(`Delete payment ${formatINR(p.amountPaise)}?`)) {
                                  deletePayment(p.id);
                                }
                              }}
                              aria-label="Delete payment"
                            >
                              <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
