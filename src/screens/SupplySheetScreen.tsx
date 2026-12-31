import React, { useMemo, useRef, useState } from 'react';
import { Check, Pencil, Plus, Printer, Search, Trash2, X } from 'lucide-react';
import { computeStockSummary, formatDateIN } from '../domain/calculations';
import { formatQty } from '../domain/money';
import { STRINGS, partyLabel, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { printWithMode } from '../utils/export';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';

export const SupplySheetScreen: React.FC = () => {
  const {
    db,
    isOwner,
    selectedDate,
    setSupplyQty,
    setReturnQty,
    addPartyByName,
    renameParty,
    deleteParty,
    clearDaySupplies,
    notify,
  } = useApp();

  const [query, setQuery] = useState('');
  const [newName, setNewName] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [editingPartyId, setEditingPartyId] = useState<string | null>(null);
  const [editNameValue, setEditNameValue] = useState('');
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const cellRefs = useRef<Map<string, HTMLInputElement | null>>(new Map());

  const pubs = useMemo(
    () => [...db.publications].filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [db.publications]
  );

  // Exclude archived parties; keep old isHome entries intact in storage
  const parties = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...db.parties]
      .filter((p) => p.active && !p.isHome)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .filter(
        (p) =>
          !q ||
          p.nameEn.toLowerCase().includes(q) ||
          p.nameTa.toLowerCase().includes(q) ||
          p.area.toLowerCase().includes(q)
      );
  }, [db.parties, query]);

  const supplyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of db.supplies) {
      if (s.date === selectedDate) map.set(`${s.partyId}::${s.publicationId}`, s.quantity);
    }
    return map;
  }, [db.supplies, selectedDate]);

  const returnMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of db.returns) {
      if (r.date === selectedDate) map.set(`${r.partyId}::${r.publicationId}`, r.quantity);
    }
    return map;
  }, [db.returns, selectedDate]);

  const stock = useMemo(
    () =>
      computeStockSummary(
        selectedDate,
        db.publications,
        db.purchases,
        db.supplies,
        db.returns,
        db.parties,
        db.rateRules,
        db.settings
      ),
    [selectedDate, db]
  );

  const stockByPub = useMemo(
    () => new Map(stock.rows.map((r) => [r.publication.id, r])),
    [stock.rows]
  );

  const suggestions = useMemo(() => {
    const needle = newName.trim().toLowerCase();
    const activeNames = new Set(parties.map((p) => partyLabel(p).toLowerCase()));
    return db.partyNameHistory
      .filter((name) => !activeNames.has(name.trim().toLowerCase()))
      .filter((name) => !needle || name.toLowerCase().includes(needle))
      .slice(0, 8);
  }, [db.partyNameHistory, newName, parties]);

  // Flat row list: for each party -> row 2*i = Supplied, row 2*i+1 = Return
  const totalGridRows = parties.length * 2;

  const focusCell = (rowIdx: number, colIdx: number) => {
    if (rowIdx < 0 || rowIdx >= totalGridRows || colIdx < 0 || colIdx >= pubs.length) return;
    const party = parties[Math.floor(rowIdx / 2)];
    const kind = rowIdx % 2 === 0 ? 'sup' : 'ret';
    const el = cellRefs.current.get(`${kind}::${party.id}::${pubs[colIdx].id}`);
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

  const handleAddName = (nameToAdd: string) => {
    const trimmed = nameToAdd.trim();
    if (!trimmed) return;
    addPartyByName(trimmed);
    setNewName('');
    setShowSuggestions(false);
    notify(`Added "${trimmed}"`, 'success');
  };

  const handleDeleteParty = (partyId: string, label: string) => {
    if (!isOwner) return;
    if (!window.confirm(`Delete "${label}"?`)) return;
    deleteParty(partyId);
  };

  const handleRenameSubmit = (partyId: string) => {
    if (!editNameValue.trim()) return;
    renameParty(partyId, editNameValue);
    setEditingPartyId(null);
    setEditNameValue('');
  };

  const handleClearDay = () => {
    if (!window.confirm(`Clear all supplied and return entries for ${formatDateIN(selectedDate)}?`)) {
      return;
    }
    clearDaySupplies(selectedDate);
  };

  return (
    <div>
      <PageHeader
        title={`${STRINGS.supply.title} — ${formatDateIN(selectedDate)}`}
        subtitle={STRINGS.supply.subtitle}
        actions={
          <>
            {parties.length > 0 && (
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
            placeholder={STRINGS.search}
            className="w-60 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1.5 pl-9 pr-3 text-base text-[var(--ink-primary)]"
          />
        </div>
        <span className="text-xs font-medium text-[var(--ink-muted)]">
          {STRINGS.supply.keyboardHint}
        </span>
      </div>

      {/* Print Heading */}
      <div className="print-only mb-3">
        <h2 className="text-lg font-bold">
          {db.settings.agencyNameEn} — {STRINGS.supply.title} ({formatDateIN(selectedDate)})
        </h2>
      </div>

      <Card className="print-surface overflow-hidden">
        {/* Add Name Row with Autocomplete */}
        <div className="no-print relative border-b border-[var(--border-ledger)] bg-[var(--accent-soft)]/70 p-3">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              handleAddName(newName);
            }}
          >
            <div className="relative min-w-[240px] flex-1">
              <input
                ref={addInputRef}
                type="text"
                value={newName}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => window.setTimeout(() => setShowSuggestions(false), 150)}
                onChange={(e) => {
                  setNewName(e.target.value);
                  setShowSuggestions(true);
                }}
                placeholder="+ Add name (type or pick from previous names)..."
                list="party-name-history"
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-base font-medium text-[var(--ink-primary)] focus:border-[var(--accent-primary)]"
              />
              <datalist id="party-name-history">
                {db.partyNameHistory.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
              {showSuggestions && suggestions.length > 0 && (
                <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)]">
                  {suggestions.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleAddName(name);
                      }}
                      className="block w-full cursor-pointer px-3.5 py-2 text-left text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--accent-soft)]"
                    >
                      {name}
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

        {parties.length === 0 ? (
          <EmptyState
            title="No parties added yet"
            description="Start by adding your first party or line name above. Previously used names appear automatically."
            actionLabel="+ Add name"
            onAction={() => addInputRef.current?.focus()}
          />
        ) : (
          <div className="max-h-[68vh] overflow-auto">
            <table className="w-full border-collapse text-base">
              <thead className="sticky top-0 z-20 border-b border-[var(--border-strong)] bg-[var(--bg-subtle)] text-sm font-bold text-[var(--ink-primary)]">
                <tr>
                  <th className="sticky left-0 z-30 min-w-[220px] border-r border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-3 text-left">
                    {STRINGS.supply.partyCol}
                  </th>
                  <th className="min-w-[84px] border-r border-[var(--border-ledger)] px-2 py-3 text-center">
                    Row
                  </th>
                  {pubs.map((pub) => {
                    const st = stockByPub.get(pub.id);
                    return (
                      <th
                        key={pub.id}
                        className="min-w-[80px] border-r border-[var(--border-ledger)] px-2 py-2.5 text-center"
                      >
                        <div className="truncate font-bold">{pubLabel(pub)}</div>
                        <div className="tabular-nums mt-0.5 text-xs font-medium text-[var(--ink-muted)]">
                          ₹{((st?.ratePaise ?? 0) / 100).toString()}
                        </div>
                      </th>
                    );
                  })}
                  <th className="min-w-[92px] bg-[var(--bg-subtle)] px-3 py-3 text-right">
                    {STRINGS.total} / {STRINGS.supply.netCol}
                  </th>
                </tr>
              </thead>

              <tbody>
                {parties.map((party, pIdx) => {
                  const supRowIdx = pIdx * 2;
                  const retRowIdx = pIdx * 2 + 1;
                  const label = partyLabel(party);

                  const partySupplied = pubs.reduce(
                    (s, pub) => s + (supplyMap.get(`${party.id}::${pub.id}`) ?? 0),
                    0
                  );
                  const partyReturns = pubs.reduce(
                    (s, pub) => s + (returnMap.get(`${party.id}::${pub.id}`) ?? 0),
                    0
                  );
                  const partyNet = partySupplied - partyReturns;

                  return (
                    <React.Fragment key={party.id}>
                      {/* Supplied Row */}
                      <tr className="border-t border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--accent-soft)]/35">
                        <td
                          rowSpan={2}
                          className="sticky left-0 z-10 border-r border-[var(--border-ledger)] bg-[var(--bg-surface)] px-3 py-2 align-middle"
                        >
                          {editingPartyId === party.id ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                autoFocus
                                value={editNameValue}
                                onChange={(e) => setEditNameValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleRenameSubmit(party.id);
                                  if (e.key === 'Escape') setEditingPartyId(null);
                                }}
                                className="w-full rounded border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-2 py-1 text-sm font-semibold text-[var(--ink-primary)]"
                              />
                              <button
                                type="button"
                                onClick={() => handleRenameSubmit(party.id)}
                                className="cursor-pointer rounded p-1 text-[var(--accent-in)] hover:bg-[var(--accent-in-soft)]"
                                aria-label="Save name"
                              >
                                <Check className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPartyId(null)}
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
                                  {label}
                                </span>
                                <div className="no-print flex shrink-0 items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingPartyId(party.id);
                                      setEditNameValue(label);
                                    }}
                                    title="Rename"
                                    aria-label={`Rename ${label}`}
                                    className="cursor-pointer rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-in)]"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  {isOwner && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteParty(party.id, label)}
                                      title="Delete"
                                      aria-label={`Delete ${label}`}
                                      className="cursor-pointer rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--accent-due-soft)] hover:text-[var(--accent-due)]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div className="mt-1">
                                <Badge tone="in">Net: {formatQty(partyNet)}</Badge>
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="border-r border-[var(--border-ledger)] px-2 py-1.5 text-center text-xs font-bold uppercase tracking-wide text-[var(--accent-in)]">
                          {STRINGS.supply.suppliedCol}
                        </td>

                        {pubs.map((pub, cIdx) => {
                          const key = `sup::${party.id}::${pub.id}`;
                          const val = supplyMap.get(`${party.id}::${pub.id}`) ?? 0;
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
                                aria-label={`${label} ${pubLabel(pub)} supplied`}
                                onFocus={(e) => e.target.select()}
                                onKeyDown={(e) => handleCellKeyDown(e, supRowIdx, cIdx)}
                                onChange={(e) =>
                                  setSupplyQty(
                                    selectedDate,
                                    party.id,
                                    pub.id,
                                    e.target.value === '' ? 0 : parseInt(e.target.value, 10) || 0
                                  )
                                }
                                className="tabular-nums no-print w-full min-w-[58px] rounded-md border border-transparent bg-transparent px-1.5 py-1.5 text-right text-base font-bold text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)]"
                              />
                              <span className="print-only tabular-nums text-xs">
                                {val > 0 ? formatQty(val) : ''}
                              </span>
                            </td>
                          );
                        })}

                        <td className="tabular-nums bg-[var(--bg-subtle)] px-3 py-1.5 text-right font-bold text-[var(--ink-primary)]">
                          {formatQty(partySupplied)}
                        </td>
                      </tr>

                      {/* Return Row (directly below Supplied; clamped <= Supplied) */}
                      <tr className="border-t border-dashed border-[var(--border-ledger)] bg-[var(--bg-app)]/70 hover:bg-[var(--accent-due-soft)]/40">
                        <td className="border-r border-[var(--border-ledger)] px-2 py-1 text-center text-xs font-semibold uppercase tracking-wide text-[var(--accent-due)]">
                          {STRINGS.supply.returnCol}
                        </td>

                        {pubs.map((pub, cIdx) => {
                          const key = `ret::${party.id}::${pub.id}`;
                          const supVal = supplyMap.get(`${party.id}::${pub.id}`) ?? 0;
                          const retVal = returnMap.get(`${party.id}::${pub.id}`) ?? 0;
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
                                max={supVal}
                                step={1}
                                disabled={supVal === 0 && retVal === 0}
                                value={retVal === 0 ? '' : retVal}
                                placeholder="·"
                                aria-label={`${label} ${pubLabel(pub)} return`}
                                onFocus={(e) => e.target.select()}
                                onKeyDown={(e) => handleCellKeyDown(e, retRowIdx, cIdx)}
                                onChange={(e) =>
                                  setReturnQty(
                                    selectedDate,
                                    party.id,
                                    pub.id,
                                    e.target.value === '' ? 0 : parseInt(e.target.value, 10) || 0
                                  )
                                }
                                className="tabular-nums no-print w-full min-w-[58px] rounded-md border border-transparent bg-transparent px-1.5 py-1 text-right text-sm font-semibold text-[var(--accent-due)] focus:border-[var(--accent-due)] focus:bg-[var(--accent-due-soft)] disabled:cursor-not-allowed disabled:opacity-40"
                              />
                              <span className="print-only tabular-nums text-xs text-[var(--accent-due)]">
                                {retVal > 0 ? formatQty(retVal) : ''}
                              </span>
                            </td>
                          );
                        })}

                        <td className="tabular-nums bg-[var(--bg-subtle)] px-3 py-1 text-right text-sm font-bold text-[var(--accent-due)]">
                          {partyReturns > 0 ? `−${formatQty(partyReturns)}` : '0'}
                        </td>
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>

              {/* Sticky Totals Footer */}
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
                      {formatQty(stockByPub.get(pub.id)?.suppliedQty ?? 0)}
                    </td>
                  ))}
                  <td className="tabular-nums px-3 py-2 text-right">
                    {formatQty(stock.totalSuppliedQty)}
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
                      {formatQty(stockByPub.get(pub.id)?.returnsQty ?? 0)}
                    </td>
                  ))}
                  <td className="tabular-nums px-3 py-1.5 text-right">
                    {formatQty(stock.totalReturnsQty)}
                  </td>
                </tr>
                <tr className="border-t border-[var(--border-ledger)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]">
                  <td
                    colSpan={2}
                    className="sticky left-0 z-30 border-r border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-2"
                  >
                    Net Supplied / Balance
                  </td>
                  {pubs.map((pub) => {
                    const row = stockByPub.get(pub.id);
                    const net = (row?.suppliedQty ?? 0) - (row?.returnsQty ?? 0);
                    return (
                      <td
                        key={pub.id}
                        className="tabular-nums border-r border-[var(--border-ledger)] px-2 py-2 text-right"
                      >
                        {formatQty(net)}
                      </td>
                    );
                  })}
                  <td className="tabular-nums px-3 py-2 text-right text-[var(--status-paid-ink)]">
                    {formatQty(stock.totalSuppliedQty - stock.totalReturnsQty)}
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
