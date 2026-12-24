import React, { useMemo, useRef, useState } from 'react';
import { Copy, Home, Keyboard, Plus, Printer, Search, Sparkles, Trash2 } from 'lucide-react';
import {
  computeStockSummary,
  findPreviousSupplyDate,
  formatDateIN,
} from '../domain/calculations';
import { formatQty } from '../domain/money';
import { STRINGS, partyLabel, pickText, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { printWithMode } from '../utils/export';
import { Badge, Button, Card, DayLockBanner, PageHeader } from '../components/ui';

export const SupplySheetScreen: React.FC = () => {
  const {
    db,
    language,
    selectedDate,
    isDateLocked,
    setSupplyQty,
    setPurchaseQty,
    upsertParty,
    batchSetSupplies,
    clearDaySupplies,
    setActiveScreen,
    notify,
  } = useApp();

  const [query, setQuery] = useState('');
  const [showAllPubs, setShowAllPubs] = useState(true);
  const [showQuickParty, setShowQuickParty] = useState(false);
  const [quickPartyName, setQuickPartyName] = useState('');
  const [quickPartyArea, setQuickPartyArea] = useState('');
  const [quickPartyHome, setQuickPartyHome] = useState(false);
  const cellRefs = useRef<Map<string, HTMLInputElement | null>>(new Map());

  const pubs = useMemo(() => {
    const active = [...db.publications]
      .filter((p) => p.active)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    if (showAllPubs) return active;
    return active.filter((p) => {
      const hasSupply = db.supplies.some((s) => s.date === selectedDate && s.publicationId === p.id && s.quantity > 0);
      const hasPur = db.purchases.some((x) => x.date === selectedDate && x.publicationId === p.id && x.quantity > 0);
      return hasSupply || hasPur;
    });
  }, [db.publications, db.supplies, db.purchases, selectedDate, showAllPubs]);

  const parties = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...db.parties]
      .filter((p) => p.active)
      .sort((a, b) => {
        if (a.isHome !== b.isHome) return a.isHome ? 1 : -1;
        return a.sortOrder - b.sortOrder;
      })
      .filter(
        (p) =>
          !q ||
          p.nameTa.toLowerCase().includes(q) ||
          p.nameEn.toLowerCase().includes(q) ||
          p.area.toLowerCase().includes(q)
      );
  }, [db.parties, query]);

  const supplyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of db.supplies) {
      if (s.date === selectedDate) {
        map.set(`${s.partyId}::${s.publicationId}`, s.quantity);
      }
    }
    return map;
  }, [db.supplies, selectedDate]);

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

  const prevDate = useMemo(() => findPreviousSupplyDate(selectedDate, db), [selectedDate, db]);

  const handlePrefillYesterday = () => {
    if (!prevDate) {
      notify(
        pickText(language, 'முந்தைய நாள் வழங்கல் பதிவு இல்லை', 'No previous supply date found'),
        'info'
      );
      return;
    }
    const items = db.supplies
      .filter((s) => s.date === prevDate)
      .map((s) => ({
        partyId: s.partyId,
        publicationId: s.publicationId,
        quantity: s.quantity,
      }));
    if (batchSetSupplies(selectedDate, items, `Prefilled supply sheet from ${prevDate}`)) {
      notify(
        pickText(
          language,
          `${formatDateIN(prevDate)} அளவுகள் நிரப்பப்பட்டன`,
          `Prefilled quantities from ${formatDateIN(prevDate)}`
        ),
        'success'
      );
    }
  };

  const handlePrefillDefaults = () => {
    const items: Array<{ partyId: string; publicationId: string; quantity: number }> = [];
    for (const party of db.parties.filter((p) => p.active)) {
      for (const [publicationId, quantity] of Object.entries(party.defaultQty)) {
        if (quantity > 0) items.push({ partyId: party.id, publicationId, quantity });
      }
    }
    if (batchSetSupplies(selectedDate, items, `Prefilled supply sheet from party defaults`)) {
      notify(
        pickText(language, 'இயல்புநிலை அளவுகள் நிரப்பப்பட்டன', 'Prefilled from default party quantities'),
        'success'
      );
    }
  };

  const handleClearDay = () => {
    if (
      !window.confirm(
        pickText(
          language,
          `${formatDateIN(selectedDate)} தேதிக்கான எல்லா வழங்கல் அளவுகளையும் அழிக்கவா?`,
          `Clear all supply entries for ${formatDateIN(selectedDate)}?`
        )
      )
    ) {
      return;
    }
    if (clearDaySupplies(selectedDate)) {
      notify(pickText(language, 'வழங்கல் பட்டியல் அழிக்கப்பட்டது', 'Cleared day supply entries'), 'warning');
    }
  };

  const focusCell = (rowIdx: number, colIdx: number) => {
    if (rowIdx < 0 || rowIdx >= parties.length || colIdx < 0 || colIdx >= pubs.length) return;
    const key = `${parties[rowIdx].id}::${pubs[colIdx].id}`;
    const el = cellRefs.current.get(key);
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
        if (rowIdx + 1 < parties.length) {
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

  return (
    <div>
      <PageHeader
        title={`${STRINGS.supply.title[language]} — ${formatDateIN(selectedDate)}`}
        subtitle={STRINGS.supply.subtitle[language]}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={handlePrefillYesterday}
              disabled={!prevDate || isDateLocked}
            >
              <Copy className="h-3.5 w-3.5" />
              {STRINGS.supply.prefillPrev[language]}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handlePrefillDefaults}
              disabled={isDateLocked}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {STRINGS.supply.prefillDefault[language]}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleClearDay}
              disabled={isDateLocked}
            >
              <Trash2 className="h-3.5 w-3.5 text-[var(--accent-danger)]" />
              {STRINGS.supply.clearDay[language]}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => printWithMode('a4', true)}>
              <Printer className="h-3.5 w-3.5" />
              {STRINGS.printA4[language]}
            </Button>
          </>
        }
      />

      <DayLockBanner />

      {/* Search & Keyboard Hint Bar */}
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={STRINGS.search[language]}
              className="w-56 rounded-lg border border-[var(--border-strong)] bg-white py-1.5 pl-8 pr-3 text-sm"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-ledger)] bg-white px-2.5 py-1.5 text-xs font-medium text-[var(--ink-secondary)]">
            <input
              type="checkbox"
              checked={showAllPubs}
              onChange={(e) => setShowAllPubs(e.target.checked)}
              className="accent-[var(--accent-primary)]"
            />
            {STRINGS.supply.hideInactiveZero[language]} ({db.publications.filter((p) => p.active).length})
          </label>
          <Button size="sm" variant="primary" onClick={() => setShowQuickParty((v) => !v)}>
            <Plus className="h-3.5 w-3.5" />
            {pickText(language, 'முகவர் சேர்க்க', 'Add Party')}
          </Button>
        </div>
        <div className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)]">
          <Keyboard className="h-3.5 w-3.5" />
          <span>{STRINGS.supply.keyboardHint[language]}</span>
        </div>
      </div>

      {showQuickParty && (
        <Card className="no-print mb-3 p-3">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const name = quickPartyName.trim();
              if (!name) return;
              upsertParty({
                id: `party-${Date.now()}`,
                nameTa: name,
                nameEn: name,
                phone: '',
                area: quickPartyArea.trim(),
                isHome: quickPartyHome,
                isIndividualHouse: quickPartyHome,
                commissionBps: quickPartyHome ? 0 : 1000,
                publicationCommissionBps: {},
                openingBalancePaise: 0,
                openingBalanceDate: selectedDate,
                defaultQty: {},
                sortOrder: db.parties.length + 1,
                active: true,
              });
              setQuickPartyName('');
              setQuickPartyArea('');
              setQuickPartyHome(false);
              setShowQuickParty(false);
              notify(pickText(language, 'முகவர் சேர்க்கப்பட்டது', 'Party added'), 'success');
            }}
          >
            <input
              type="text"
              autoFocus
              value={quickPartyName}
              onChange={(e) => setQuickPartyName(e.target.value)}
              placeholder={pickText(language, 'முகவர் / வழி பெயர்', 'Party / Line Name')}
              className="min-w-[180px] flex-1 rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm font-medium"
            />
            <input
              type="text"
              value={quickPartyArea}
              onChange={(e) => setQuickPartyArea(e.target.value)}
              placeholder={pickText(language, 'பகுதி (விருப்பம்)', 'Area (optional)')}
              className="w-40 rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm"
            />
            <label className="flex items-center gap-1.5 text-xs font-medium">
              <input
                type="checkbox"
                checked={quickPartyHome}
                onChange={(e) => setQuickPartyHome(e.target.checked)}
                className="accent-[var(--accent-primary)]"
              />
              {STRINGS.supply.homeTag[language]}
            </label>
            <Button type="submit" size="sm" variant="primary">
              {STRINGS.add[language]}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setShowQuickParty(false)}>
              {STRINGS.cancel[language]}
            </Button>
          </form>
        </Card>
      )}

      {/* Print Heading */}
      <div className="print-only mb-3">
        <h2 className="text-lg font-bold">
          {pickText(language, db.settings.agencyNameTa, db.settings.agencyNameEn)} —{' '}
          {STRINGS.supply.title[language]} ({formatDateIN(selectedDate)})
        </h2>
      </div>

      {/* Main Ledger Grid */}
      <Card className="print-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--border-strong)] bg-[var(--bg-subtle)] text-xs font-bold text-[var(--ink-primary)]">
                <th className="sticky left-0 z-10 min-w-[190px] border-r border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-3 text-left">
                  {STRINGS.supply.partyCol[language]}
                </th>
                {pubs.map((pub) => {
                  const st = stockByPub.get(pub.id);
                  return (
                    <th
                      key={pub.id}
                      className="min-w-[78px] border-r border-[var(--border-ledger)] px-2 py-2.5 text-center"
                    >
                      <div className="truncate font-bold">{pubLabel(pub, language)}</div>
                      <div className="tabular-nums mt-0.5 text-[10.5px] font-medium text-[var(--ink-muted)]">
                        {st?.isRateConfirmed ? `₹${(st.ratePaise / 100).toString()}` : STRINGS.confirmBadge[language]}
                      </div>
                    </th>
                  );
                })}
                <th className="min-w-[76px] bg-[#ebe4d7] px-3 py-3 text-right">
                  {STRINGS.supply.rowTotal[language]}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-ledger)]">
              {parties.length === 0 && (
                <tr>
                  <td colSpan={pubs.length + 2} className="px-4 py-10 text-center text-sm text-[var(--ink-muted)]">
                    <p>{pickText(language, 'இன்னும் முகவர்கள் சேர்க்கப்படவில்லை.', 'No parties or lines added yet.')}</p>
                    <Button size="sm" variant="secondary" className="mt-3" onClick={() => setActiveScreen('masters')}>
                      {pickText(language, 'முகவர் சேர்க்க', 'Add Parties in Masters')}
                    </Button>
                  </td>
                </tr>
              )}
              {parties.map((party, rIdx) => {
                const rowSum = pubs.reduce(
                  (acc, pub) => acc + (supplyMap.get(`${party.id}::${pub.id}`) ?? 0),
                  0
                );
                return (
                  <tr
                    key={party.id}
                    className={
                      party.isHome
                        ? 'bg-[#f6f1e6] hover:bg-[#efe8d9]'
                        : 'bg-white hover:bg-[var(--bg-paper)]'
                    }
                  >
                    <td
                      className={`sticky left-0 z-10 border-r border-[var(--border-ledger)] px-3 py-2 font-semibold ${
                        party.isHome ? 'bg-[#f6f1e6]' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        {party.isHome && <Home className="h-3.5 w-3.5 shrink-0 text-[var(--accent-ochre)]" />}
                        <span className="truncate text-[var(--ink-primary)]">
                          {partyLabel(party, language)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-normal text-[var(--ink-muted)]">
                        {party.isHome && (
                          <Badge tone="ochre">{STRINGS.supply.homeTag[language]}</Badge>
                        )}
                        {party.area && <span>{party.area}</span>}
                      </div>
                    </td>

                    {pubs.map((pub, cIdx) => {
                      const key = `${party.id}::${pub.id}`;
                      const val = supplyMap.get(key) ?? 0;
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
                            disabled={isDateLocked}
                            value={val === 0 ? '' : val}
                            placeholder="·"
                            aria-label={`${party.nameEn} ${pub.nameEn}`}
                            onFocus={(e) => e.target.select()}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, cIdx)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setSupplyQty(
                                selectedDate,
                                party.id,
                                pub.id,
                                raw === '' ? 0 : parseInt(raw, 10) || 0
                              );
                            }}
                            className={`tabular-nums no-print w-full min-w-[58px] rounded-md border border-transparent bg-transparent px-1.5 py-2 text-center text-base font-semibold transition focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] disabled:cursor-not-allowed ${
                              val > 0 ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-muted)]'
                            }`}
                          />
                          <span className="print-only tabular-nums text-xs">
                            {val > 0 ? formatQty(val) : ''}
                          </span>
                        </td>
                      );
                    })}

                    <td className="tabular-nums bg-[#f4efe6] px-3 py-2 text-right font-bold text-[var(--accent-primary)]">
                      {formatQty(rowSum)}
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {/* Live Reconciliation Footer */}
            <tfoot className="border-t-2 border-[var(--border-strong)] text-xs font-bold sm:text-sm">
              <tr className="bg-[#e8f1ee] text-[var(--accent-primary)]">
                <td className="sticky left-0 z-10 border-r border-[var(--border-ledger)] bg-[#e8f1ee] px-3 py-2.5">
                  {STRINGS.supply.suppliedRow[language]}
                </td>
                {pubs.map((pub) => (
                  <td key={pub.id} className="tabular-nums border-r border-[var(--border-ledger)] px-2 py-2.5 text-center">
                    {formatQty(stockByPub.get(pub.id)?.suppliedQty ?? 0)}
                  </td>
                ))}
                <td className="tabular-nums px-3 py-2.5 text-right">
                  {formatQty(stock.totalSuppliedQty)}
                </td>
              </tr>
              <tr className="border-t border-[var(--border-ledger)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                <td className="sticky left-0 z-10 border-r border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-2">
                  {STRINGS.supply.receivedRow[language]}
                </td>
                {pubs.map((pub) => {
                  const recQty = stockByPub.get(pub.id)?.receivedQty ?? 0;
                  return (
                    <td key={pub.id} className="tabular-nums border-r border-[var(--border-ledger)] p-1 text-center">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        disabled={isDateLocked}
                        value={recQty === 0 ? '' : recQty}
                        placeholder="0"
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setPurchaseQty(
                            selectedDate,
                            pub.id,
                            raw === '' ? 0 : parseInt(raw, 10) || 0
                          );
                        }}
                        className="tabular-nums no-print w-full min-w-[52px] rounded border border-transparent bg-white/70 px-1 py-1 text-center text-xs font-bold text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] disabled:bg-transparent"
                      />
                      <span className="print-only tabular-nums">{formatQty(recQty)}</span>
                    </td>
                  );
                })}
                <td className="tabular-nums px-3 py-2 text-right">
                  {formatQty(stock.totalReceivedQty)}
                </td>
              </tr>
              <tr className="border-t border-[var(--border-ledger)] bg-[var(--bg-paper)] text-[var(--ink-primary)]">
                <td className="sticky left-0 z-10 border-r border-[var(--border-ledger)] bg-[var(--bg-paper)] px-3 py-2.5">
                  {STRINGS.supply.balanceRow[language]}
                </td>
                {pubs.map((pub) => {
                  const bal = stockByPub.get(pub.id)?.balanceQty ?? 0;
                  return (
                    <td
                      key={pub.id}
                      className={`tabular-nums border-r border-[var(--border-ledger)] px-2 py-2.5 text-center ${
                        bal < 0 ? 'bg-[var(--accent-danger-soft)] text-[var(--accent-danger)]' : ''
                      }`}
                    >
                      {formatQty(bal)}
                    </td>
                  );
                })}
                <td
                  className={`tabular-nums px-3 py-2.5 text-right ${
                    stock.totalBalanceQty < 0 ? 'text-[var(--accent-danger)]' : 'text-[var(--accent-primary)]'
                  }`}
                >
                  {formatQty(stock.totalBalanceQty)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
};
