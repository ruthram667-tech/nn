import React, { useMemo, useState } from 'react';
import { Home, Info, Undo2 } from 'lucide-react';
import { formatDateIN } from '../domain/calculations';
import { formatQty } from '../domain/money';
import { STRINGS, partyLabel, pickText, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, DayLockBanner, PageHeader } from '../components/ui';

export const ReturnsHomeScreen: React.FC = () => {
  const { db, language, selectedDate, isDateLocked, setReturnQty, setSupplyQty, setActiveScreen } =
    useApp();
  const [tab, setTab] = useState<'returns' | 'home'>('returns');

  const pubs = useMemo(
    () => [...db.publications].filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [db.publications]
  );

  const agentParties = useMemo(
    () =>
      [...db.parties]
        .filter((p) => p.active && !p.isHome)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [db.parties]
  );

  const homeParties = useMemo(
    () =>
      [...db.parties]
        .filter((p) => p.active && p.isHome)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [db.parties]
  );

  const returnMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of db.returns) {
      if (r.date === selectedDate) map.set(`${r.partyId}::${r.publicationId}`, r.quantity);
    }
    return map;
  }, [db.returns, selectedDate]);

  const supplyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of db.supplies) {
      if (s.date === selectedDate) map.set(`${s.partyId}::${s.publicationId}`, s.quantity);
    }
    return map;
  }, [db.supplies, selectedDate]);

  const modeDescription = {
    credit_and_restock: pickText(
      language,
      'பில்லில் கழித்து + இருப்பிலும் சேர் (Received − Supplied + Returns)',
      'Credit party bill AND restock balance (Received − Supplied + Returns)'
    ),
    credit_only: pickText(
      language,
      'பில்லில் மட்டும் கழி (இருப்பில் சேர்க்க வேண்டாம்)',
      'Credit party bill only (do not add back to agency stock)'
    ),
    restock_only: pickText(
      language,
      'இருப்பில் மட்டும் சேர் (பில்லில் தானாக கழிக்க வேண்டாம்)',
      'Restock agency balance only (do not auto-credit party bill)'
    ),
  }[db.settings.returnMode];

  const creditBasisLabel =
    db.settings.returnCreditBasis === 'net_after_commission'
      ? pickText(language, 'கழிவு போக நிகர விலை', 'Net rate after commission')
      : pickText(language, 'முழு அச்சு விலை', 'Gross cover rate');

  return (
    <div>
      <PageHeader
        title={`${STRINGS.returns.title[language]} — ${formatDateIN(selectedDate)}`}
        actions={
          <div className="flex rounded-lg border border-[var(--border-strong)] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setTab('returns')}
              className={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition ${
                tab === 'returns'
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <Undo2 className="h-4 w-4" />
              {STRINGS.returns.returnsTab[language]}
            </button>
            <button
              type="button"
              onClick={() => setTab('home')}
              className={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition ${
                tab === 'home'
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <Home className="h-4 w-4" />
              {STRINGS.returns.homeTab[language]}
            </button>
          </div>
        }
      />

      <DayLockBanner />

      {tab === 'returns' ? (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#edd29b] bg-[var(--accent-ochre-soft)] px-4 py-2.5 text-sm text-[#7e4a05]">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>{STRINGS.returns.modeLabel[language]}</strong> {modeDescription} •{' '}
                {creditBasisLabel}
              </span>
            </div>
            <Button size="sm" variant="ochre" onClick={() => setActiveScreen('settings')}>
              {STRINGS.confirmBadge[language]}
            </Button>
          </div>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead className="bg-[var(--bg-subtle)] text-xs font-bold text-[var(--ink-primary)]">
                  <tr>
                    <th className="sticky left-0 z-10 min-w-[180px] border-r border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-3 text-left">
                      {STRINGS.supply.partyCol[language]}
                    </th>
                    {pubs.map((pub) => (
                      <th
                        key={pub.id}
                        className="min-w-[74px] border-r border-[var(--border-ledger)] px-2 py-2.5 text-center"
                      >
                        {pubLabel(pub, language)}
                      </th>
                    ))}
                    <th className="px-3 py-3 text-right">{STRINGS.total[language]}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-ledger)]">
                  {agentParties.map((party) => {
                    const rowSum = pubs.reduce(
                      (acc, pub) => acc + (returnMap.get(`${party.id}::${pub.id}`) ?? 0),
                      0
                    );
                    return (
                      <tr key={party.id} className="hover:bg-[var(--bg-paper)]">
                        <td className="sticky left-0 z-10 border-r border-[var(--border-ledger)] bg-white px-3 py-2 font-semibold">
                          {partyLabel(party, language)}
                        </td>
                        {pubs.map((pub) => {
                          const key = `${party.id}::${pub.id}`;
                          const val = returnMap.get(key) ?? 0;
                          return (
                            <td key={pub.id} className="border-r border-[var(--border-ledger)] p-1">
                              <input
                                type="number"
                                min={0}
                                step={1}
                                disabled={isDateLocked}
                                value={val === 0 ? '' : val}
                                placeholder="0"
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setReturnQty(
                                    selectedDate,
                                    party.id,
                                    pub.id,
                                    raw === '' ? 0 : parseInt(raw, 10) || 0
                                  );
                                }}
                                className="tabular-nums w-full min-w-[54px] rounded-md border border-transparent bg-transparent px-1 py-1.5 text-center text-base font-semibold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] disabled:cursor-not-allowed"
                              />
                            </td>
                          );
                        })}
                        <td className="tabular-nums bg-[var(--bg-subtle)] px-3 py-2 text-right font-bold">
                          {formatQty(rowSum)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                  <tr>
                    <td className="sticky left-0 border-r border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-2.5">
                      {STRINGS.total[language]}
                    </td>
                    {pubs.map((pub) => {
                      const colTotal = agentParties.reduce(
                        (s, p) => s + (returnMap.get(`${p.id}::${pub.id}`) ?? 0),
                        0
                      );
                      return (
                        <td key={pub.id} className="tabular-nums border-r border-[var(--border-ledger)] px-2 py-2.5 text-center">
                          {formatQty(colTotal)}
                        </td>
                      );
                    })}
                    <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-primary)]">
                      {formatQty(
                        db.returns
                          .filter((r) => r.date === selectedDate)
                          .reduce((s, r) => s + r.quantity, 0)
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>
        </>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-[#bfd8d1] bg-[var(--accent-soft)] px-4 py-2.5 text-sm text-[var(--accent-primary)]">
            <Info className="h-4 w-4 shrink-0" />
            <span>{STRINGS.returns.homeInfo[language]}</span>
            <Badge tone="primary">
              {db.settings.includeHomeInStock
                ? pickText(language, 'இருப்பு கணக்கில் சேர்க்கப்படுகிறது', 'Included in Stock')
                : pickText(language, 'இருப்பு கணக்கிற்கு வெளியே', 'Excluded from Stock')}
            </Badge>
          </div>

          <Card className="overflow-hidden">
            {homeParties.length === 0 ? (
              <div className="p-8 text-center text-sm text-[var(--ink-secondary)]">
                {pickText(
                  language,
                  'வீட்டில் / சொந்த விநியோக வரிசை இல்லை. பதிப்புகள் & முகவர்கள் பக்கத்தில் "வீட்டில்" வகை முகவரைச் சேர்க்கவும்.',
                  'No Home/Own distribution line found. Add a party marked as Home in Masters.'
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-[var(--bg-subtle)] text-xs font-bold text-[var(--ink-secondary)]">
                    <tr>
                      <th className="px-4 py-3 text-left">{pickText(language, 'நாளிதழ்', 'Publication')}</th>
                      {homeParties.map((hp) => (
                        <th key={hp.id} className="px-4 py-3 text-right">
                          {partyLabel(hp, language)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-ledger)]">
                    {pubs.map((pub) => (
                      <tr key={pub.id} className="hover:bg-[var(--bg-paper)]">
                        <td className="px-4 py-2.5 font-semibold text-[var(--ink-primary)]">
                          {pubLabel(pub, language)}
                        </td>
                        {homeParties.map((hp) => {
                          const qty = supplyMap.get(`${hp.id}::${pub.id}`) ?? 0;
                          return (
                            <td key={hp.id} className="px-4 py-2 text-right">
                              <input
                                type="number"
                                min={0}
                                step={1}
                                disabled={isDateLocked}
                                value={qty === 0 ? '' : qty}
                                placeholder="0"
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setSupplyQty(
                                    selectedDate,
                                    hp.id,
                                    pub.id,
                                    raw === '' ? 0 : parseInt(raw, 10) || 0
                                  );
                                }}
                                className="tabular-nums w-24 rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-right text-base font-bold focus:border-[var(--accent-primary)] focus:bg-[var(--accent-soft)] disabled:bg-[var(--bg-subtle)]"
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                    <tr>
                      <td className="px-4 py-3">{STRINGS.total[language]}</td>
                      {homeParties.map((hp) => {
                        const total = pubs.reduce(
                          (s, pub) => s + (supplyMap.get(`${hp.id}::${pub.id}`) ?? 0),
                          0
                        );
                        return (
                          <td key={hp.id} className="tabular-nums px-4 py-3 text-right text-base text-[var(--accent-primary)]">
                            {formatQty(total)}
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
};
