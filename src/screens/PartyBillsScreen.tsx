import React, { useMemo, useState } from 'react';
import { IndianRupee, Pencil, Plus, Printer, Trash2, X } from 'lucide-react';
import {
  computeAllPartyBillsForDate,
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
    createQuickSupplyBill,
    notify,
  } = useApp();

  const pubs = useMemo(
    () => [...db.publications].filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [db.publications]
  );

  const billableParties = useMemo(
    () =>
      [...db.parties]
        .filter((p) => p.active && (!p.isHome || db.settings.billIndividualHouseCustomers))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [db.parties, db.settings.billIndividualHouseCustomers]
  );

  const [selectedPartyId, setSelectedPartyId] = useState<string>(billableParties[0]?.id ?? '');
  const [previewMode, setPreviewMode] = useState<PrinterMode>(db.settings.printerMode);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<PaymentEntry['mode']>('cash');
  const [payNote, setPayNote] = useState('');
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [showAllPubLines, setShowAllPubLines] = useState(false);

  // Quick "+ Add" Supply Bill modal state
  const [showAddBill, setShowAddBill] = useState(false);
  const [quickCustomerName, setQuickCustomerName] = useState('');
  const [checkedPubs, setCheckedPubs] = useState<Record<string, boolean>>({});
  const [quickQty, setQuickQty] = useState<Record<string, string>>({});

  const allBills = useMemo(() => computeAllPartyBillsForDate(selectedDate, db), [selectedDate, db]);

  const activeParty =
    billableParties.find((p) => p.id === selectedPartyId) ?? billableParties[0];

  const bill = useMemo(
    () => (activeParty ? computePartyBill(activeParty, selectedDate, db) : null),
    [activeParty, selectedDate, db]
  );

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
    if (editingPaymentId) {
      const existing = db.payments.find((p) => p.id === editingPaymentId);
      if (
        existing &&
        updatePayment({
          ...existing,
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
        date: selectedDate,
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

  return (
    <div>
      <PageHeader
        title={`${STRINGS.bills.title} — ${formatDateIN(selectedDate)}`}
        subtitle={STRINGS.bills.subtitle}
        actions={
          <>
            <Button variant="primary" size="sm" onClick={() => setShowAddBill(true)}>
              <Plus className="h-4 w-4" />
              {STRINGS.bills.addBill}
            </Button>
            {bill && (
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

      {/* Quick "+ Add" Supply Bill Modal */}
      {showAddBill && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 p-4 backdrop-blur-[1px]">
          <Card className="max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5 shadow-[var(--shadow-elevated)]">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-ledger)] pb-3">
              <div>
                <h2 className="text-lg font-bold text-[var(--ink-primary)]">
                  Add Supply Bill ({formatDateIN(selectedDate)})
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  Rates are loaded automatically for the selected date.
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
                  placeholder="Enter customer or agent name"
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-base font-medium text-[var(--ink-primary)]"
                />
                <datalist id="bill-customer-history">
                  {db.partyNameHistory.map((n) => (
                    <option key={n} value={n} />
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
                          checked ? 'bg-[var(--accent-soft)]/65' : 'bg-[var(--bg-surface)]'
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
                              className="tabular-nums w-20 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-right text-base font-bold text-[var(--ink-primary)]"
                            />
                            <span className="tabular-nums w-20 text-right text-sm font-semibold text-[var(--status-paid-ink)]">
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
                  <span className="tabular-nums text-[var(--status-paid-ink)]">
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

      {billableParties.length === 0 ? (
        <Card>
          <EmptyState
            title="No supply bills yet"
            description="Click Add to create a customer bill from today's newspaper rates."
            actionLabel="+ Add Bill"
            onAction={() => setShowAddBill(true)}
          />
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Party selector sidebar */}
          <Card className="no-print overflow-hidden lg:col-span-4">
            <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3 text-sm font-bold text-[var(--ink-secondary)]">
              {STRINGS.bills.allParties} ({allBills.length})
            </div>
            <div className="divide-y divide-[var(--border-ledger)]">
              {allBills.map((b) => {
                const selected = activeParty?.id === b.party.id;
                return (
                  <button
                    key={b.party.id}
                    type="button"
                    onClick={() => setSelectedPartyId(b.party.id)}
                    className={`flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left transition ${
                      selected
                        ? 'bg-[var(--accent-soft)] ring-1 ring-inset ring-[var(--accent-primary)]'
                        : 'hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-base font-bold text-[var(--ink-primary)]">
                        {partyLabel(b.party)}
                      </div>
                      <div className="tabular-nums mt-0.5 text-xs text-[var(--ink-muted)]">
                        Net: {formatINR(b.netPaise)} • Paid: {formatINR(b.paidPaise)}
                      </div>
                    </div>
                    <div className="tabular-nums shrink-0 text-right">
                      <div
                        className={`text-base font-bold ${
                          b.newBalancePaise > 0
                            ? 'text-[var(--status-due-ink)]'
                            : 'text-[var(--status-paid-ink)]'
                        }`}
                      >
                        {formatINR(b.newBalancePaise)}
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]">Due</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Active Bill & Payment */}
          {bill && (
            <div className="space-y-4 lg:col-span-8">
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <div className="flex rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-0.5">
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
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
                    <input
                      type="checkbox"
                      checked={showAllPubLines}
                      onChange={(e) => setShowAllPubLines(e.target.checked)}
                      className="accent-[var(--accent-primary)]"
                    />
                    Show all newspapers
                  </label>
                  <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-ledger)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--ink-primary)]">
                    Comm %:
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.25"
                      value={bpsToPercentLabel(bill.party.commissionBps)}
                      onChange={(e) =>
                        upsertParty({ ...bill.party, commissionBps: percentToBps(e.target.value) })
                      }
                      className="tabular-nums w-12 bg-transparent text-right font-bold outline-none"
                    />
                  </label>
                </div>
              </div>

              {previewMode === 'thermal80' ? (
                <div className="print-surface thermal-preview-box thermal-receipt">
                  <div className="border-b border-dashed border-[var(--border-strong)] pb-2 text-center">
                    <div className="text-sm font-bold">{db.settings.agencyNameEn}</div>
                    <div className="text-[11px] text-[var(--ink-secondary)]">
                      {STRINGS.bills.receiptTitle}
                    </div>
                    <div className="tabular-nums mt-1 text-[11px]">
                      {formatDateIN(selectedDate)} • {partyLabel(bill.party)}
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
                      {bill.lines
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
                      <span className="tabular-nums">{formatINR(bill.grossPaise)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Commission</span>
                      <span className="tabular-nums">−{formatINR(bill.commissionPaise)}</span>
                    </div>
                    {bill.returnCreditPaise > 0 && (
                      <div className="flex justify-between">
                        <span>Returns</span>
                        <span className="tabular-nums">−{formatINR(bill.returnCreditPaise)}</span>
                      </div>
                    )}
                    {bill.extraLines.map((xl) => (
                      <div key={xl.extra.id} className="flex justify-between">
                        <span>{xl.extra.name}</span>
                        <span className="tabular-nums">
                          {xl.amountPaise >= 0
                            ? formatINR(xl.amountPaise)
                            : `−${formatINR(-xl.amountPaise)}`}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between border-t border-dotted border-[var(--border-strong)] pt-1 font-bold">
                      <span>Net Bill</span>
                      <span className="tabular-nums">{formatINR(bill.netPaise)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Opening Balance</span>
                      <span className="tabular-nums">{formatINR(bill.previousBalancePaise)}</span>
                    </div>
                    <div className="flex justify-between font-bold">
                      <span>Total Due</span>
                      <span className="tabular-nums">{formatINR(bill.totalDuePaise)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Paid</span>
                      <span className="tabular-nums">−{formatINR(bill.paidPaise)}</span>
                    </div>
                    <div className="flex justify-between border-t border-[var(--ink-primary)] pt-1 text-sm font-bold">
                      <span>Closing Balance</span>
                      <span className="tabular-nums">{formatINR(bill.newBalancePaise)}</span>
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
                        {partyLabel(bill.party)}
                      </div>
                      <div className="text-xs text-[var(--ink-secondary)]">
                        {db.settings.agencyNameEn || STRINGS.appName} • {formatDateIN(selectedDate)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs font-semibold text-[var(--ink-muted)]">
                        {STRINGS.bills.newBalance}
                      </div>
                      <div
                        className={`tabular-nums text-2xl font-bold ${
                          bill.newBalancePaise > 0
                            ? 'text-[var(--status-due-ink)]'
                            : 'text-[var(--status-paid-ink)]'
                        }`}
                      >
                        {formatINR(bill.newBalancePaise)}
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
                        {bill.lines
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
                                      bill.party.id,
                                      l.publication.id,
                                      e.target.value === '' ? 0 : parseInt(e.target.value, 10) || 0
                                    )
                                  }
                                  className="tabular-nums no-print w-16 rounded border border-[var(--border-ledger)] bg-[var(--bg-surface)] px-1.5 py-1 text-right text-sm font-semibold text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)]"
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
                                      const raw = e.target.value;
                                      if (raw.trim().startsWith('-')) return;
                                      const paise = rupeesToPaise(raw);
                                      const { rule: curRule } = resolveRateRule(
                                        l.publication.id,
                                        selectedDate,
                                        db.rateRules
                                      );
                                      const sameDay = curRule?.effectiveFrom === selectedDate;
                                      const preservedWeekday = curRule ? curRule.weekday : null;
                                      upsertRateRule({
                                        id: sameDay
                                          ? curRule!.id
                                          : `rate-${l.publication.id}-${selectedDate}-${preservedWeekday ?? 'all'}`,
                                        publicationId: l.publication.id,
                                        effectiveFrom: selectedDate,
                                        weekday: preservedWeekday,
                                        purchaseRatePaise: curRule?.purchaseRatePaise ?? paise,
                                        ratePaise: paise,
                                        isConfirmed: true,
                                      });
                                    }}
                                    className="tabular-nums no-print w-16 rounded border border-[var(--border-ledger)] bg-[var(--bg-surface)] px-1.5 py-1 text-right text-sm text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)]"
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
                              <td className="tabular-nums px-2 py-1.5 text-right text-[var(--status-due-ink)]">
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
                                      bill.party.id,
                                      l.publication.id,
                                      e.target.value === '' ? 0 : parseInt(e.target.value, 10) || 0
                                    )
                                  }
                                  className="tabular-nums no-print w-14 rounded border border-[var(--border-ledger)] bg-[var(--bg-surface)] px-1.5 py-1 text-right text-sm text-[var(--status-due-ink)] focus:border-[var(--status-due-solid)] focus:bg-[var(--status-due-bg)] disabled:opacity-40"
                                />
                                <span className="print-only tabular-nums">
                                  {l.returnedQty > 0
                                    ? `${l.returnedQty} (−${formatINR(l.returnCreditPaise)})`
                                    : '—'}
                                </span>
                              </td>
                              <td className="tabular-nums px-4 py-2 text-right font-bold text-[var(--status-paid-ink)]">
                                {formatINR(l.netPaise)}
                              </td>
                            </tr>
                          ))}
                        {!showAllPubLines && bill.totalSuppliedQty === 0 && bill.totalReturnedQty === 0 && (
                          <tr>
                            <td colSpan={8} className="px-4 py-6 text-center text-[var(--ink-muted)]">
                              No items on this date. Toggle &quot;Show all newspapers&quot; or click + Add.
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
                        <span className="tabular-nums font-semibold">{formatINR(bill.grossPaise)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--ink-secondary)]">{STRINGS.bills.commission}</span>
                        <span className="tabular-nums font-semibold">−{formatINR(bill.commissionPaise)}</span>
                      </div>
                      {bill.returnCreditPaise > 0 && (
                        <div className="flex justify-between">
                          <span className="text-[var(--ink-secondary)]">{STRINGS.bills.returnCredit}</span>
                          <span className="tabular-nums font-semibold">−{formatINR(bill.returnCreditPaise)}</span>
                        </div>
                      )}
                      {bill.extraLines.map((xl) => (
                        <div key={xl.extra.id} className="flex justify-between">
                          <span className="text-[var(--ink-secondary)]">{xl.extra.name}</span>
                          <span className="tabular-nums font-semibold">
                            {xl.amountPaise >= 0
                              ? `+${formatINR(xl.amountPaise)}`
                              : `−${formatINR(-xl.amountPaise)}`}
                          </span>
                        </div>
                      ))}
                      <div className="flex justify-between border-t border-[var(--border-ledger)] pt-2 text-base font-bold text-[var(--status-paid-ink)]">
                        <span>{STRINGS.bills.netBill}</span>
                        <span className="tabular-nums">{formatINR(bill.netPaise)}</span>
                      </div>
                    </div>
                    <div className="space-y-2 rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-4 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--ink-secondary)]">{STRINGS.bills.oldBalance}</span>
                        <span className="tabular-nums font-semibold">{formatINR(bill.previousBalancePaise)}</span>
                      </div>
                      <div className="flex justify-between font-bold">
                        <span>{STRINGS.bills.totalDue}</span>
                        <span className="tabular-nums">{formatINR(bill.totalDuePaise)}</span>
                      </div>
                      <div className="flex justify-between text-[var(--status-paid-ink)]">
                        <span>{STRINGS.bills.paidToday}</span>
                        <span className="tabular-nums font-bold">−{formatINR(bill.paidPaise)}</span>
                      </div>
                      <div className="flex justify-between border-t border-[var(--border-strong)] pt-2 text-base font-bold text-[var(--status-due-ink)]">
                        <span>{STRINGS.bills.newBalance}</span>
                        <span className="tabular-nums">{formatINR(bill.newBalancePaise)}</span>
                      </div>
                    </div>
                  </div>
                </Card>
              )}

              {/* Payment on the same screen */}
              <Card className="no-print p-4">
                <div className="mb-3 flex items-center gap-2 text-base font-bold text-[var(--ink-primary)]">
                  <IndianRupee className="h-4 w-4 text-[var(--status-paid-ink)]" />
                  {STRINGS.bills.recordPayment} — {partyLabel(bill.party)}
                </div>
                <form onSubmit={handleRecordPayment} className="grid gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-3">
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
                      className="tabular-nums w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-base font-bold text-[var(--ink-primary)]"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
                      {STRINGS.bills.paymentMode}
                    </label>
                    <select
                      value={payMode}
                      onChange={(e) => setPayMode(e.target.value as PaymentEntry['mode'])}
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-base text-[var(--ink-primary)]"
                    >
                      <option value="cash">{STRINGS.bills.cash}</option>
                      <option value="upi">{STRINGS.bills.upi}</option>
                      <option value="bank">{STRINGS.bills.bank}</option>
                      <option value="cheque">{STRINGS.bills.cheque}</option>
                    </select>
                  </div>
                  <div className="sm:col-span-4">
                    <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
                      {STRINGS.note}
                    </label>
                    <input
                      type="text"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      placeholder="Optional note"
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-base text-[var(--ink-primary)]"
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

                {bill.payments.length > 0 && (
                  <div className="mt-4 border-t border-[var(--border-ledger)] pt-3">
                    <div className="mb-2 text-xs font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                      Payments on {formatDateIN(selectedDate)}
                    </div>
                    <div className="space-y-1.5">
                      {bill.payments.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                        >
                          <div>
                            <span className="tabular-nums font-bold text-[var(--status-paid-ink)]">
                              {formatINR(p.amountPaise)}
                            </span>
                            <Badge tone="neutral" className="ml-2">
                              {STRINGS.bills[p.mode]}
                            </Badge>
                            {p.note && (
                              <span className="ml-2 text-xs text-[var(--ink-secondary)]">{p.note}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-0.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setEditingPaymentId(p.id);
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
                              <Trash2 className="h-4 w-4 text-[var(--status-due-ink)]" />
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
