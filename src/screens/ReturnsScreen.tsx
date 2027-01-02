import React, { useMemo, useState } from 'react';
import { Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { buildStandaloneReturnRows, formatDateIN } from '../domain/calculations';
import { formatQty } from '../domain/money';
import type { ReturnSourceType } from '../domain/types';
import { pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, EmptyState, PageHeader, StatCard } from '../components/ui';

export const ReturnsScreen: React.FC = () => {
  const {
    db,
    isOwner,
    selectedDate,
    setSelectedDate,
    setActiveScreen,
    upsertReturnLog,
    deleteReturnLog,
    setEmployeeReturnQty,
    notify,
  } = useApp();

  const [filterDateMode, setFilterDateMode] = useState<'selected' | 'month'>('selected');
  const [sourceFilter, setSourceFilter] = useState<ReturnSourceType | 'all'>('all');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [date, setDate] = useState(selectedDate);
  const [partyId, setPartyId] = useState('');
  const [publicationId, setPublicationId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const activeParties = useMemo(
    () =>
      [...(db.commissionParties ?? [])]
        .filter((p) => p.active && !p.deletedAt)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [db.commissionParties]
  );
  const activePubs = useMemo(
    () =>
      [...db.publications]
        .filter((p) => p.active && !p.deletedAt)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [db.publications]
  );

  const effectivePartyId = activeParties.some((p) => p.id === partyId)
    ? partyId
    : (activeParties[0]?.id ?? '');
  const effectivePubId = activePubs.some((p) => p.id === publicationId)
    ? publicationId
    : (activePubs[0]?.id ?? '');

  const rows = useMemo(() => {
    const base = buildStandaloneReturnRows(
      filterDateMode === 'selected' ? selectedDate : null,
      sourceFilter,
      db
    );
    if (filterDateMode === 'month') {
      const monthPrefix = selectedDate.slice(0, 7);
      return base.filter((r) => r.entry.date.startsWith(monthPrefix));
    }
    return base;
  }, [db, filterDateMode, selectedDate, sourceFilter]);

  const totals = useMemo(() => {
    let empQty = 0;
    let partyQty = 0;
    for (const r of rows) {
      if (r.entry.sourceType === 'employee') empQty += r.entry.quantity;
      else partyQty += r.entry.quantity;
    }
    return {
      totalQty: empQty + partyQty,
      empQty,
      partyQty,
      count: rows.length,
    };
  }, [rows]);

  const resetForm = () => {
    setEditingId(null);
    setDate(selectedDate);
    setQuantity('');
    setNotes('');
    setFormError(null);
  };

  // Strictly adds Bulk Commission Party returns manually (Employee returns flow in automatically from Supply Sheet)
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!effectivePartyId) {
      setFormError('No active Bulk Parties found. Add a Party first in the Parties screen.');
      return;
    }
    if (!effectivePubId) {
      setFormError('No active newspapers found. Configure a newspaper first.');
      return;
    }
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      setFormError('Returned quantity must be a whole number greater than 0.');
      return;
    }

    const res = upsertReturnLog({
      id: editingId ?? undefined,
      date: date || selectedDate,
      sourceType: 'party',
      sourceId: effectivePartyId,
      publicationId: effectivePubId,
      quantity: qty,
      notes,
    });
    if (!res.ok) {
      setFormError(res.error ?? 'Could not save party return.');
      return;
    }
    notify(editingId ? 'Party return updated' : 'Party return logged', 'success');
    resetForm();
  };

  return (
    <div>
      <PageHeader
        title="Returns"
        subtitle="Add Bulk Party returns here • Employee returns from the Supply Sheet automatically appear below."
      />

      <div className="mb-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard
          label="Total Returned Copies"
          value={formatQty(totals.totalQty)}
          tone="due"
          icon={<RotateCcw className="h-4 w-4" />}
        />
        <StatCard label="From Bulk Parties" value={formatQty(totals.partyQty)} tone="primary" />
        <StatCard
          label="From Employees (Supply Sheet)"
          value={formatQty(totals.empQty)}
          tone="default"
        />
        <StatCard label="Return Entries" value={formatQty(totals.count)} tone="default" />
      </div>

      {/* Add Party Return Form (Parties ONLY) */}
      <Card className="mb-5 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[var(--ink-primary)]">
              {editingId ? 'Edit Party Return Entry' : 'Add Party Return'}
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Bulk Party returns only • To record Employee returns, enter them in the Supply Sheet and they auto-sync here.
            </p>
          </div>
          {editingId && (
            <Button size="sm" variant="ghost" onClick={resetForm}>
              <X className="h-4 w-4" />
              Cancel Edit
            </Button>
          )}
        </div>
        {formError && (
          <div className="mb-3 rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-3 py-2 text-sm text-[var(--accent-due)]">
            {formError}
          </div>
        )}
        <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-12">
          <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-2">
            Date
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-4">
            Bulk Party *
            <select
              value={effectivePartyId}
              onChange={(e) => setPartyId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm font-semibold"
            >
              {activeParties.length === 0 ? (
                <option value="">No active parties yet (add in Parties)</option>
              ) : (
                activeParties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.location ? ` (${p.location})` : ''}
                  </option>
                ))
              )}
            </select>
          </label>
          <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-2">
            Newspaper
            <select
              value={effectivePubId}
              onChange={(e) => setPublicationId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm"
            >
              {activePubs.map((pub) => (
                <option key={pub.id} value={pub.id}>
                  {pubLabel(pub)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-1">
            Qty *
            <input
              type="number"
              min={1}
              step={1}
              placeholder="0"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="tabular-nums mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-2 text-right text-base font-bold"
            />
          </label>
          <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-3">
            Notes (optional)
            <div className="mt-1 flex gap-1.5">
              <input
                type="text"
                placeholder="Reason..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm"
              />
              <Button type="submit" variant="primary" size="md">
                <Plus className="h-4 w-4" />
                {editingId ? 'Save' : 'Add'}
              </Button>
            </div>
          </label>
        </form>
      </Card>

      {/* Filter & Returns Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3 text-sm font-semibold">
          <div className="flex gap-1.5">
            <Button
              size="sm"
              variant={filterDateMode === 'selected' ? 'primary' : 'secondary'}
              onClick={() => setFilterDateMode('selected')}
            >
              Day ({formatDateIN(selectedDate)})
            </Button>
            <Button
              size="sm"
              variant={filterDateMode === 'month' ? 'primary' : 'secondary'}
              onClick={() => setFilterDateMode('month')}
            >
              Full Month ({selectedDate.slice(0, 7)})
            </Button>
          </div>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as ReturnSourceType | 'all')}
            aria-label="Filter returns source"
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-sm"
          >
            <option value="all">All (Parties + Employees)</option>
            <option value="party">Bulk Parties Only</option>
            <option value="employee">Employees (From Employees)</option>
          </select>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            title="No returns recorded"
            description="Add a Bulk Party return above, or enter Employee returns inside Employees."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-[var(--border-strong)] bg-[var(--bg-app)] font-bold text-[var(--ink-secondary)]">
                <tr>
                  <th className="px-4 py-2.5 text-left">Date</th>
                  <th className="px-3 py-2.5 text-left">Source</th>
                  <th className="px-3 py-2.5 text-left">Name</th>
                  <th className="px-3 py-2.5 text-left">Newspaper</th>
                  <th className="px-3 py-2.5 text-right">Returned Qty</th>
                  <th className="px-3 py-2.5 text-left">Notes / Origin</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                {rows.map(({ entry, sourceName, publicationName, isFromSupplySheet }) => (
                  <tr key={`${entry.sourceType}-${entry.id}`} className="hover:bg-[var(--bg-app)]">
                    <td className="tabular-nums px-4 py-2.5 whitespace-nowrap">
                      {formatDateIN(entry.date)}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={entry.sourceType === 'party' ? 'primary' : 'neutral'}>
                        {entry.sourceType === 'party' ? 'Party' : 'Employee'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-[var(--ink-primary)]">
                      {sourceName}
                    </td>
                    <td className="px-3 py-2.5">{publicationName}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--accent-due)]">
                      {formatQty(entry.quantity)}
                    </td>
                    <td className="px-3 py-2.5 text-[var(--ink-secondary)]">
                      {isFromSupplySheet ? (
                        <Badge tone="in">Auto-added from Employees</Badge>
                      ) : (
                        entry.notes || '—'
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      {isFromSupplySheet ? (
                        <>
                          {isOwner && (
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Edit in Employees"
                              onClick={() => {
                                setSelectedDate(entry.date);
                                setActiveScreen('employees');
                              }}
                            >
                              <Pencil className="h-4 w-4 text-[var(--accent-primary)]" />
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Remove return"
                            onClick={() => {
                              setEmployeeReturnQty(
                                entry.date,
                                entry.sourceId,
                                entry.publicationId,
                                0
                              );
                              notify('Removed employee return', 'info');
                            }}
                          >
                            <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setEditingId(entry.id);
                              setDate(entry.date);
                              setPartyId(entry.sourceId);
                              setPublicationId(entry.publicationId);
                              setQuantity(String(entry.quantity));
                              setNotes(entry.notes ?? '');
                            }}
                            aria-label="Edit return entry"
                          >
                            <Pencil className="h-4 w-4 text-[var(--accent-primary)]" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => deleteReturnLog(entry.id)}
                            aria-label="Delete return entry"
                          >
                            <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                          </Button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
