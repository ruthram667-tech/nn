import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Info, Plus, Trash2 } from 'lucide-react';
import { computeCashBookSummary, formatDateIN, getMonthEndISO } from '../domain/calculations';
import { formatINR, rupeesToPaise } from '../domain/money';
import type { CashBookHead } from '../domain/types';
import { STRINGS, pickText } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, DayLockBanner, PageHeader, StatCard } from '../components/ui';

export const CashBookScreen: React.FC = () => {
  const {
    db,
    language,
    selectedDate,
    isDateLocked,
    addCashEntry,
    deleteCashEntry,
    upsertCashHead,
    notify,
    setActiveScreen,
  } = useApp();

  const [fromDate, setFromDate] = useState(selectedDate.slice(0, 7) + '-01');
  const [toDate, setToDate] = useState(() => getMonthEndISO(selectedDate));
  const [filterHeadId, setFilterHeadId] = useState<string>('all');
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [headId, setHeadId] = useState<string>(db.cashHeads[1]?.id ?? db.cashHeads[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');

  const [showNewHead, setShowNewHead] = useState(false);
  const [newHeadTa, setNewHeadTa] = useState('');
  const [newHeadEn, setNewHeadEn] = useState('');
  const [newHeadCategory, setNewHeadCategory] = useState<CashBookHead['category']>('other');

  const headById = useMemo(
    () => new Map(db.cashHeads.map((h) => [h.id, h])),
    [db.cashHeads]
  );

  const filteredEntries = useMemo(
    () =>
      db.cashEntries
        .filter((e) => e.date >= fromDate && e.date <= toDate)
        .filter((e) => filterHeadId === 'all' || e.headId === filterHeadId)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
    [db.cashEntries, fromDate, toDate, filterHeadId]
  );

  const summary = useMemo(
    () =>
      computeCashBookSummary(
        filteredEntries,
        db.cashHeads,
        db.settings.cashBookOpeningBalancePaise
      ),
    [filteredEntries, db.cashHeads, db.settings.cashBookOpeningBalancePaise]
  );

  const handleAddEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const paise = rupeesToPaise(amount);
    if (paise <= 0 || !headId) {
      notify(pickText(language, 'தலைப்பு மற்றும் சரியான தொகையை உள்ளிடவும்', 'Select head and valid amount'), 'warning');
      return;
    }
    if (
      addCashEntry({
        date: selectedDate,
        type,
        headId,
        description:
          description.trim() ||
          pickText(language, headById.get(headId)?.nameTa ?? '', headById.get(headId)?.nameEn ?? ''),
        amountPaise: paise,
      })
    ) {
      setAmount('');
      setDescription('');
      notify(pickText(language, 'ரொக்கப் பதிவு சேர்க்கப்பட்டது', 'Cash entry added'), 'success');
    }
  };

  const handleAddHead = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHeadTa.trim() && !newHeadEn.trim()) return;
    const id = `head-${Date.now()}`;
    upsertCashHead({
      id,
      nameTa: newHeadTa.trim() || newHeadEn.trim(),
      nameEn: newHeadEn.trim() || newHeadTa.trim(),
      category: newHeadCategory,
      defaultType: type,
      active: true,
    });
    setHeadId(id);
    setNewHeadTa('');
    setNewHeadEn('');
    setShowNewHead(false);
    notify(pickText(language, 'புதிய தலைப்பு சேர்க்கப்பட்டது', 'Added new cash head'), 'success');
  };

  return (
    <div>
      <PageHeader
        title={STRINGS.cashbook.title[language]}
        subtitle={pickText(
          language,
          'வங்கி, கைக்கடன், நபர், இடம் போன்ற தலைப்புகளின் கீழ் தினசரி வரவு மற்றும் செலவு பதிவுகள்.',
          'Dated income and expense ledger organized by heads (bank, hand loan, person, place, etc.).'
        )}
      />

      <DayLockBanner />

      {!db.settings.cashBookSecondPageConfirmed && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#edd29b] bg-[var(--accent-ochre-soft)] px-4 py-2.5 text-sm text-[#7e4a05]">
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{STRINGS.cashbook.confirmBanner[language]}</span>
          </div>
          <Button size="sm" variant="ochre" onClick={() => setActiveScreen('settings')}>
            {STRINGS.confirmBadge[language]}
          </Button>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label={STRINGS.cashbook.openingCash[language]}
          value={formatINR(summary.openingBalancePaise)}
        />
        <StatCard
          label={STRINGS.cashbook.income[language]}
          value={formatINR(summary.totalIncomePaise)}
          tone="success"
          icon={<ArrowDownLeft className="h-4 w-4" />}
        />
        <StatCard
          label={STRINGS.cashbook.expense[language]}
          value={formatINR(summary.totalExpensePaise)}
          tone="danger"
          icon={<ArrowUpRight className="h-4 w-4" />}
        />
        <StatCard
          label={STRINGS.cashbook.closingCash[language]}
          value={formatINR(summary.closingBalancePaise)}
          tone="primary"
        />
      </div>

      {/* Add Entry Card */}
      <Card className="mb-5 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-bold text-[var(--ink-primary)]">
            {STRINGS.cashbook.addEntry[language]} ({formatDateIN(selectedDate)})
          </div>
          <Button size="sm" variant="ghost" onClick={() => setShowNewHead((s) => !s)}>
            <Plus className="h-3.5 w-3.5" />
            {STRINGS.cashbook.addHead[language]}
          </Button>
        </div>

        {showNewHead && (
          <form
            onSubmit={handleAddHead}
            className="mb-4 grid gap-2 rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-subtle)] p-3 sm:grid-cols-12"
          >
            <input
              type="text"
              placeholder={pickText(language, 'தலைப்பு (தமிழ்)', 'Head name (Tamil)')}
              value={newHeadTa}
              onChange={(e) => setNewHeadTa(e.target.value)}
              className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm sm:col-span-4"
            />
            <input
              type="text"
              placeholder={pickText(language, 'Head name (English)', 'Head name (English)')}
              value={newHeadEn}
              onChange={(e) => setNewHeadEn(e.target.value)}
              className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm sm:col-span-4"
            />
            <select
              value={newHeadCategory}
              onChange={(e) => setNewHeadCategory(e.target.value as CashBookHead['category'])}
              className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-sm sm:col-span-2"
            >
              <option value="bank">Bank</option>
              <option value="hand_loan">Hand Loan</option>
              <option value="person">Person</option>
              <option value="place">Place</option>
              <option value="collection">Collection</option>
              <option value="expense">Expense</option>
              <option value="other">Other</option>
            </select>
            <Button type="submit" size="sm" variant="primary" className="sm:col-span-2">
              {STRINGS.save[language]}
            </Button>
          </form>
        )}

        <form onSubmit={handleAddEntry} className="grid gap-3 sm:grid-cols-12">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
              {pickText(language, 'வகை', 'Type')}
            </label>
            <select
              disabled={isDateLocked}
              value={type}
              onChange={(e) => setType(e.target.value as 'income' | 'expense')}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 text-sm font-semibold"
            >
              <option value="income">{STRINGS.cashbook.income[language]}</option>
              <option value="expense">{STRINGS.cashbook.expense[language]}</option>
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
              {STRINGS.cashbook.head[language]}
            </label>
            <select
              disabled={isDateLocked}
              value={headId}
              onChange={(e) => {
                setHeadId(e.target.value);
                const h = headById.get(e.target.value);
                if (h) setType(h.defaultType);
              }}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 text-sm"
            >
              {db.cashHeads
                .filter((h) => h.active)
                .map((h) => (
                  <option key={h.id} value={h.id}>
                    {language === 'ta' ? h.nameTa : h.nameEn}
                  </option>
                ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
              {STRINGS.cashbook.description[language]}
            </label>
            <input
              type="text"
              disabled={isDateLocked}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={pickText(language, 'விவரம்...', 'Description...')}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
              {STRINGS.amount[language]} (₹)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              disabled={isDateLocked}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="tabular-nums w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-base font-bold"
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <Button type="submit" variant="primary" className="w-full" disabled={isDateLocked}>
              {STRINGS.add[language]}
            </Button>
          </div>
        </form>
      </Card>

      {/* Filters & Ledger Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span>{STRINGS.cashbook.fromDate[language]}:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="rounded-md border border-[var(--border-strong)] bg-white px-2 py-1 text-xs"
            />
            <span>{STRINGS.cashbook.toDate[language]}:</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-md border border-[var(--border-strong)] bg-white px-2 py-1 text-xs"
            />
            <select
              value={filterHeadId}
              onChange={(e) => setFilterHeadId(e.target.value)}
              className="rounded-md border border-[var(--border-strong)] bg-white px-2 py-1 text-xs"
            >
              <option value="all">{STRINGS.cashbook.allHeads[language]}</option>
              {db.cashHeads.map((h) => (
                <option key={h.id} value={h.id}>
                  {language === 'ta' ? h.nameTa : h.nameEn}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-[var(--border-ledger)] bg-[var(--bg-paper)] text-xs font-bold text-[var(--ink-secondary)]">
              <tr>
                <th className="px-4 py-2.5 text-left">{STRINGS.date[language]}</th>
                <th className="px-3 py-2.5 text-left">{STRINGS.cashbook.head[language]}</th>
                <th className="px-3 py-2.5 text-left">{STRINGS.cashbook.description[language]}</th>
                <th className="px-3 py-2.5 text-right">{STRINGS.cashbook.income[language]}</th>
                <th className="px-3 py-2.5 text-right">{STRINGS.cashbook.expense[language]}</th>
                <th className="w-12 px-2 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-ledger)]">
              {filteredEntries.map((entry) => {
                const head = headById.get(entry.headId);
                return (
                  <tr key={entry.id} className="hover:bg-[var(--bg-paper)]">
                    <td className="tabular-nums px-4 py-2.5 whitespace-nowrap">
                      {formatDateIN(entry.date)}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={entry.type === 'income' ? 'success' : 'danger'}>
                        {head ? (language === 'ta' ? head.nameTa : head.nameEn) : entry.headId}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <span>{entry.description}</span>
                      {entry.isDemoSample && (
                        <Badge tone="neutral" className="ml-2">
                          {STRINGS.sampleBadge[language]}
                        </Badge>
                      )}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--accent-success)]">
                      {entry.type === 'income' ? formatINR(entry.amountPaise) : '—'}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--accent-danger)]">
                      {entry.type === 'expense' ? formatINR(entry.amountPaise) : '—'}
                    </td>
                    <td className="px-2 py-2.5 text-center">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => deleteCashEntry(entry.id)}
                        aria-label="Delete cash entry"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--accent-danger)]" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
              {filteredEntries.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--ink-muted)]">
                    {STRINGS.noData[language]}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
