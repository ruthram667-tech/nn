import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  computeCashBookOpeningForDate,
  computeCashBookSummary,
  computeExtrasSummary,
  formatDateIN,
  getMonthEndISO,
} from '../domain/calculations';
import { formatINR, paiseToRupeesInput, rupeesToPaise } from '../domain/money';
import type { CashBookEntry, CashBookHead } from '../domain/types';
import { STRINGS, headLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, EmptyState, PageHeader, StatCard } from '../components/ui';

export const CashBookScreen: React.FC = () => {
  const {
    db,
    selectedDate,
    addCashEntry,
    updateCashEntry,
    deleteCashEntry,
    upsertCashHead,
    deleteCashHead,
    updateSettings,
    notify,
  } = useApp();

  const [fromDate, setFromDate] = useState(selectedDate.slice(0, 7) + '-01');
  const [toDate, setToDate] = useState(() => getMonthEndISO(selectedDate));
  const [filterHeadId, setFilterHeadId] = useState<string>('all');
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [entryDate, setEntryDate] = useState<string>(selectedDate);
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [headId, setHeadId] = useState<string>(db.cashHeads[1]?.id ?? db.cashHeads[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');

  const [showManageHeads, setShowManageHeads] = useState(false);
  const [editingHeadId, setEditingHeadId] = useState<string | null>(null);
  const [newHeadName, setNewHeadName] = useState('');
  const [newHeadCategory, setNewHeadCategory] = useState<CashBookHead['category']>('other');

  const headById = useMemo(
    () => new Map(db.cashHeads.map((h) => [h.id, h])),
    [db.cashHeads]
  );

  const effectiveHeadId = headById.has(headId)
    ? headId
    : (db.cashHeads[1]?.id ?? db.cashHeads[0]?.id ?? '');

  // Keep entryDate and month window synced when the top Date Picker changes month/day
  useEffect(() => {
    if (!editingEntryId) {
      setEntryDate(selectedDate);
    }
    const monthStart = selectedDate.slice(0, 7) + '-01';
    if (fromDate.slice(0, 7) !== selectedDate.slice(0, 7)) {
      setFromDate(monthStart);
      setToDate(getMonthEndISO(selectedDate));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  const filteredEntries = useMemo(
    () =>
      db.cashEntries
        .filter((e) => e.date >= fromDate && e.date <= toDate)
        .filter((e) => filterHeadId === 'all' || e.headId === filterHeadId)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
    [db.cashEntries, fromDate, toDate, filterHeadId]
  );

  const periodOpeningPaise = useMemo(
    () =>
      computeCashBookOpeningForDate(
        fromDate,
        db.settings.cashBookOpeningBalancePaise,
        db.cashEntries
      ),
    [fromDate, db.settings.cashBookOpeningBalancePaise, db.cashEntries]
  );

  const summary = useMemo(
    () => computeCashBookSummary(filteredEntries, db.cashHeads, periodOpeningPaise),
    [filteredEntries, db.cashHeads, periodOpeningPaise]
  );

  const handleSubmitEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const paise = rupeesToPaise(amount);
    if (paise <= 0 || !effectiveHeadId) {
      notify('Select a head and enter a valid amount.', 'warning');
      return;
    }
    const head = headById.get(effectiveHeadId);
    const desc = description.trim() || (head ? headLabel(head) : '');
    if (editingEntryId) {
      const existing = db.cashEntries.find((c) => c.id === editingEntryId);
      if (
        existing &&
        updateCashEntry({
          ...existing,
          date: entryDate || selectedDate,
          type,
          headId: effectiveHeadId,
          description: desc,
          amountPaise: paise,
        })
      ) {
        setEditingEntryId(null);
        setAmount('');
        setDescription('');
        notify('Cash entry updated', 'success');
      }
      return;
    }
    if (
      addCashEntry({
        date: entryDate || selectedDate,
        type,
        headId: effectiveHeadId,
        description: desc,
        amountPaise: paise,
      })
    ) {
      setAmount('');
      setDescription('');
      notify('Cash entry added', 'success');
    }
  };

  const loadEntryForEdit = (entry: CashBookEntry) => {
    setEditingEntryId(entry.id);
    setEntryDate(entry.date);
    setType(entry.type);
    setHeadId(entry.headId);
    setAmount(paiseToRupeesInput(entry.amountPaise));
    setDescription(entry.description);
  };

  const handleSaveHead = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newHeadName.trim();
    if (!name) return;
    const id = editingHeadId ?? `head-${Date.now()}`;
    upsertCashHead({
      id,
      nameTa: name,
      nameEn: name,
      category: newHeadCategory,
      defaultType: type,
      active: true,
    });
    setHeadId(id);
    setEditingHeadId(null);
    setNewHeadName('');
    notify(editingHeadId ? 'Head updated' : 'Head added', 'success');
  };

  const cashBookExtras = useMemo(() => {
    const res = computeExtrasSummary(fromDate, toDate, db);
    return res.items.filter((i) => i.extra.target === 'cashbook');
  }, [db, fromDate, toDate]);

  return (
    <div>
      <PageHeader title={STRINGS.cashbook.title} subtitle={STRINGS.cashbook.subtitle} />

      {cashBookExtras.length > 0 && (
        <Card className="mb-4 p-3.5">
          <div className="mb-2 text-xs font-bold uppercase tracking-wide text-[var(--ink-muted)]">
            Scheduled Extras for {formatDateIN(fromDate)} – {formatDateIN(toDate)}
          </div>
          <div className="flex flex-wrap gap-2">
            {cashBookExtras.map(({ extra, occurrences, totalPaise }) => (
              <div
                key={extra.id}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-app)] px-3 py-1.5 text-sm"
              >
                <span className="font-semibold">{extra.name}</span>
                <Badge tone={extra.type === 'income' ? 'in' : 'due'}>{extra.type}</Badge>
                <span className="tabular-nums font-bold">{formatINR(totalPaise)}</span>
                {occurrences > 1 && (
                  <span className="text-xs text-[var(--ink-muted)]">({occurrences}×)</span>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="p-5">
          <div className="text-sm font-semibold text-[var(--ink-secondary)]">
            {STRINGS.cashbook.openingCash} (Base ₹)
          </div>
          <input
            type="number"
            step="0.01"
            value={
              db.settings.cashBookOpeningBalancePaise === 0
                ? ''
                : paiseToRupeesInput(db.settings.cashBookOpeningBalancePaise)
            }
            placeholder="0"
            onChange={(e) =>
              updateSettings(
                { cashBookOpeningBalancePaise: rupeesToPaise(e.target.value) },
                'Updated cash book opening balance'
              )
            }
            className="tabular-nums mt-2 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-app)] px-3 py-1.5 text-right text-2xl font-bold text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)]"
          />
          {periodOpeningPaise !== db.settings.cashBookOpeningBalancePaise && (
            <div className="mt-2 text-right text-xs font-medium text-[var(--ink-muted)]">
              On {formatDateIN(fromDate)}: {formatINR(periodOpeningPaise)} (incl. earlier entries)
            </div>
          )}
        </Card>
        <StatCard
          label={STRINGS.cashbook.income}
          value={formatINR(summary.totalIncomePaise)}
          tone="in"
          icon={<ArrowDownLeft className="h-5 w-5" />}
        />
        <StatCard
          label={STRINGS.cashbook.expense}
          value={formatINR(summary.totalExpensePaise)}
          tone="due"
          icon={<ArrowUpRight className="h-5 w-5" />}
        />
        <StatCard
          label={STRINGS.cashbook.closingCash}
          value={formatINR(summary.closingBalancePaise)}
          tone="primary"
        />
      </div>

      {/* Add / Edit Entry */}
      <Card className="mb-5 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-base font-bold text-[var(--ink-primary)]">
            {editingEntryId
              ? 'Edit Cash Entry'
              : `${STRINGS.cashbook.addEntry} (${formatDateIN(selectedDate)})`}
          </div>
          <div className="flex gap-2">
            {editingEntryId && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditingEntryId(null);
                  setAmount('');
                  setDescription('');
                }}
              >
                {STRINGS.cancel}
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => setShowManageHeads((v) => !v)}>
              <Plus className="h-4 w-4" />
              {STRINGS.cashbook.manageHeads}
            </Button>
          </div>
        </div>

        {showManageHeads && (
          <div className="mb-4 space-y-3 rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-subtle)] p-3">
            <form onSubmit={handleSaveHead} className="grid gap-2 sm:grid-cols-12">
              <input
                type="text"
                placeholder="Head name"
                value={newHeadName}
                onChange={(e) => setNewHeadName(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-base sm:col-span-6"
              />
              <select
                value={newHeadCategory}
                onChange={(e) => setNewHeadCategory(e.target.value as CashBookHead['category'])}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-sm sm:col-span-4"
              >
                <option value="bank">Bank</option>
                <option value="hand_loan">Hand Loan</option>
                <option value="person">Person</option>
                <option value="place">Place / Route</option>
                <option value="collection">Collection</option>
                <option value="expense">Expense</option>
                <option value="other">Other</option>
              </select>
              <Button type="submit" size="sm" variant="primary" className="sm:col-span-2">
                {editingHeadId ? STRINGS.save : STRINGS.add}
              </Button>
            </form>
            <div className="flex flex-wrap gap-2">
              {db.cashHeads.map((h) => (
                <div
                  key={h.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-elevated)] px-3 py-1 text-sm"
                >
                  <span className="font-semibold">{headLabel(h)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingHeadId(h.id);
                      setNewHeadName(headLabel(h));
                      setNewHeadCategory(h.category);
                    }}
                    className="cursor-pointer text-[var(--accent-primary)]"
                    aria-label="Edit head"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Delete head "${headLabel(h)}"?`)) deleteCashHead(h.id);
                    }}
                    className="cursor-pointer text-[var(--accent-due)]"
                    aria-label="Delete head"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmitEntry} className="grid gap-3 sm:grid-cols-12">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
              Type
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as 'income' | 'expense')}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base font-semibold"
            >
              <option value="income">{STRINGS.cashbook.income}</option>
              <option value="expense">{STRINGS.cashbook.expense}</option>
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
              {STRINGS.cashbook.head}
            </label>
            <select
              value={effectiveHeadId}
              onChange={(e) => {
                setHeadId(e.target.value);
                const h = headById.get(e.target.value);
                if (h) setType(h.defaultType);
              }}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base"
            >
              {db.cashHeads
                .filter((h) => h.active)
                .map((h) => (
                  <option key={h.id} value={h.id}>
                    {headLabel(h)}
                  </option>
                ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
              {STRINGS.cashbook.description}
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description..."
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
              {STRINGS.amount} (₹)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="tabular-nums w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base font-bold"
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <Button type="submit" variant="primary" className="w-full">
              {editingEntryId ? STRINGS.save : STRINGS.add}
            </Button>
          </div>
        </form>
      </Card>

      {/* Filters & Entries Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3 text-sm font-semibold">
          <label className="flex items-center gap-1.5">
            {STRINGS.cashbook.fromDate}:
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 text-sm"
            />
          </label>
          <label className="flex items-center gap-1.5">
            {STRINGS.cashbook.toDate}:
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 text-sm"
            />
          </label>
          <select
            value={filterHeadId}
            onChange={(e) => setFilterHeadId(e.target.value)}
            className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-sm"
          >
            <option value="all">{STRINGS.cashbook.allHeads}</option>
            {db.cashHeads.map((h) => (
              <option key={h.id} value={h.id}>
                {headLabel(h)}
              </option>
            ))}
          </select>
        </div>

        {filteredEntries.length === 0 ? (
          <EmptyState
            title="No cash book entries in this range"
            description="Record an income or expense entry using the form above."
          />
        ) : (
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full text-base">
              <thead className="sticky top-0 border-b border-[var(--border-strong)] bg-[var(--bg-app)] text-sm font-bold text-[var(--ink-secondary)]">
                <tr>
                  <th className="px-4 py-2.5 text-left">{STRINGS.date}</th>
                  <th className="px-3 py-2.5 text-left">{STRINGS.cashbook.head}</th>
                  <th className="px-3 py-2.5 text-left">{STRINGS.cashbook.description}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.cashbook.income}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.cashbook.expense}</th>
                  <th className="w-24 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                {filteredEntries.map((entry) => {
                  const head = headById.get(entry.headId);
                  return (
                    <tr key={entry.id} className="hover:bg-[var(--bg-app)]">
                      <td className="tabular-nums px-4 py-2.5 whitespace-nowrap">
                        {formatDateIN(entry.date)}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge tone={entry.type === 'income' ? 'in' : 'due'}>
                          {head ? headLabel(head) : entry.headId}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5">{entry.description}</td>
                      <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--accent-in)]">
                        {entry.type === 'income' ? formatINR(entry.amountPaise) : '—'}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--accent-due)]">
                        {entry.type === 'expense' ? formatINR(entry.amountPaise) : '—'}
                      </td>
                      <td className="px-2 py-2.5 text-center whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => loadEntryForEdit(entry)}
                          aria-label="Edit entry"
                        >
                          <Pencil className="h-4 w-4 text-[var(--accent-primary)]" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            if (window.confirm(`Delete "${entry.description}" (${formatINR(entry.amountPaise)})?`)) {
                              deleteCashEntry(entry.id);
                            }
                          }}
                          aria-label="Delete entry"
                        >
                          <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
