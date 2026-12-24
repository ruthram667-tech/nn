import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardList,
  IndianRupee,
  Package,
  PackagePlus,
  Receipt,
  Undo2,
  Wallet,
} from 'lucide-react';
import {
  computeAllPartyBillsForDate,
  computeStockSummary,
  formatDateIN,
} from '../domain/calculations';
import { formatINR, formatQty, paiseToRupeesInput, rupeesToPaise } from '../domain/money';
import { STRINGS, partyLabel, pickText, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, DayLockBanner, PageHeader, StatCard } from '../components/ui';

export const DashboardScreen: React.FC = () => {
  const { db, language, selectedDate, isDateLocked, setActiveScreen, setPurchaseQty, upsertRateRule } = useApp();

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

  const partyBills = useMemo(
    () => computeAllPartyBillsForDate(selectedDate, db),
    [selectedDate, db]
  );

  const todayCollectionPaise = useMemo(
    () =>
      db.payments
        .filter((p) => p.date === selectedDate)
        .reduce((sum, p) => sum + p.amountPaise, 0),
    [db.payments, selectedDate]
  );

  const totalOutstandingPaise = useMemo(
    () => partyBills.reduce((sum, b) => sum + Math.max(0, b.newBalancePaise), 0),
    [partyBills]
  );

  const unconfirmedPubs = db.publications.filter((p) => !p.rateConfirmed && p.active);

  const confirmChecklistCount = [
    unconfirmedPubs.length > 0,
    !db.settings.sundayRateConfirmed,
    !db.settings.cashBookSecondPageConfirmed,
  ].filter(Boolean).length;

  return (
    <div>
      <PageHeader
        title={`${STRINGS.dashboard.title[language]} — ${formatDateIN(selectedDate)}`}
        subtitle={pickText(
          language,
          `${db.settings.agencyNameTa} • ஆஃப்லைன் லெட்ஜர் மேலாண்மை`,
          `${db.settings.agencyNameEn} • Fully offline billing & stock management`
        )}
      />

      <DayLockBanner />

      {/* KPI Grid */}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label={STRINGS.dashboard.received[language]}
          value={formatQty(stock.totalReceivedQty)}
          hint={pickText(language, 'பிரதிகள்', 'copies')}
          icon={<PackagePlus className="h-4 w-4" />}
          onClick={() => setActiveScreen('purchase')}
        />
        <StatCard
          label={STRINGS.dashboard.supplied[language]}
          value={formatQty(stock.totalSuppliedQty)}
          hint={pickText(
            language,
            `வீட்டில்: ${stock.totalHomeQty}`,
            `Incl. home: ${stock.totalHomeQty}`
          )}
          tone="primary"
          icon={<ClipboardList className="h-4 w-4" />}
          onClick={() => setActiveScreen('supply')}
        />
        <StatCard
          label={STRINGS.dashboard.balanceCopies[language]}
          value={formatQty(stock.totalBalanceQty)}
          hint={pickText(
            language,
            `திருப்பம்: ${stock.totalReturnsQty}`,
            `Returns: ${stock.totalReturnsQty}`
          )}
          tone={stock.rows.some((r) => r.hasDiscrepancy) ? 'danger' : 'default'}
          icon={<Package className="h-4 w-4" />}
          onClick={() => setActiveScreen('stock')}
        />
        <StatCard
          label={STRINGS.dashboard.stockValue[language]}
          value={formatINR(stock.totalBalanceValuePaise)}
          hint={pickText(language, 'இருப்பு × விலை', 'Balance × Rate')}
          tone="success"
          icon={<IndianRupee className="h-4 w-4" />}
          onClick={() => setActiveScreen('stock')}
        />
        <StatCard
          label={STRINGS.dashboard.todayCollection[language]}
          value={formatINR(todayCollectionPaise)}
          hint={pickText(language, 'பெற்ற தொகை', 'Collected today')}
          tone="primary"
          icon={<Wallet className="h-4 w-4" />}
          onClick={() => setActiveScreen('cashbook')}
        />
        <StatCard
          label={STRINGS.dashboard.totalOutstanding[language]}
          value={formatINR(totalOutstandingPaise)}
          hint={pickText(language, `${partyBills.length} முகவர்கள்`, `${partyBills.length} parties`)}
          tone="danger"
          icon={<Receipt className="h-4 w-4" />}
          onClick={() => setActiveScreen('bills')}
        />
      </div>

      {/* Quick Actions */}
      <Card className="mb-6 p-4">
        <div className="mb-3 text-sm font-bold text-[var(--ink-primary)]">
          {STRINGS.dashboard.quickActions[language]}
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
          <Button variant="primary" size="lg" onClick={() => setActiveScreen('supply')}>
            <ClipboardList className="h-4 w-4" />
            {pickText(language, 'வழங்கல் உள்ளீடு', 'Supply Grid')}
          </Button>
          <Button variant="secondary" size="lg" onClick={() => setActiveScreen('purchase')}>
            <PackagePlus className="h-4 w-4" />
            {pickText(language, 'வரவு பதிவு', 'Enter Purchase')}
          </Button>
          <Button variant="secondary" size="lg" onClick={() => setActiveScreen('returns')}>
            <Undo2 className="h-4 w-4" />
            {pickText(language, 'திருப்பம் / வீட்டில்', 'Returns / Home')}
          </Button>
          <Button variant="secondary" size="lg" onClick={() => setActiveScreen('bills')}>
            <Receipt className="h-4 w-4" />
            {pickText(language, 'பில் & வசூல்', 'Party Bill')}
          </Button>
          <Button variant="secondary" size="lg" onClick={() => setActiveScreen('cashbook')}>
            <Wallet className="h-4 w-4" />
            {pickText(language, 'ரொக்கப் புத்தகம்', 'Cash Book')}
          </Button>
        </div>
      </Card>

      {/* Open [CONFIRM] reminder */}
      {confirmChecklistCount > 0 && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#edd29b] bg-[var(--accent-ochre-soft)] px-4 py-3">
          <div className="flex items-start gap-2.5 text-sm text-[#7e4a05]">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <div className="font-bold">
                {STRINGS.dashboard.openConfirmTitle[language]} ({confirmChecklistCount})
              </div>
              <div className="text-xs sm:text-sm">
                {STRINGS.dashboard.openConfirmDesc[language]}
                {unconfirmedPubs.length > 0 && (
                  <span className="ml-1 font-semibold">
                    [{unconfirmedPubs.map((p) => pubLabel(p, language)).join(', ')}]
                  </span>
                )}
              </div>
            </div>
          </div>
          <Button size="sm" variant="ochre" onClick={() => setActiveScreen('settings')}>
            {STRINGS.dashboard.reviewSettings[language]}
          </Button>
        </div>
      )}

      {/* Split Summary Tables */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <div className="flex items-center justify-between border-b border-[var(--border-ledger)] px-4 py-3">
            <h2 className="text-sm font-bold text-[var(--ink-primary)]">
              {STRINGS.dashboard.stockSnapshot[language]}
            </h2>
            <Button size="sm" variant="ghost" onClick={() => setActiveScreen('stock')}>
              {pickText(language, 'முழு இருப்பு', 'Full Stock')}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--ink-secondary)]">
                <tr>
                  <th className="px-4 py-2.5 text-left">{pickText(language, 'நாளிதழ்', 'Publication')}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.rate[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.stock.received[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.stock.supplied[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.stock.balance[language]}</th>
                  <th className="px-4 py-2.5 text-right">{STRINGS.value[language]}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {stock.rows.map((r) => (
                  <tr key={r.publication.id} className="hover:bg-[var(--bg-paper)]">
                    <td className="px-4 py-2 font-medium text-[var(--ink-primary)]">
                      <span>{pubLabel(r.publication, language)}</span>
                      {!r.isRateConfirmed && (
                        <Badge tone="ochre" className="ml-2">
                          {STRINGS.confirmBadge[language]}
                        </Badge>
                      )}
                    </td>
                    <td className="tabular-nums px-3 py-1.5 text-right">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        disabled={isDateLocked}
                        value={r.ratePaise === 0 ? '' : paiseToRupeesInput(r.ratePaise)}
                        placeholder="0"
                        aria-label={`${r.publication.nameEn} rate`}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => {
                          const paise = rupeesToPaise(e.target.value);
                          upsertRateRule({
                            id: r.rateRule?.id ?? `rate-${r.publication.id}-${selectedDate}`,
                            publicationId: r.publication.id,
                            effectiveFrom: r.rateRule?.effectiveFrom ?? selectedDate,
                            weekday: r.rateRule?.weekday ?? null,
                            ratePaise: paise,
                            isConfirmed: paise > 0,
                          });
                        }}
                        className="tabular-nums w-20 rounded-md border border-[var(--border-ledger)] bg-white px-2 py-1 text-right text-sm font-medium focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] disabled:bg-[var(--bg-subtle)]"
                      />
                    </td>
                    <td className="tabular-nums px-3 py-1.5 text-right">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        disabled={isDateLocked}
                        value={r.receivedQty === 0 ? '' : r.receivedQty}
                        placeholder="0"
                        aria-label={`${r.publication.nameEn} received`}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setPurchaseQty(
                            selectedDate,
                            r.publication.id,
                            raw === '' ? 0 : parseInt(raw, 10) || 0
                          );
                        }}
                        className="tabular-nums w-20 rounded-md border border-[var(--border-ledger)] bg-white px-2 py-1 text-right text-sm font-semibold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] disabled:bg-[var(--bg-subtle)]"
                      />
                    </td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.suppliedQty)}</td>
                    <td
                      className={`tabular-nums px-3 py-2 text-right font-semibold ${
                        r.hasDiscrepancy ? 'text-[var(--accent-danger)]' : ''
                      }`}
                    >
                      {formatQty(r.balanceQty)}
                    </td>
                    <td className="tabular-nums px-4 py-2 text-right font-semibold text-[var(--accent-primary)]">
                      {formatINR(r.balanceValuePaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                <tr>
                  <td className="px-4 py-2.5" colSpan={2}>
                    {STRINGS.total[language]}
                  </td>
                  <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(stock.totalReceivedQty)}</td>
                  <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(stock.totalSuppliedQty)}</td>
                  <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(stock.totalBalanceQty)}</td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-[var(--accent-primary)]">
                    {formatINR(stock.totalBalanceValuePaise)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border-ledger)] px-4 py-3">
            <h2 className="text-sm font-bold text-[var(--ink-primary)]">
              {STRINGS.dashboard.topDues[language]}
            </h2>
            <Button size="sm" variant="ghost" onClick={() => setActiveScreen('bills')}>
              {pickText(language, 'பில்கள்', 'All Bills')}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="divide-y divide-[var(--border-ledger)]">
            {partyBills.length === 0 ? (
              <div className="p-6 text-center text-sm text-[var(--ink-muted)]">
                <p>{pickText(language, 'இன்னும் முகவர்கள் சேர்க்கப்படவில்லை.', 'No parties added yet.')}</p>
                <Button size="sm" variant="secondary" className="mt-3" onClick={() => setActiveScreen('masters')}>
                  {pickText(language, 'முகவர் சேர்க்க', 'Add Parties')}
                </Button>
              </div>
            ) : (
              partyBills
                .slice()
                .sort((a, b) => b.newBalancePaise - a.newBalancePaise)
                .map((bill) => (
                  <button
                    key={bill.party.id}
                    type="button"
                    onClick={() => setActiveScreen('bills')}
                    className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left transition hover:bg-[var(--bg-paper)]"
                  >
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ink-primary)]">
                        <span>{partyLabel(bill.party, language)}</span>
                      </div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        {pickText(language, 'பழையது', 'Old')}: {formatINR(bill.previousBalancePaise)} •{' '}
                        {pickText(language, 'நிகரம்', 'Net')}: {formatINR(bill.netPaise)}
                      </div>
                    </div>
                    <div className="tabular-nums text-right">
                      <div
                        className={`text-sm font-bold ${
                          bill.newBalancePaise > 0
                            ? 'text-[var(--accent-danger)]'
                            : 'text-[var(--accent-success)]'
                        }`}
                      >
                        {formatINR(bill.newBalancePaise)}
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        {pickText(language, 'பாக்கி', 'Due')}
                      </div>
                    </div>
                  </button>
                ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};
