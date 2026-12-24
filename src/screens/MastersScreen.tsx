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
import { STRINGS, pickText, pubLabel, weekdayLabel } from '../i18n/strings';
import { getTodayISO } from '../db/storage';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, PageHeader } from '../components/ui';

export const MastersScreen: React.FC = () => {
  const {
    db,
    language,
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
  const [pubTa, setPubTa] = useState('');
  const [pubEn, setPubEn] = useState('');
  const [pubShort, setPubShort] = useState('');

  // Rate rule form state
  const [editingRateId, setEditingRateId] = useState<string | null>(null);
  const [ratePubId, setRatePubId] = useState(db.publications[0]?.id ?? 'dinakaran');
  const [rateEffective, setRateEffective] = useState(() => getTodayISO());
  const [rateWeekday, setRateWeekday] = useState<string>('all');
  const [rateRupees, setRateRupees] = useState('8');
  const [rateLabel, setRateLabel] = useState('');

  // Party form state
  const [editingPartyId, setEditingPartyId] = useState<string | null>(null);
  const [pTa, setPTa] = useState('');
  const [pEn, setPEn] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pArea, setPArea] = useState('');
  const [pComm, setPComm] = useState('10');
  const [pOpening, setPOpening] = useState('0');
  const [pIsHome, setPIsHome] = useState(false);
  const [pIsHouse, setPIsHouse] = useState(false);
  const [pDefaults, setPDefaults] = useState<Record<string, number>>({});
  const [pPubComm, setPPubComm] = useState<Record<string, number>>({});

  const resetPartyForm = () => {
    setEditingPartyId(null);
    setPTa('');
    setPEn('');
    setPPhone('');
    setPArea('');
    setPComm('10');
    setPOpening('0');
    setPIsHome(false);
    setPIsHouse(false);
    setPDefaults({});
    setPPubComm({});
  };

  const loadPartyIntoForm = (party: Party) => {
    setEditingPartyId(party.id);
    setPTa(party.nameTa);
    setPEn(party.nameEn);
    setPPhone(party.phone);
    setPArea(party.area);
    setPComm(bpsToPercentLabel(party.commissionBps));
    setPOpening(paiseToRupeesInput(party.openingBalancePaise));
    setPIsHome(party.isHome);
    setPIsHouse(party.isIndividualHouse);
    setPDefaults({ ...party.defaultQty });
    setPPubComm({ ...party.publicationCommissionBps });
  };

  const handleAddPub = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pubTa.trim() && !pubEn.trim()) return;
    const existing = editingPubId ? db.publications.find((p) => p.id === editingPubId) : undefined;
    const pub: Publication = {
      id: editingPubId ?? `pub-${Date.now()}`,
      nameTa: pubTa.trim() || pubEn.trim(),
      nameEn: pubEn.trim() || pubTa.trim(),
      shortName: pubShort.trim() || (pubEn || pubTa).slice(0, 4),
      sortOrder: existing?.sortOrder ?? db.publications.length + 1,
      active: existing?.active ?? true,
      rateConfirmed: existing?.rateConfirmed ?? false,
    };
    upsertPublication(pub);
    setEditingPubId(null);
    setPubTa('');
    setPubEn('');
    setPubShort('');
    notify(
      editingPubId
        ? pickText(language, 'நாளிதழ் புதுப்பிக்கப்பட்டது', 'Publication updated')
        : pickText(language, 'நாளிதழ் சேர்க்கப்பட்டது', 'Publication added'),
      'success'
    );
  };

  const handleAddRate = (e: React.FormEvent) => {
    e.preventDefault();
    const paise = rupeesToPaise(rateRupees);
    if (paise < 0 || !ratePubId) return;
    upsertRateRule({
      id: editingRateId ?? `rate-${Date.now()}`,
      publicationId: ratePubId,
      effectiveFrom: rateEffective,
      weekday: rateWeekday === 'all' ? null : (parseInt(rateWeekday, 10) as WeekdayIndex),
      ratePaise: paise,
      isConfirmed: true,
      label: rateLabel.trim() || undefined,
    });
    setEditingRateId(null);
    setRateLabel('');
    notify(pickText(language, 'விலை சேமிக்கப்பட்டது & உறுதிப்படுத்தப்பட்டது', 'Rate saved & confirmed'), 'success');
  };

  const handleSaveParty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pTa.trim() && !pEn.trim()) return;
    const existing = editingPartyId ? db.parties.find((p) => p.id === editingPartyId) : undefined;
    const party: Party = {
      id: editingPartyId ?? `party-${Date.now()}`,
      nameTa: pTa.trim() || pEn.trim(),
      nameEn: pEn.trim() || pTa.trim(),
      phone: pPhone.trim(),
      area: pArea.trim(),
      isHome: pIsHome,
      isIndividualHouse: pIsHouse,
      commissionBps: percentToBps(pComm),
      publicationCommissionBps: pPubComm,
      openingBalancePaise: rupeesToPaise(pOpening),
      openingBalanceDate: existing?.openingBalanceDate ?? getTodayISO(),
      defaultQty: pDefaults,
      sortOrder: existing?.sortOrder ?? db.parties.length + 1,
      active: existing?.active ?? true,
      isDemoSample: existing?.isDemoSample ?? false,
    };
    upsertParty(party);
    resetPartyForm();
    notify(pickText(language, 'முகவர் விவரம் சேமிக்கப்பட்டது', 'Party saved'), 'success');
  };

  return (
    <div>
      <PageHeader
        title={STRINGS.masters.title[language]}
        actions={
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant={tab === 'publications' ? 'primary' : 'secondary'}
              onClick={() => setTab('publications')}
            >
              <BookOpen className="h-3.5 w-3.5" />
              {STRINGS.masters.publicationsTab[language]}
            </Button>
            <Button
              size="sm"
              variant={tab === 'rates' ? 'primary' : 'secondary'}
              onClick={() => setTab('rates')}
            >
              <IndianRupee className="h-3.5 w-3.5" />
              {STRINGS.masters.ratesTab[language]}
            </Button>
            <Button
              size="sm"
              variant={tab === 'parties' ? 'primary' : 'secondary'}
              onClick={() => setTab('parties')}
            >
              <Users className="h-3.5 w-3.5" />
              {STRINGS.masters.partiesTab[language]}
            </Button>
          </div>
        }
      />

      {tab === 'publications' && (
        <div className="space-y-4">
          <Card className="p-4">
            <form onSubmit={handleAddPub} className="grid gap-3 sm:grid-cols-12">
              <input
                type="text"
                placeholder={pickText(language, 'நாளிதழ் பெயர் (தமிழ்)', 'Tamil Name')}
                value={pubTa}
                onChange={(e) => setPubTa(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm sm:col-span-4"
              />
              <input
                type="text"
                placeholder={pickText(language, 'English Name', 'English Name')}
                value={pubEn}
                onChange={(e) => setPubEn(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm sm:col-span-4"
              />
              <input
                type="text"
                placeholder={pickText(language, 'சுருக்கப்பெயர்', 'Short')}
                value={pubShort}
                onChange={(e) => setPubShort(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm sm:col-span-2"
              />
              <Button type="submit" variant="primary" className="sm:col-span-2">
                <Plus className="h-4 w-4" />
                {editingPubId ? STRINGS.save[language] : STRINGS.add[language]}
              </Button>
            </form>
            {editingPubId && (
              <div className="mt-2 flex justify-end">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setEditingPubId(null);
                    setPubTa('');
                    setPubEn('');
                    setPubShort('');
                  }}
                >
                  {STRINGS.cancel[language]}
                </Button>
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-subtle)] text-xs font-bold text-[var(--ink-secondary)]">
                <tr>
                  <th className="px-4 py-2.5 text-center w-12">#</th>
                  <th className="px-4 py-2.5 text-left">{pickText(language, 'தமிழ் பெயர்', 'Tamil Name')}</th>
                  <th className="px-4 py-2.5 text-left">English Name</th>
                  <th className="px-4 py-2.5 text-center">{pickText(language, 'விலை நிலை', 'Rate Status')}</th>
                  <th className="px-4 py-2.5 text-right">{STRINGS.actions[language]}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {[...db.publications]
                  .sort((a, b) => a.sortOrder - b.sortOrder)
                  .map((pub) => (
                    <tr key={pub.id}>
                      <td className="tabular-nums px-4 py-2.5 text-center text-[var(--ink-muted)]">
                        {pub.sortOrder}
                      </td>
                      <td className="px-4 py-2.5 font-semibold">{pub.nameTa}</td>
                      <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{pub.nameEn}</td>
                      <td className="px-4 py-2.5 text-center">
                        <Badge tone={pub.rateConfirmed ? 'success' : 'ochre'}>
                          {pub.rateConfirmed
                            ? STRINGS.verifiedBadge[language]
                            : STRINGS.confirmBadge[language]}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setEditingPubId(pub.id);
                              setPubTa(pub.nameTa);
                              setPubEn(pub.nameEn);
                              setPubShort(pub.shortName);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            {STRINGS.edit[language]}
                          </Button>
                          <Button
                            size="sm"
                            variant={pub.active ? 'ghost' : 'ochre'}
                            onClick={() => upsertPublication({ ...pub, active: !pub.active })}
                          >
                            {pub.active ? STRINGS.active[language] : STRINGS.disabled[language]}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              if (
                                window.confirm(
                                  pickText(
                                    language,
                                    `"${pub.nameTa}" நாளிதழை நீக்கவா?`,
                                    `Delete "${pub.nameEn}" and its related records?`
                                  )
                                )
                              ) {
                                deletePublication(pub.id);
                              }
                            }}
                            aria-label="Delete publication"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-[var(--accent-danger)]" />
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
            <div className="mb-3 text-sm font-bold text-[var(--ink-primary)]">
              {pickText(
                language,
                'விலை சேர்க்க / மாற்ற (கிழமை அல்லது சிறப்பு பதிப்பு விலை உட்பட)',
                'Add or Confirm Rate Rule (supports effective date & Sunday/weekday override)'
              )}
            </div>
            <form onSubmit={handleAddRate} className="grid gap-3 sm:grid-cols-12">
              <select
                value={ratePubId}
                onChange={(e) => setRatePubId(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm sm:col-span-3"
              >
                {db.publications.map((p) => (
                  <option key={p.id} value={p.id}>
                    {pubLabel(p, language)}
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
                <option value="all">{pickText(language, 'எல்லா நாட்களும்', 'All Days')}</option>
                {([0, 1, 2, 3, 4, 5, 6] as WeekdayIndex[]).map((w) => (
                  <option key={w} value={String(w)}>
                    {weekdayLabel(w, language)}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                step="0.01"
                value={rateRupees}
                onChange={(e) => setRateRupees(e.target.value)}
                placeholder="₹"
                className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm font-bold sm:col-span-2"
              />
              <input
                type="text"
                value={rateLabel}
                onChange={(e) => setRateLabel(e.target.value)}
                placeholder={pickText(language, 'குறிப்பு', 'Note')}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 text-sm sm:col-span-2"
              />
              <Button type="submit" variant="primary" className="sm:col-span-1">
                {STRINGS.save[language]}
              </Button>
            </form>
          </Card>

          <Card className="overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-subtle)] text-xs font-bold text-[var(--ink-secondary)]">
                <tr>
                  <th className="px-4 py-2.5 text-left">{pickText(language, 'நாளிதழ்', 'Publication')}</th>
                  <th className="px-3 py-2.5 text-left">{pickText(language, 'தொடக்க தேதி', 'Effective From')}</th>
                  <th className="px-3 py-2.5 text-left">{pickText(language, 'கிழமை', 'Day')}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.rate[language]}</th>
                  <th className="px-3 py-2.5 text-center">{pickText(language, 'நிலை', 'Status')}</th>
                  <th className="w-12 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {db.rateRules
                  .slice()
                  .sort((a, b) => a.publicationId.localeCompare(b.publicationId) || b.effectiveFrom.localeCompare(a.effectiveFrom))
                  .map((rule) => {
                    const pub = db.publications.find((p) => p.id === rule.publicationId);
                    return (
                      <tr key={rule.id}>
                        <td className="px-4 py-2 font-semibold">{pub ? pubLabel(pub, language) : rule.publicationId}</td>
                        <td className="tabular-nums px-3 py-2">{rule.effectiveFrom}</td>
                        <td className="px-3 py-2">
                          {rule.weekday === null
                            ? pickText(language, 'அனைத்தும்', 'All Days')
                            : weekdayLabel(rule.weekday, language)}
                          {rule.label && (
                            <span className="ml-2 text-xs text-[var(--ink-muted)]">({rule.label})</span>
                          )}
                        </td>
                        <td className="tabular-nums px-3 py-2 text-right font-bold">
                          {formatINR(rule.ratePaise)}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <Badge tone={rule.isConfirmed ? 'success' : 'ochre'}>
                            {rule.isConfirmed ? STRINGS.verifiedBadge[language] : STRINGS.confirmBadge[language]}
                          </Badge>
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
                              setRateRupees(paiseToRupeesInput(rule.ratePaise));
                              setRateLabel(rule.label ?? '');
                            }}
                            aria-label="Edit rate"
                          >
                            <Pencil className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => deleteRateRule(rule.id)} aria-label="Delete rate">
                            <Trash2 className="h-3.5 w-3.5 text-[var(--accent-danger)]" />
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
              <div className="text-sm font-bold text-[var(--ink-primary)]">
                {editingPartyId
                  ? pickText(language, 'முகவர் விவரத்தை திருத்து', 'Edit Party')
                  : pickText(language, 'புதிய முகவர் / வழி சேர்க்க', 'Add Party / Line')}
              </div>
              {editingPartyId && (
                <Button size="sm" variant="ghost" onClick={resetPartyForm}>
                  {STRINGS.cancel[language]}
                </Button>
              )}
            </div>

            <form onSubmit={handleSaveParty} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-12">
                <input
                  type="text"
                  placeholder={pickText(language, 'பெயர் (தமிழ்)', 'Name (Tamil)')}
                  value={pTa}
                  onChange={(e) => setPTa(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm sm:col-span-3"
                />
                <input
                  type="text"
                  placeholder="Name (English)"
                  value={pEn}
                  onChange={(e) => setPEn(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm sm:col-span-3"
                />
                <input
                  type="text"
                  placeholder={pickText(language, 'தொலைபேசி', 'Phone')}
                  value={pPhone}
                  onChange={(e) => setPPhone(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm sm:col-span-2"
                />
                <input
                  type="text"
                  placeholder={pickText(language, 'பகுதி / வழி', 'Area / Line')}
                  value={pArea}
                  onChange={(e) => setPArea(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm sm:col-span-2"
                />
                <div className="sm:col-span-1">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.25"
                    title={pickText(language, 'கழிவு %', 'Commission %')}
                    placeholder="%"
                    value={pComm}
                    onChange={(e) => setPComm(e.target.value)}
                    className="tabular-nums w-full rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 text-sm font-bold"
                  />
                </div>
                <div className="sm:col-span-1">
                  <input
                    type="number"
                    step="1"
                    title={pickText(language, 'ஆரம்ப பாக்கி ₹', 'Opening Balance ₹')}
                    placeholder="₹"
                    value={pOpening}
                    onChange={(e) => setPOpening(e.target.value)}
                    className="tabular-nums w-full rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 text-xs font-medium">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={pIsHome}
                    onChange={(e) => setPIsHome(e.target.checked)}
                    className="accent-[var(--accent-primary)]"
                  />
                  {pickText(language, 'வீட்டில் / சொந்த விநியோகம்', 'Home / Own distribution')}
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={pIsHouse}
                    onChange={(e) => setPIsHouse(e.target.checked)}
                    className="accent-[var(--accent-primary)]"
                  />
                  {pickText(language, 'தனி வீட்டு வாடிக்கையாளர்', 'Individual house customer')}
                </label>
              </div>

              <div>
                <div className="mb-2 text-xs font-bold text-[var(--ink-secondary)]">
                  {pickText(language, 'இயல்புநிலை தினசரி பிரதிகள் (Prefill Defaults)', 'Default Daily Quantities per Publication')}
                  {db.settings.commissionScope === 'per_party_publication' &&
                    pickText(language, ' & தனி கழிவு %', ' & Per-Pub Commission %')}
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
                  {db.publications.map((pub) => (
                    <div key={pub.id} className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-paper)] p-2">
                      <div className="truncate text-[11px] font-semibold">{pubLabel(pub, language)}</div>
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
                        className="tabular-nums mt-1 w-full rounded border border-[var(--border-strong)] bg-white px-1.5 py-1 text-center text-xs font-bold"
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
                          className="tabular-nums mt-1 w-full rounded border border-[#edd29b] bg-[var(--accent-ochre-soft)] px-1 py-0.5 text-center text-[10.5px]"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end">
                <Button type="submit" variant="primary">
                  {editingPartyId ? STRINGS.save[language] : STRINGS.add[language]}
                </Button>
              </div>
            </form>
          </Card>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[var(--bg-subtle)] text-xs font-bold text-[var(--ink-secondary)]">
                  <tr>
                    <th className="px-4 py-2.5 text-left">{STRINGS.supply.partyCol[language]}</th>
                    <th className="px-3 py-2.5 text-left">{pickText(language, 'பகுதி / எண்', 'Area / Phone')}</th>
                    <th className="px-3 py-2.5 text-right">{pickText(language, 'கழிவு %', 'Comm')}</th>
                    <th className="px-3 py-2.5 text-right">{pickText(language, 'ஆரம்ப பாக்கி', 'Opening Bal')}</th>
                    <th className="px-4 py-2.5 text-right">{STRINGS.actions[language]}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-ledger)]">
                  {[...db.parties]
                    .sort((a, b) => a.sortOrder - b.sortOrder)
                    .map((party) => (
                      <tr key={party.id}>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <span>{language === 'ta' ? party.nameTa : party.nameEn}</span>
                            {party.isHome && <Badge tone="ochre">{STRINGS.supply.homeTag[language]}</Badge>}
                            {party.isDemoSample === false && (
                              <Badge tone="success">{STRINGS.verifiedBadge[language]}</Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-[var(--ink-secondary)]">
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
                              {STRINGS.edit[language]}
                            </Button>
                            <Button
                              size="sm"
                              variant={party.active ? 'ghost' : 'ochre'}
                              onClick={() => upsertParty({ ...party, active: !party.active })}
                            >
                              {party.active ? STRINGS.active[language] : STRINGS.disabled[language]}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    pickText(
                                      language,
                                      `"${party.nameTa}" முகவரை நீக்கவா?`,
                                      `Delete "${party.nameEn}" and related records?`
                                    )
                                  )
                                ) {
                                  deleteParty(party.id);
                                }
                              }}
                              aria-label="Delete party"
                            >
                              <Trash2 className="h-3.5 w-3.5 text-[var(--accent-danger)]" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
