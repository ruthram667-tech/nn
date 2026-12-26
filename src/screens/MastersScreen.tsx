import React, { useState } from 'react';
import { BookOpen, IndianRupee, Pencil, Plus, Trash2, Users } from 'lucide-react';
import {
  bpsToPercentLabel,
  formatINR,
  paiseToRupeesInput,
  percentToBps,
  rupeesToPaise,
} from '../domain/money';
import type { Party, Publication, WeekdayIndex } from '../domain/types';
import { STRINGS, partyLabel, pubLabel, weekdayLabel } from '../i18n/strings';
import { getTodayISO } from '../db/storage';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';

export const MastersScreen: React.FC = () => {
  const {
    db,
    upsertPublication,
    deletePublication,
    upsertRateRule,
    deleteRateRule,
    upsertParty,
    deleteParty,
    notify,
  } = useApp();

  const [tab, setTab] = useState<'publications' | 'rates' | 'parties'>('publications');

  // Publication form state
  const [editingPubId, setEditingPubId] = useState<string | null>(null);
  const [pubName, setPubName] = useState('');
  const [pubShort, setPubShort] = useState('');

  // Rate rule form state
  const [editingRateId, setEditingRateId] = useState<string | null>(null);
  const [ratePubId, setRatePubId] = useState(db.publications[0]?.id ?? '');
  const [rateEffective, setRateEffective] = useState(() => getTodayISO());
  const [rateWeekday, setRateWeekday] = useState<string>('all');
  const [rateBuyRupees, setRateBuyRupees] = useState('0');
  const [rateRupees, setRateRupees] = useState('8');
  const [rateLabel, setRateLabel] = useState('');

  // Party form state
  const [editingPartyId, setEditingPartyId] = useState<string | null>(null);
  const [pName, setPName] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pArea, setPArea] = useState('');
  const [pEmpId, setPEmpId] = useState('');
  const [pComm, setPComm] = useState('0');
  const [pOpening, setPOpening] = useState('0');
  const [pIsHouse, setPIsHouse] = useState(false);
  const [pDefaults, setPDefaults] = useState<Record<string, number>>({});
  const [pPubComm, setPPubComm] = useState<Record<string, number>>({});

  const resetPartyForm = () => {
    setEditingPartyId(null);
    setPName('');
    setPPhone('');
    setPArea('');
    setPEmpId('');
    setPComm('0');
    setPOpening('0');
    setPIsHouse(false);
    setPDefaults({});
    setPPubComm({});
  };

  const loadPartyIntoForm = (party: Party) => {
    setEditingPartyId(party.id);
    setPName(partyLabel(party));
    setPPhone(party.phone);
    setPArea(party.area);
    setPEmpId(party.assignedEmployeeId ?? '');
    setPComm(bpsToPercentLabel(party.commissionBps));
    setPOpening(paiseToRupeesInput(party.openingBalancePaise));
    setPIsHouse(party.isIndividualHouse);
    setPDefaults({ ...party.defaultQty });
    setPPubComm({ ...party.publicationCommissionBps });
  };

  const handleSavePub = (e: React.FormEvent) => {
    e.preventDefault();
    const name = pubName.trim();
    if (!name) return;
    const existing = editingPubId ? db.publications.find((p) => p.id === editingPubId) : undefined;
    const pub: Publication = {
      id: editingPubId ?? `pub-${Date.now()}`,
      nameTa: name,
      nameEn: name,
      shortName: pubShort.trim() || name.slice(0, 4).toUpperCase(),
      sortOrder: existing?.sortOrder ?? db.publications.length + 1,
      active: existing?.active ?? true,
      rateConfirmed: true,
    };
    upsertPublication(pub);
    setEditingPubId(null);
    setPubName('');
    setPubShort('');
    notify(editingPubId ? 'Newspaper updated' : 'Newspaper added', 'success');
  };

  const handleSaveRate = (e: React.FormEvent) => {
    e.preventDefault();
    const sellPaise = rupeesToPaise(rateRupees);
    const buyPaise = rupeesToPaise(rateBuyRupees);
    if (sellPaise < 0 || !ratePubId) return;
    upsertRateRule({
      id: editingRateId ?? `rate-${Date.now()}`,
      publicationId: ratePubId,
      effectiveFrom: rateEffective,
      weekday: rateWeekday === 'all' ? null : (parseInt(rateWeekday, 10) as WeekdayIndex),
      purchaseRatePaise: buyPaise,
      ratePaise: sellPaise,
      isConfirmed: true,
      label: rateLabel.trim() || undefined,
    });
    setEditingRateId(null);
    setRateLabel('');
    notify('Rate saved', 'success');
  };

  const handleSaveParty = (e: React.FormEvent) => {
    e.preventDefault();
    const name = pName.trim();
    if (!name) return;
    const existing = editingPartyId ? db.parties.find((p) => p.id === editingPartyId) : undefined;
    const party: Party = {
      id: editingPartyId ?? `party-${Date.now()}`,
      nameTa: name,
      nameEn: name,
      phone: pPhone.trim(),
      area: pArea.trim(),
      assignedEmployeeId: pEmpId || undefined,
      isHome: existing?.isHome ?? false,
      isIndividualHouse: pIsHouse,
      commissionBps: percentToBps(pComm),
      publicationCommissionBps: pPubComm,
      openingBalancePaise: rupeesToPaise(pOpening),
      openingBalanceDate: existing?.openingBalanceDate ?? getTodayISO(),
      defaultQty: pDefaults,
      sortOrder: existing?.sortOrder ?? db.parties.length + 1,
      active: existing?.active ?? true,
    };
    upsertParty(party);
    resetPartyForm();
    notify('Party saved', 'success');
  };

  return (
    <div>
      <PageHeader
        title={STRINGS.masters.title}
        actions={
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant={tab === 'publications' ? 'primary' : 'secondary'}
              onClick={() => setTab('publications')}
            >
              <BookOpen className="h-4 w-4" />
              {STRINGS.masters.publicationsTab}
            </Button>
            <Button
              size="sm"
              variant={tab === 'rates' ? 'primary' : 'secondary'}
              onClick={() => setTab('rates')}
            >
              <IndianRupee className="h-4 w-4" />
              {STRINGS.masters.ratesTab}
            </Button>
            <Button
              size="sm"
              variant={tab === 'parties' ? 'primary' : 'secondary'}
              onClick={() => setTab('parties')}
            >
              <Users className="h-4 w-4" />
              {STRINGS.masters.partiesTab}
            </Button>
          </div>
        }
      />

      {tab === 'publications' && (
        <div className="space-y-4">
          <Card className="p-4">
            <form onSubmit={handleSavePub} className="grid gap-3 sm:grid-cols-12">
              <input
                type="text"
                placeholder="Newspaper name (English or Tamil)"
                value={pubName}
                onChange={(e) => setPubName(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3.5 py-2 text-base sm:col-span-6"
              />
              <input
                type="text"
                placeholder="Short code"
                value={pubShort}
                onChange={(e) => setPubShort(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3.5 py-2 text-base sm:col-span-3"
              />
              <div className="flex gap-2 sm:col-span-3">
                <Button type="submit" variant="primary" className="flex-1">
                  <Plus className="h-4 w-4" />
                  {editingPubId ? STRINGS.save : STRINGS.add}
                </Button>
                {editingPubId && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditingPubId(null);
                      setPubName('');
                      setPubShort('');
                    }}
                  >
                    {STRINGS.cancel}
                  </Button>
                )}
              </div>
            </form>
          </Card>

          <Card className="overflow-hidden">
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-subtle)] text-sm font-bold text-[var(--ink-secondary)]">
                <tr>
                  <th className="w-12 px-4 py-2.5 text-center">#</th>
                  <th className="px-4 py-2.5 text-left">Newspaper</th>
                  <th className="px-3 py-2.5 text-left">Code</th>
                  <th className="px-4 py-2.5 text-right">{STRINGS.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)] bg-white">
                {[...db.publications]
                  .sort((a, b) => a.sortOrder - b.sortOrder)
                  .map((pub) => (
                    <tr key={pub.id}>
                      <td className="tabular-nums px-4 py-2.5 text-center text-[var(--ink-muted)]">
                        {pub.sortOrder}
                      </td>
                      <td className="px-4 py-2.5 font-semibold">{pubLabel(pub)}</td>
                      <td className="px-3 py-2.5 text-sm text-[var(--ink-secondary)]">{pub.shortName}</td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setEditingPubId(pub.id);
                              setPubName(pubLabel(pub));
                              setPubShort(pub.shortName);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            {STRINGS.edit}
                          </Button>
                          <Button
                            size="sm"
                            variant={pub.active ? 'ghost' : 'secondary'}
                            onClick={() => upsertPublication({ ...pub, active: !pub.active })}
                          >
                            {pub.active ? STRINGS.active : STRINGS.disabled}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              if (window.confirm(`Delete "${pubLabel(pub)}" and its related entries?`)) {
                                deletePublication(pub.id);
                              }
                            }}
                            aria-label="Delete newspaper"
                          >
                            <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === 'rates' && (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="mb-3 text-base font-bold text-[var(--ink-primary)]">
              {editingRateId ? 'Edit Rate Rule' : 'Add Rate Rule (Effective Date & Weekday Override)'}
            </div>
            <form onSubmit={handleSaveRate} className="grid gap-3 sm:grid-cols-12">
              <select
                value={ratePubId}
                onChange={(e) => setRatePubId(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-base sm:col-span-3"
              >
                {db.publications.map((p) => (
                  <option key={p.id} value={p.id}>
                    {pubLabel(p)}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={rateEffective}
                onChange={(e) => setRateEffective(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 text-sm sm:col-span-2"
              />
              <select
                value={rateWeekday}
                onChange={(e) => setRateWeekday(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 text-sm sm:col-span-2"
              >
                <option value="all">All Days</option>
                {([0, 1, 2, 3, 4, 5, 6] as WeekdayIndex[]).map((w) => (
                  <option key={w} value={String(w)}>
                    {weekdayLabel(w)}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                step="0.01"
                value={rateBuyRupees}
                onChange={(e) => setRateBuyRupees(e.target.value)}
                placeholder="Buy ₹"
                title="Purchase Rate"
                className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 text-right text-base sm:col-span-2"
              />
              <input
                type="number"
                min="0"
                step="0.01"
                value={rateRupees}
                onChange={(e) => setRateRupees(e.target.value)}
                placeholder="Sell ₹"
                title="Selling Rate"
                className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 text-right text-base font-bold sm:col-span-2"
              />
              <input
                type="text"
                value={rateLabel}
                onChange={(e) => setRateLabel(e.target.value)}
                placeholder="Label (optional)"
                className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 text-sm sm:col-span-2"
              />
              <Button type="submit" variant="primary" className="sm:col-span-3">
                {STRINGS.save}
              </Button>
            </form>
          </Card>

          <Card className="overflow-hidden">
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-subtle)] text-sm font-bold text-[var(--ink-secondary)]">
                <tr>
                  <th className="px-4 py-2.5 text-left">Newspaper</th>
                  <th className="px-3 py-2.5 text-left">Effective From</th>
                  <th className="px-3 py-2.5 text-left">Day</th>
                  <th className="px-3 py-2.5 text-right">Buy Rate</th>
                  <th className="px-3 py-2.5 text-right">Sell Rate</th>
                  <th className="w-24 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)] bg-white">
                {db.rateRules
                  .slice()
                  .sort(
                    (a, b) =>
                      a.publicationId.localeCompare(b.publicationId) ||
                      b.effectiveFrom.localeCompare(a.effectiveFrom)
                  )
                  .map((rule) => {
                    const pub = db.publications.find((p) => p.id === rule.publicationId);
                    return (
                      <tr key={rule.id}>
                        <td className="px-4 py-2 font-semibold">
                          {pub ? pubLabel(pub) : rule.publicationId}
                        </td>
                        <td className="tabular-nums px-3 py-2">{rule.effectiveFrom}</td>
                        <td className="px-3 py-2 text-sm">
                          {rule.weekday === null ? 'All Days' : weekdayLabel(rule.weekday)}
                          {rule.label && (
                            <span className="ml-2 text-xs text-[var(--ink-muted)]">({rule.label})</span>
                          )}
                        </td>
                        <td className="tabular-nums px-3 py-2 text-right text-[var(--ink-secondary)]">
                          {formatINR(rule.purchaseRatePaise ?? rule.ratePaise)}
                        </td>
                        <td className="tabular-nums px-3 py-2 text-right font-bold">
                          {formatINR(rule.ratePaise)}
                        </td>
                        <td className="px-2 py-2 text-center whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setEditingRateId(rule.id);
                              setRatePubId(rule.publicationId);
                              setRateEffective(rule.effectiveFrom);
                              setRateWeekday(rule.weekday === null ? 'all' : String(rule.weekday));
                              setRateBuyRupees(paiseToRupeesInput(rule.purchaseRatePaise ?? rule.ratePaise));
                              setRateRupees(paiseToRupeesInput(rule.ratePaise));
                              setRateLabel(rule.label ?? '');
                            }}
                            aria-label="Edit rate"
                          >
                            <Pencil className="h-4 w-4 text-[var(--accent-primary)]" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              if (window.confirm('Delete this rate rule?')) deleteRateRule(rule.id);
                            }}
                            aria-label="Delete rate"
                          >
                            <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === 'parties' && (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-base font-bold text-[var(--ink-primary)]">
                {editingPartyId ? 'Edit Party' : 'Add Party / Customer'}
              </div>
              {editingPartyId && (
                <Button size="sm" variant="ghost" onClick={resetPartyForm}>
                  {STRINGS.cancel}
                </Button>
              )}
            </div>

            <form onSubmit={handleSaveParty} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-12">
                <input
                  type="text"
                  placeholder="Party name (English or Tamil)"
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-base sm:col-span-4"
                />
                <input
                  type="text"
                  placeholder="Phone"
                  value={pPhone}
                  onChange={(e) => setPPhone(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-base sm:col-span-2"
                />
                <input
                  type="text"
                  placeholder="Area / Route"
                  value={pArea}
                  onChange={(e) => setPArea(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-base sm:col-span-2"
                />
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.25"
                  title="Commission %"
                  placeholder="Comm %"
                  value={pComm}
                  onChange={(e) => setPComm(e.target.value)}
                  className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 text-right text-base font-bold sm:col-span-2"
                />
                <input
                  type="number"
                  step="1"
                  title="Opening Balance ₹"
                  placeholder="Opening ₹"
                  value={pOpening}
                  onChange={(e) => setPOpening(e.target.value)}
                  className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 text-right text-base sm:col-span-2"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={pIsHouse}
                    onChange={(e) => setPIsHouse(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent-primary)]"
                  />
                  Individual house customer
                </label>
                <label className="flex items-center gap-2 text-sm font-medium">
                  Assigned Employee:
                  <select
                    value={pEmpId}
                    onChange={(e) => setPEmpId(e.target.value)}
                    className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1 text-sm"
                  >
                    <option value="">Unassigned</option>
                    {db.employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <div className="mb-2 text-xs font-bold uppercase tracking-wide text-[var(--ink-secondary)]">
                  Default Daily Quantities
                  {db.settings.commissionScope === 'per_party_publication' && ' & Per-Newspaper Comm %'}
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
                  {db.publications.map((pub) => (
                    <div
                      key={pub.id}
                      className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-app)] p-2"
                    >
                      <div className="truncate text-xs font-semibold">{pubLabel(pub)}</div>
                      <input
                        type="number"
                        min="0"
                        value={pDefaults[pub.id] ?? ''}
                        placeholder="0"
                        onChange={(e) =>
                          setPDefaults((prev) => ({
                            ...prev,
                            [pub.id]: parseInt(e.target.value, 10) || 0,
                          }))
                        }
                        className="tabular-nums mt-1 w-full rounded border border-[var(--border-strong)] bg-white px-1.5 py-1 text-right text-sm font-bold"
                      />
                      {db.settings.commissionScope === 'per_party_publication' && (
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          placeholder={`${pComm}%`}
                          value={
                            pPubComm[pub.id] !== undefined
                              ? bpsToPercentLabel(pPubComm[pub.id])
                              : ''
                          }
                          onChange={(e) => {
                            const raw = e.target.value;
                            setPPubComm((prev) => {
                              const copy = { ...prev };
                              if (raw === '') delete copy[pub.id];
                              else copy[pub.id] = percentToBps(raw);
                              return copy;
                            });
                          }}
                          className="tabular-nums mt-1 w-full rounded border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1 py-0.5 text-right text-xs"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end">
                <Button type="submit" variant="primary">
                  {editingPartyId ? STRINGS.save : STRINGS.add}
                </Button>
              </div>
            </form>
          </Card>

          <Card className="overflow-hidden">
            {db.parties.length === 0 ? (
              <EmptyState
                title="No parties saved yet"
                description="Add parties here or directly inside the Supply Sheet."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-base">
                  <thead className="bg-[var(--bg-subtle)] text-sm font-bold text-[var(--ink-secondary)]">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Party</th>
                      <th className="px-3 py-2.5 text-left">Area / Phone</th>
                      <th className="px-3 py-2.5 text-right">Comm %</th>
                      <th className="px-3 py-2.5 text-right">Opening Balance</th>
                      <th className="px-4 py-2.5 text-right">{STRINGS.actions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-ledger)] bg-white">
                    {[...db.parties]
                      .sort((a, b) => a.sortOrder - b.sortOrder)
                      .map((party) => (
                        <tr key={party.id}>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2 font-semibold">
                              <span>{partyLabel(party)}</span>
                              {party.isHome && <Badge tone="neutral">Home (archived)</Badge>}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-sm text-[var(--ink-secondary)]">
                            {party.area || '—'} {party.phone && `• ${party.phone}`}
                          </td>
                          <td className="tabular-nums px-3 py-2.5 text-right font-semibold">
                            {bpsToPercentLabel(party.commissionBps)}%
                          </td>
                          <td className="tabular-nums px-3 py-2.5 text-right">
                            {formatINR(party.openingBalancePaise)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button size="sm" variant="secondary" onClick={() => loadPartyIntoForm(party)}>
                                {STRINGS.edit}
                              </Button>
                              <Button
                                size="sm"
                                variant={party.active ? 'ghost' : 'secondary'}
                                onClick={() => upsertParty({ ...party, active: !party.active })}
                              >
                                {party.active ? STRINGS.active : STRINGS.disabled}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  if (window.confirm(`Delete "${partyLabel(party)}" and its entries?`)) {
                                    deleteParty(party.id);
                                  }
                                }}
                                aria-label="Delete party"
                              >
                                <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
};
