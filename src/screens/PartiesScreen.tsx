import React, { useMemo, useState } from 'react';
import {
  Building2,
  ChevronRight,
  IndianRupee,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { computeCommissionPartySummary, formatDateIN } from '../domain/calculations';
import {
  bpsToPercentLabel,
  formatINR,
  formatQty,
  paiseToRupeesInput,
  percentToBps,
  rupeesToPaise,
} from '../domain/money';
import type { CommissionParty, PaymentMode } from '../domain/types';
import { pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, EmptyState, PageHeader, StatCard } from '../components/ui';

export const PartiesScreen: React.FC = () => {
  const {
    db,
    isOwner,
    selectedDate,
    upsertCommissionParty,
    deleteCommissionParty,
    setPartyBulkSupplyQty,
    addPartyPayment,
    deletePartyPayment,
    notify,
  } = useApp();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all'>('active');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);

  // Add / Edit Party Form (Commission-based Bulk Buyer - strictly NO salary fields)
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [phone, setPhone] = useState('');
  const [commissionPct, setCommissionPct] = useState('10');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Payment entry on clicked party detail panel
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('cash');
  const [payNote, setPayNote] = useState('');

  const monthStart = `${selectedDate.slice(0, 7)}-01`;
  const activePubs = useMemo(
    () => [...db.publications].filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [db.publications]
  );
  const pubMap = useMemo(() => new Map(db.publications.map((p) => [p.id, p])), [db.publications]);

  const partiesList = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (db.commissionParties ?? [])
      .filter((p) => !p.deletedAt)
      .filter((p) => {
        if (statusFilter === 'active' && !p.active) return false;
        if (statusFilter === 'inactive' && p.active) return false;
        if (q) {
          return (
            p.name.toLowerCase().includes(q) ||
            p.location.toLowerCase().includes(q) ||
            p.phone.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  }, [db.commissionParties, query, statusFilter]);

  const summariesById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeCommissionPartySummary>>();
    for (const p of db.commissionParties ?? []) {
      map.set(p.id, computeCommissionPartySummary(p, monthStart, selectedDate, db, selectedDate));
    }
    return map;
  }, [db, monthStart, selectedDate]);

  const selectedParty =
    (db.commissionParties ?? []).find((p) => p.id === selectedPartyId && !p.deletedAt) ?? null;
  const selectedSummary = selectedParty ? summariesById.get(selectedParty.id) ?? null : null;

  const selectedDailySupplyMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!selectedParty) return map;
    for (const s of db.partySupplies ?? []) {
      if (s.partyId === selectedParty.id && s.date === selectedDate && !s.deletedAt) {
        map.set(s.publicationId, s.quantity);
      }
    }
    return map;
  }, [db.partySupplies, selectedDate, selectedParty]);

  const selectedPartyReturns = useMemo(() => {
    if (!selectedParty) return [];
    return (db.returnLogs ?? [])
      .filter(
        (r) =>
          r.sourceType === 'party' &&
          r.sourceId === selectedParty.id &&
          !r.deletedAt &&
          r.date >= monthStart &&
          r.date <= selectedDate
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [db.returnLogs, monthStart, selectedDate, selectedParty]);

  const selectedPartyPayments = useMemo(() => {
    if (!selectedParty) return [];
    return (db.partyPayments ?? [])
      .filter((p) => p.partyId === selectedParty.id && !p.deletedAt)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [db.partyPayments, selectedParty]);

  const openAddForm = () => {
    setEditingId(null);
    setName('');
    setLocation('');
    setPhone('');
    setCommissionPct('10');
    setOpeningBalance('0');
    setNotes('');
    setFormError(null);
    setShowForm(true);
  };

  const openEditForm = (party: CommissionParty) => {
    setEditingId(party.id);
    setName(party.name);
    setLocation(party.location);
    setPhone(party.phone);
    setCommissionPct(bpsToPercentLabel(party.commissionBps));
    setOpeningBalance(paiseToRupeesInput(party.openingBalancePaise));
    setNotes(party.notes ?? '');
    setFormError(null);
    setShowForm(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanName = name.trim();
    if (!cleanName) {
      setFormError('Party name is required.');
      return;
    }
    const existing = editingId
      ? (db.commissionParties ?? []).find((p) => p.id === editingId)
      : undefined;

    const payload: CommissionParty = {
      id: existing?.id ?? `cparty-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      phone: phone.trim(),
      location: location.trim(),
      commissionBps: percentToBps(commissionPct),
      openingBalancePaise: rupeesToPaise(openingBalance),
      openingBalanceDate: existing?.openingBalanceDate ?? selectedDate,
      defaultQty: existing?.defaultQty ?? {},
      active: existing?.active ?? true,
      notes: notes.trim() || undefined,
    };

    const res = upsertCommissionParty(payload);
    if (!res.ok) {
      setFormError(res.error ?? 'Could not save party.');
      return;
    }
    setShowForm(false);
    setEditingId(null);
    setSelectedPartyId(payload.id);
    notify(existing ? `Updated "${cleanName}"` : `Added bulk party "${cleanName}"`, 'success');
  };

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParty) return;
    const paise = rupeesToPaise(payAmount);
    if (paise <= 0) {
      notify('Enter a valid payment amount.', 'warning');
      return;
    }
    if (
      addPartyPayment({
        date: selectedDate,
        partyId: selectedParty.id,
        amountPaise: paise,
        mode: payMode,
        note: payNote.trim() || undefined,
      })
    ) {
      setPayAmount('');
      setPayNote('');
      notify('Party payment recorded', 'success');
    }
  };

  return (
    <div>
      <PageHeader
        title="Parties (Bulk Buyers & Agents)"
        subtitle="Dedicated commission-based bulk accounts (shops, bus stands) — separate from Employees & Customers."
        actions={
          <Button variant="primary" size="sm" onClick={openAddForm}>
            <Plus className="h-4 w-4" />
            Add Party
          </Button>
        }
      />

      {showForm && (
        <Card className="mb-5 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--ink-primary)]">
              {editingId ? 'Edit Bulk Party' : 'Add Bulk Commission Party'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="cursor-pointer rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              aria-label="Close form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {formError && (
            <div className="mb-3 rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-3 py-2 text-sm text-[var(--accent-due)]">
              {formError}
            </div>
          )}
          <form onSubmit={handleSave} className="grid gap-3 sm:grid-cols-12">
            <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-4">
              Party / Shop Name *
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Central Bus Stand Stall"
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-medium"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-3">
              Location / Stand
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Location"
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-2">
              Phone
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-3">
              Commission (%)
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={commissionPct}
                onChange={(e) => setCommissionPct(e.target.value)}
                className="tabular-nums mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base font-bold"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-3">
              Opening Balance (₹)
              <input
                type="number"
                step="0.01"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                className="tabular-nums mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-6">
              Notes
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Agent stall / delivery remarks"
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base"
              />
            </label>
            <div className="flex items-end justify-end gap-2 sm:col-span-3">
              <Button variant="secondary" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                {editingId ? 'Save Party' : 'Add Party'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Filters */}
      <Card className="mb-4 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search party name, location, or phone..."
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'active' | 'inactive' | 'all')}
            aria-label="Filter party status"
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm"
          >
            <option value="active">Active Parties</option>
            <option value="inactive">Inactive</option>
            <option value="all">All</option>
          </select>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left List */}
        <Card className="overflow-hidden lg:col-span-5">
          {partiesList.length === 0 ? (
            <EmptyState
              title="No bulk commission parties yet"
              description="Add bulk newspaper buyers or shop stalls here on commission terms (no salary)."
              actionLabel="Add Party"
              onAction={openAddForm}
            />
          ) : (
            <div className="divide-y divide-[var(--border-ledger)]">
              {partiesList.map((party) => {
                const summary = summariesById.get(party.id);
                const selected = selectedParty?.id === party.id;
                return (
                  <button
                    key={party.id}
                    type="button"
                    onClick={() => setSelectedPartyId(party.id)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition ${
                      selected
                        ? 'bg-[var(--accent-soft)]'
                        : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-app)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-bold text-[var(--ink-primary)]">
                          {party.name}
                        </span>
                        <Badge tone={party.active ? 'in' : 'neutral'}>
                          {bpsToPercentLabel(party.commissionBps)}% Comm.
                        </Badge>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--ink-muted)]">
                        {party.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {party.location}
                          </span>
                        )}
                        {party.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3" />
                            {party.phone}
                          </span>
                        )}
                        {summary && (
                          <span>
                            Today: <strong>{formatQty(summary.dailySupplyQty)}</strong> • Returned:{' '}
                            <strong>{formatQty(summary.totalReturnedQty)}</strong>
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <div
                        className={`tabular-nums text-sm font-bold ${
                          (summary?.pendingBalancePaise ?? 0) > 0
                            ? 'text-[var(--accent-due)]'
                            : 'text-[var(--accent-in)]'
                        }`}
                      >
                        {formatINR(summary?.pendingBalancePaise ?? 0)}
                      </div>
                      <div className="inline-flex items-center gap-0.5 text-[11px] text-[var(--ink-muted)]">
                        Pending <ChevronRight className="h-3 w-3" />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        {/* Right Detail Panel */}
        <div className="space-y-4 lg:col-span-7">
          {!selectedParty || !selectedSummary ? (
            <Card className="p-8 text-center">
              <Building2 className="mx-auto h-9 w-9 text-[var(--ink-muted)]" />
              <div className="mt-2 text-base font-bold text-[var(--ink-primary)]">
                Select a Party to inspect &amp; manage
              </div>
              <p className="mt-1 text-sm text-[var(--ink-secondary)]">
                View daily bulk supply, standalone returns, commission earned, payments, and pending balance.
              </p>
            </Card>
          ) : (
            <>
              <Card className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-[var(--ink-primary)]">
                        {selectedParty.name}
                      </h2>
                      <Badge tone="primary">
                        {bpsToPercentLabel(selectedParty.commissionBps)}% Commission
                      </Badge>
                      {!selectedParty.active && <Badge tone="neutral">Inactive</Badge>}
                    </div>
                    <div className="mt-1 text-xs text-[var(--ink-secondary)]">
                      {selectedParty.location || 'No location'} {selectedParty.phone && `• ${selectedParty.phone}`}
                      {selectedParty.notes && ` • ${selectedParty.notes}`}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => openEditForm(selectedParty)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        upsertCommissionParty({
                          ...selectedParty,
                          active: !selectedParty.active,
                        });
                        notify(
                          `${selectedParty.name} ${selectedParty.active ? 'deactivated' : 'reactivated'}`,
                          'info'
                        );
                      }}
                    >
                      <Power className="h-3.5 w-3.5" />
                    </Button>
                    {isOwner && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          const res = deleteCommissionParty(selectedParty.id);
                          if (!res.ok) notify(res.error ?? 'Cannot delete', 'warning');
                          else setSelectedPartyId(null);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--accent-due)]" />
                      </Button>
                    )}
                  </div>
                </div>
              </Card>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <StatCard
                  label={`Daily Supply (${formatDateIN(selectedDate)})`}
                  value={formatQty(selectedSummary.dailySupplyQty)}
                  hint={`Period total: ${formatQty(selectedSummary.totalSuppliedQty)}`}
                />
                <StatCard
                  label="Total Returned"
                  value={formatQty(selectedSummary.totalReturnedQty)}
                  hint={`Credit: ${formatINR(selectedSummary.returnCreditPaise)}`}
                  tone={selectedSummary.totalReturnedQty > 0 ? 'due' : 'default'}
                  icon={<RotateCcw className="h-4 w-4" />}
                />
                <StatCard
                  label="Commission Deduction"
                  value={formatINR(selectedSummary.commissionPaise)}
                  hint={`Gross: ${formatINR(selectedSummary.grossPaise)}`}
                  tone="primary"
                />
                <StatCard
                  label="Net Payable"
                  value={formatINR(selectedSummary.netPayablePaise)}
                  hint={`Prev Bal: ${formatINR(selectedSummary.openingBalancePaise)}`}
                />
                <StatCard
                  label="Total Paid"
                  value={formatINR(selectedSummary.totalPaidPaise)}
                  tone="in"
                  icon={<IndianRupee className="h-4 w-4" />}
                />
                <StatCard
                  label="Pending Balance"
                  value={formatINR(selectedSummary.pendingBalancePaise)}
                  tone={selectedSummary.pendingBalancePaise > 0 ? 'due' : 'in'}
                />
              </div>

              {/* Daily Bulk Supply Entry for Selected Date */}
              <Card className="overflow-hidden">
                <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-2.5 text-sm font-bold text-[var(--ink-primary)]">
                  Daily Bulk Supply — {formatDateIN(selectedDate)}
                </div>
                {activePubs.length === 0 ? (
                  <div className="p-4 text-sm text-[var(--ink-muted)]">
                    No active newspapers configured.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3">
                    {activePubs.map((pub) => {
                      const val = selectedDailySupplyMap.get(pub.id) ?? 0;
                      return (
                        <label
                          key={pub.id}
                          className="flex flex-col gap-1 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-app)] p-2.5 text-xs font-semibold text-[var(--ink-secondary)]"
                        >
                          <span className="truncate text-[var(--ink-primary)]">{pubLabel(pub)}</span>
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={val === 0 ? '' : val}
                            placeholder="0"
                            onChange={(e) => {
                              const next = e.target.value === '' ? 0 : parseInt(e.target.value, 10);
                              if (!Number.isNaN(next)) {
                                setPartyBulkSupplyQty(
                                  selectedDate,
                                  selectedParty.id,
                                  pub.id,
                                  Math.max(0, next)
                                );
                              }
                            }}
                            className="tabular-nums rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-right text-base font-bold text-[var(--ink-primary)]"
                          />
                        </label>
                      );
                    })}
                  </div>
                )}
              </Card>

              {/* Record Payment & Payment History + Returns */}
              <div className="grid gap-4 md:grid-cols-2">
                <Card className="p-4">
                  <div className="mb-3 text-sm font-bold text-[var(--ink-primary)]">
                    Record Party Payment ({formatDateIN(selectedDate)})
                  </div>
                  <form onSubmit={handleRecordPayment} className="space-y-2.5">
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="Amount ₹"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        className="tabular-nums flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base font-bold"
                      />
                      <select
                        value={payMode}
                        onChange={(e) => setPayMode(e.target.value as PaymentMode)}
                        className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm"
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
                        placeholder="Note (optional)"
                        value={payNote}
                        onChange={(e) => setPayNote(e.target.value)}
                        className="flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm"
                      />
                      <Button type="submit" variant="primary" size="sm">
                        Pay
                      </Button>
                    </div>
                  </form>

                  <div className="mt-4 max-h-48 divide-y divide-[var(--border-ledger)] overflow-y-auto text-sm">
                    {selectedPartyPayments.length === 0 ? (
                      <div className="py-2 text-xs text-[var(--ink-muted)]">No payments yet.</div>
                    ) : (
                      selectedPartyPayments.map((pay) => (
                        <div key={pay.id} className="flex items-center justify-between py-2">
                          <div>
                            <div className="font-semibold">
                              {formatDateIN(pay.date)} • {pay.mode.toUpperCase()}
                            </div>
                            {pay.note && (
                              <div className="text-xs text-[var(--ink-muted)]">{pay.note}</div>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums font-bold text-[var(--accent-in)]">
                              {formatINR(pay.amountPaise)}
                            </span>
                            <button
                              type="button"
                              onClick={() => deletePartyPayment(pay.id)}
                              className="cursor-pointer rounded p-1 text-[var(--ink-muted)] hover:text-[var(--accent-due)]"
                              aria-label="Delete party payment"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </Card>

                <Card className="p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-sm font-bold text-[var(--ink-primary)]">
                      Returned Papers (from Returns Module)
                    </span>
                    <Badge tone="neutral">{selectedPartyReturns.length}</Badge>
                  </div>
                  <div className="max-h-60 divide-y divide-[var(--border-ledger)] overflow-y-auto text-sm">
                    {selectedPartyReturns.length === 0 ? (
                      <div className="py-4 text-xs text-[var(--ink-muted)]">
                        No returns logged for this party in this period. Log returns in the Returns screen.
                      </div>
                    ) : (
                      selectedPartyReturns.map((ret) => {
                        const pub = pubMap.get(ret.publicationId);
                        return (
                          <div key={ret.id} className="flex items-center justify-between py-2">
                            <div>
                              <div className="font-semibold">
                                {pub ? pubLabel(pub) : ret.publicationId}
                              </div>
                              <div className="text-xs text-[var(--ink-muted)]">
                                {formatDateIN(ret.date)}
                                {ret.notes ? ` • ${ret.notes}` : ''}
                              </div>
                            </div>
                            <Badge tone="due">{formatQty(ret.quantity)} ret</Badge>
                          </div>
                        );
                      })
                    )}
                  </div>
                </Card>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
