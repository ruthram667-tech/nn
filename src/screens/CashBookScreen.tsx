import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import {
  computeCashBookOpeningForDate,
  computeCashBookSummary,
  computeExtrasSummary,
  formatDateIN,
  getMonthEndISO,
} from '../domain/calculations';
import { formatINR, paiseToRupeesInput, rupeesToPaise } from '../domain/money';
import type { CashBookEntry } from '../domain/types';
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
    updateSettings,
    notify,
  } = useApp();

  const [viewMode, setViewMode] = useState<'day' | 'month'>('day');
  const [fromDate, setFromDate] = useState(selectedDate);
  const [toDate, setToDate] = useState(selectedDate);
  const [headFilter, setHeadFilter] = useState('');

  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [entryDate, setEntryDate] = useState<string>(selectedDate);
  const [type, setType] = useState<'income' | 'expense'>('expense');
  // Section 7: Free-text editable <input type="text" /> for Head (no fixed dropdowns / presets)
  const [headText, setHeadText] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [showBaseOpeningEdit, setShowBaseOpeningEdit] = useState(false);

  const headById = useMemo(
    () => new Map(db.cashHeads.map((h) => [h.id, h])),
    [db.cashHeads]
  );

  const resolveHeadLabel = (entry: CashBookEntry): string => {
    if (entry.headName?.trim()) return entry.headName.trim();
    const legacy = entry.headId ? headById.get(entry.headId) : undefined;
    if (legacy) return headLabel(legacy);
    return entry.headId || 'General';
  };

  // Sync window with top Date Picker cleanly
  useEffect(() => {
    if (!editingEntryId) {
      setEntryDate(selectedDate);
    }
    if (viewMode === 'day') {
      setFromDate(selectedDate);
      setToDate(selectedDate);
    } else {
      setFromDate(`${selectedDate.slice(0, 7)}-01`);
      setToDate(getMonthEndISO(selectedDate));
    }
  }, [editingEntryId, selectedDate, viewMode]);

  const activeFromDate = viewMode === 'day' ? selectedDate : fromDate;
  const activeToDate = viewMode === 'day' ? selectedDate : toDate;

  const filteredEntries = useMemo(() => {
    const q = headFilter.trim().toLowerCase();
    return db.cashEntries
      .filter((e) => !e.deletedAt && e.date >= activeFromDate && e.date <= activeToDate)
      .filter((e) => {
        if (!q) return true;
        const h = resolveHeadLabel(e).toLowerCase();
        return h.includes(q) || e.description.toLowerCase().includes(q);
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFromDate, activeToDate, db.cashEntries, db.cashHeads, headFilter]);

  // Continuous automatic daily Opening Balance (Day 1 Closing -> Day 2 Opening)
  const periodOpeningPaise = useMemo(
    () =>
      computeCashBookOpeningForDate(
        activeFromDate,
        db.settings.cashBookOpeningBalancePaise,
        db.cashEntries
      ),
    [activeFromDate, db.settings.cashBookOpeningBalancePaise, db.cashEntries]
  );

  const summary = useMemo(
    () => computeCashBookSummary(filteredEntries, db.cashHeads, periodOpeningPaise),
    [filteredEntries, db.cashHeads, periodOpeningPaise]
  );

  const handleSubmitEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHead = headText.trim();
    const paise = rupeesToPaise(amount);
    if (!cleanHead || paise <= 0) {
      notify('Type a Head name and enter a valid amount.', 'warning');
      return;
    }
    const desc = description.trim() || cleanHead;

    if (editingEntryId) {
      const existing = db.cashEntries.find((c) => c.id === editingEntryId);
      if (
        existing &&
        updateCashEntry({
          ...existing,
          date: entryDate || selectedDate,
          type,
          headId: existing.headId || '',
          headName: cleanHead,
          description: desc,
          amountPaise: paise,
        })
      ) {
        setEditingEntryId(null);
        setHeadText('');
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
        headId: '',
        headName: cleanHead,
        source: 'manual',
        description: desc,
        amountPaise: paise,
      })
    ) {
      setHeadText('');
      setAmount('');
      setDescription('');
      notify('Cash entry added', 'success');
    }
  };

  const loadEntryForEdit = (entry: CashBookEntry) => {
    if (entry.source === 'purchase_sales') {
      notify('Purchase synced income updates automatically from Purchase screen.', 'info');
      return;
    }
    setEditingEntryId(entry.id);
    setEntryDate(entry.date);
    setType(entry.type);
    setHeadText(resolveHeadLabel(entry));
    setAmount(paiseToRupeesInput(entry.amountPaise));
    setDescription(entry.description);
  };

  const cashBookExtras = useMemo(() => {
    const res = computeExtrasSummary(activeFromDate, activeToDate, db);
    return res.items.filter((i) => i.extra.target === 'cashbook');
  }, [db, activeFromDate, activeToDate]);

  return (
    <div>
      <PageHeader
        title={`${STRINGS.cashbook.title} — ${formatDateIN(selectedDate)}`}
        subtitle="Auto-carries previous day closing balance into opening balance • Free-text Heads • Auto-syncs Purchase sales to Income."
        actions={
          <div className="flex gap-1.5">
            <Button
              size="sm"
              variant={viewMode === 'day' ? 'primary' : 'secondary'}
              onClick={() => setViewMode('day')}
            >
              Day View
            </Button>
            <Button
              size="sm"
              variant={viewMode === 'month' ? 'primary' : 'secondary'}
              onClick={() => setViewMode('month')}
            >
              Month Range
            </Button>
          </div>
        }
      />

      {cashBookExtras.length > 0 && (
        <Card className="mb-4 p-3.5">
          <div className="mb-2 text-xs font-bold uppercase tracking-wide text-[var(--ink-muted)]">
            Scheduled Extras ({formatDateIN(activeFromDate)} – {formatDateIN(activeToDate)})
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

      {/* 4 Summary Cards with Automatic Continuous Daily Opening Balance */}
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-[var(--ink-secondary)]">
              Opening Balance
            </div>
            <button
              type="button"
              onClick={() => setShowBaseOpeningEdit((v) => !v)}
              className="cursor-pointer text-xs font-semibold text-[var(--accent-primary)] hover:underline"
            >
              {showBaseOpeningEdit ? 'Hide Base' : 'Initial Float'}
            </button>
          </div>
          <div className="tabular-nums mt-2 text-2xl font-bold text-[var(--ink-primary)]">
            {formatINR(summary.openingBalancePaise)}
          </div>
          <div className="mt-1 text-xs text-[var(--ink-muted)]">
            Auto-carried before {formatDateIN(activeFromDate)}
          </div>
          {showBaseOpeningEdit && (
            <label className="mt-3 block border-t border-[var(--border-ledger)] pt-2 text-xs text-[var(--ink-secondary)]">
              Base Starting Cash (₹)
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
                className="tabular-nums mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-app)] px-2.5 py-1 text-right text-sm font-bold text-[var(--ink-primary)]"
              />
            </label>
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
          hint="Auto-carries into next day Opening"
          tone="primary"
        />
      </div>

      {/* Add / Edit Entry with Manual Text Head Input */}
      <Card className="mb-5 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-base font-bold text-[var(--ink-primary)]">
            {editingEntryId
              ? 'Edit Cash Entry'
              : `${STRINGS.cashbook.addEntry} (${formatDateIN(entryDate || selectedDate)})`}
          </div>
          {editingEntryId && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditingEntryId(null);
                setHeadText('');
                setAmount('');
                setDescription('');
              }}
            >
              {STRINGS.cancel}
            </Button>
          )}
        </div>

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
              {STRINGS.cashbook.head} *
            </label>
            <input
              type="text"
              required
              value={headText}
              onChange={(e) => setHeadText(e.target.value)}
              placeholder="Type custom Head (e.g., Fuel, Bank, Tea)..."
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base text-[var(--ink-primary)]"
            />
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
          {viewMode === 'month' && (
            <>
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
            </>
          )}
          <input
            type="text"
            value={headFilter}
            onChange={(e) => setHeadFilter(e.target.value)}
            placeholder="Filter by Head or Description..."
            className="min-w-[220px] flex-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-sm font-normal"
          />
        </div>

        {filteredEntries.length === 0 ? (
          <EmptyState
            title="No cash book entries for this date"
            description="Type any custom Head name above to record Income or Expense, or record Direct Sales on the Purchase screen."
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
                  const isPurchaseSync = entry.source === 'purchase_sales';
                  return (
                    <tr key={entry.id} className="hover:bg-[var(--bg-app)]">
                      <td className="tabular-nums px-4 py-2.5 whitespace-nowrap">
                        {formatDateIN(entry.date)}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={entry.type === 'income' ? 'in' : 'due'}>
                            {resolveHeadLabel(entry)}
                          </Badge>
                          {isPurchaseSync && (
                            <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                              <RefreshCw className="h-3 w-3 text-[var(--accent-primary)]" />
                              Auto-synced
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">{entry.description}</td>
                      <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--accent-in)]">
                        {entry.type === 'income' ? formatINR(entry.amountPaise) : '—'}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--accent-due)]">
                        {entry.type === 'expense' ? formatINR(entry.amountPaise) : '—'}
                      </td>
                      <td className="px-2 py-2.5 text-center whitespace-nowrap">
                        {!isPurchaseSync && (
                          <>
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
                                if (
                                  window.confirm(
                                    `Delete "${entry.description}" (${formatINR(entry.amountPaise)})?`
                                  )
                                ) {
                                  deleteCashEntry(entry.id);
                                }
                              }}
                              aria-label="Delete entry"
                            >
                              <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                            </Button>
                          </>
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
    </div>
  );
};
