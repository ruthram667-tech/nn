import React, { useMemo, useState } from 'react';
import { IndianRupee, Printer, Trash2 } from 'lucide-react';
import {
  computeAllPartyBillsForDate,
  computePartyBill,
  formatDateIN,
} from '../domain/calculations';
import {
  bpsToPercentLabel,
  formatINR,
  formatQty,
  rupeesToPaise,
} from '../domain/money';
import type { PaymentEntry, PrinterMode } from '../domain/types';
import { STRINGS, partyLabel, pickText, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { printWithMode } from '../utils/export';
import { Badge, Button, Card, DayLockBanner, PageHeader } from '../components/ui';

export const PartyBillsScreen: React.FC = () => {
  const { db, language, selectedDate, isDateLocked, addPayment, deletePayment, notify, setActiveScreen } = useApp();

  const billableParties = useMemo(
    () =>
      [...db.parties]
        .filter((p) => p.active && (!p.isHome || db.settings.billIndividualHouseCustomers))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [db.parties, db.settings.billIndividualHouseCustomers]
  );

  const [selectedPartyId, setSelectedPartyId] = useState<string>(
    billableParties[0]?.id ?? ''
  );
  const [previewMode, setPreviewMode] = useState<PrinterMode>(db.settings.printerMode);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<PaymentEntry['mode']>('cash');
  const [payNote, setPayNote] = useState('');

  const allBills = useMemo(() => computeAllPartyBillsForDate(selectedDate, db), [selectedDate, db]);

  const activeParty =
    billableParties.find((p) => p.id === selectedPartyId) ?? billableParties[0];

  const bill = useMemo(
    () => (activeParty ? computePartyBill(activeParty, selectedDate, db) : null),
    [activeParty, selectedDate, db]
  );

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeParty) return;
    const paise = rupeesToPaise(payAmount);
    if (paise <= 0) {
      notify(pickText(language, 'சரியான தொகையை உள்ளிடவும்', 'Enter a valid amount'), 'warning');
      return;
    }
    if (
      addPayment({
        date: selectedDate,
        partyId: activeParty.id,
        amountPaise: paise,
        mode: payMode,
        note: payNote.trim() || undefined,
      })
    ) {
      setPayAmount('');
      setPayNote('');
      notify(
        pickText(language, 'வசூல் பதிவு செய்யப்பட்டது', 'Payment recorded'),
        'success'
      );
    }
  };

  const handlePrint = (mode: PrinterMode) => {
    setPreviewMode(mode);
    window.setTimeout(() => printWithMode(mode), 60);
  };

  return (
    <div>
      <PageHeader
        title={`${STRINGS.bills.title[language]} — ${formatDateIN(selectedDate)}`}
        subtitle={pickText(
          language,
          'கணக்கீடு: மொத்தம் − கழிவு = நிகரம் • நிகரம் + பழைய பாக்கி − வசூல் = புதிய பாக்கி',
          'Formula: Gross − Commission − Returns = Net • Net + Old Balance − Paid = New Balance (பாக்கி)'
        )}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => handlePrint('a4')}>
              <Printer className="h-4 w-4" />
              {STRINGS.printA4[language]}
            </Button>
            <Button variant="primary" size="sm" onClick={() => handlePrint('thermal80')}>
              <Printer className="h-4 w-4" />
              {STRINGS.printThermal[language]}
            </Button>
          </>
        }
      />

      <DayLockBanner />

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Party selector sidebar */}
        <Card className="no-print overflow-hidden lg:col-span-4">
          <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-2.5 text-xs font-bold text-[var(--ink-secondary)]">
            {STRINGS.bills.allParties[language]} ({allBills.length})
          </div>
          <div className="divide-y divide-[var(--border-ledger)]">
            {allBills.length === 0 && (
              <div className="p-6 text-center text-sm text-[var(--ink-muted)]">
                <p>{pickText(language, 'இன்னும் முகவர்கள் சேர்க்கப்படவில்லை.', 'No parties added yet.')}</p>
                <Button size="sm" variant="secondary" className="mt-3" onClick={() => setActiveScreen('masters')}>
                  {pickText(language, 'முகவர் சேர்க்க', 'Add Parties')}
                </Button>
              </div>
            )}
            {allBills.map((b) => {
              const selected = activeParty?.id === b.party.id;
              return (
                <button
                  key={b.party.id}
                  type="button"
                  onClick={() => setSelectedPartyId(b.party.id)}
                  className={`flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left transition ${
                    selected
                      ? 'bg-[var(--accent-soft)] ring-1 ring-inset ring-[var(--accent-primary)]'
                      : 'hover:bg-[var(--bg-paper)]'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--ink-primary)]">
                      <span>{partyLabel(b.party, language)}</span>
                      {b.party.isDemoSample === false && (
                        <Badge tone="success">{STRINGS.verifiedBadge[language]}</Badge>
                      )}
                    </div>
                    <div className="tabular-nums mt-0.5 text-xs text-[var(--ink-muted)]">
                      {pickText(language, 'நிகரம்', 'Net')}: {formatINR(b.netPaise)} •{' '}
                      {pickText(language, 'வசூல்', 'Paid')}: {formatINR(b.paidPaise)}
                    </div>
                  </div>
                  <div className="tabular-nums text-right">
                    <div
                      className={`text-base font-bold ${
                        b.newBalancePaise > 0
                          ? 'text-[var(--accent-danger)]'
                          : 'text-[var(--accent-success)]'
                      }`}
                    >
                      {formatINR(b.newBalancePaise)}
                    </div>
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      {pickText(language, 'பாக்கி', 'Due')}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        {/* Active Party Bill & Payment Panel */}
        {bill && (
          <div className="space-y-4 lg:col-span-8">
            {/* Preview Switch */}
            <div className="no-print flex flex-wrap items-center justify-between gap-2">
              <div className="flex rounded-lg border border-[var(--border-strong)] bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewMode('a4')}
                  className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold ${
                    previewMode === 'a4'
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  {STRINGS.bills.billPreviewA4[language]}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('thermal80')}
                  className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold ${
                    previewMode === 'thermal80'
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  {STRINGS.bills.billPreviewThermal[language]}
                </button>
              </div>
              <Badge tone="neutral">
                {pickText(language, 'கழிவு விகிதம்', 'Commission')}:{' '}
                {bpsToPercentLabel(bill.party.commissionBps)}%
              </Badge>
            </div>

            {/* Bill View: A4 or 80mm Thermal */}
            {previewMode === 'thermal80' ? (
              <div className="print-surface thermal-preview-box thermal-receipt">
                <div className="border-b border-dashed border-gray-400 pb-2 text-center">
                  <div className="text-sm font-bold">
                    {pickText(language, db.settings.agencyNameTa, db.settings.agencyNameEn)}
                  </div>
                  <div className="text-[11px] text-gray-600">{STRINGS.bills.receiptTitle[language]}</div>
                  <div className="tabular-nums mt-1 text-[11px]">
                    {formatDateIN(selectedDate)} • {partyLabel(bill.party, language)}
                  </div>
                </div>
                <table className="my-2 w-full text-[11px]">
                  <thead className="border-b border-dashed border-gray-400">
                    <tr>
                      <th className="py-1 text-left">{pickText(language, 'நாளிதழ்', 'Item')}</th>
                      <th className="py-1 text-right">{pickText(language, 'எண்', 'Qty')}</th>
                      <th className="py-1 text-right">{pickText(language, 'விலை', 'Rate')}</th>
                      <th className="py-1 text-right">{pickText(language, 'தொகை', 'Amt')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bill.lines
                      .filter((l) => l.suppliedQty > 0 || l.returnedQty > 0)
                      .map((l) => (
                        <tr key={l.publication.id}>
                          <td className="py-0.5">{pubLabel(l.publication, language)}</td>
                          <td className="tabular-nums py-0.5 text-right">{l.suppliedQty}</td>
                          <td className="tabular-nums py-0.5 text-right">{formatINR(l.ratePaise)}</td>
                          <td className="tabular-nums py-0.5 text-right">{formatINR(l.grossPaise)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                <div className="space-y-1 border-t border-dashed border-gray-400 pt-2 text-[11.5px]">
                  <div className="flex justify-between">
                    <span>{pickText(language, 'மொத்தம்', 'Gross')}</span>
                    <span className="tabular-nums">{formatINR(bill.grossPaise)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{pickText(language, 'கழிவு', 'Commission')}</span>
                    <span className="tabular-nums">−{formatINR(bill.commissionPaise)}</span>
                  </div>
                  {bill.returnCreditPaise > 0 && (
                    <div className="flex justify-between">
                      <span>{pickText(language, 'திருப்பம்', 'Returns')}</span>
                      <span className="tabular-nums">−{formatINR(bill.returnCreditPaise)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-dotted border-gray-400 pt-1 font-bold">
                    <span>{pickText(language, 'நிகரம்', 'Net Bill')}</span>
                    <span className="tabular-nums">{formatINR(bill.netPaise)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{STRINGS.bills.oldBalance[language]}</span>
                    <span className="tabular-nums">{formatINR(bill.previousBalancePaise)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>{STRINGS.bills.totalDue[language]}</span>
                    <span className="tabular-nums">{formatINR(bill.totalDuePaise)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{STRINGS.bills.paidToday[language]}</span>
                    <span className="tabular-nums">−{formatINR(bill.paidPaise)}</span>
                  </div>
                  <div className="flex justify-between border-t border-gray-800 pt-1 text-sm font-bold">
                    <span>{STRINGS.bills.newBalance[language]}</span>
                    <span className="tabular-nums">{formatINR(bill.newBalancePaise)}</span>
                  </div>
                </div>
                <div className="mt-3 border-t border-dashed border-gray-400 pt-1.5 text-center text-[10px] text-gray-500">
                  {pickText(language, 'நன்றி!', 'Thank you!')}
                </div>
              </div>
            ) : (
              <Card className="print-surface overflow-hidden">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-5 py-4">
                  <div>
                    <div className="text-lg font-bold text-[var(--ink-primary)]">
                      {partyLabel(bill.party, language)}
                    </div>
                    <div className="text-xs text-[var(--ink-secondary)]">
                      {pickText(language, db.settings.agencyNameTa, db.settings.agencyNameEn)} •{' '}
                      {formatDateIN(selectedDate)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs font-semibold text-[var(--ink-muted)]">
                      {STRINGS.bills.newBalance[language]}
                    </div>
                    <div className="tabular-nums text-2xl font-bold text-[var(--accent-danger)]">
                      {formatINR(bill.newBalancePaise)}
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b border-[var(--border-ledger)] bg-[var(--bg-paper)] text-xs font-bold text-[var(--ink-secondary)]">
                      <tr>
                        <th className="px-4 py-2.5 text-left">{pickText(language, 'நாளிதழ்', 'Publication')}</th>
                        <th className="px-3 py-2.5 text-right">{STRINGS.copies[language]}</th>
                        <th className="px-3 py-2.5 text-right">{STRINGS.rate[language]}</th>
                        <th className="px-3 py-2.5 text-right">{pickText(language, 'தொகை', 'Gross')}</th>
                        <th className="px-3 py-2.5 text-right">{pickText(language, 'கழிவு %', 'Comm %')}</th>
                        <th className="px-3 py-2.5 text-right">{STRINGS.bills.commission[language]}</th>
                        <th className="px-3 py-2.5 text-right">{pickText(language, 'திருப்பம்', 'Ret')}</th>
                        <th className="px-4 py-2.5 text-right">{pickText(language, 'நிகரம்', 'Net')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-ledger)]">
                      {bill.lines
                        .filter((l) => l.suppliedQty > 0 || l.returnedQty > 0)
                        .map((l) => (
                          <tr key={l.publication.id}>
                            <td className="px-4 py-2 font-semibold">{pubLabel(l.publication, language)}</td>
                            <td className="tabular-nums px-3 py-2 text-right">{formatQty(l.suppliedQty)}</td>
                            <td className="tabular-nums px-3 py-2 text-right">{formatINR(l.ratePaise)}</td>
                            <td className="tabular-nums px-3 py-2 text-right font-medium">{formatINR(l.grossPaise)}</td>
                            <td className="tabular-nums px-3 py-2 text-right text-[var(--ink-muted)]">
                              {bpsToPercentLabel(l.commissionBps)}%
                            </td>
                            <td className="tabular-nums px-3 py-2 text-right text-[var(--ink-secondary)]">
                              −{formatINR(l.commissionPaise)}
                            </td>
                            <td className="tabular-nums px-3 py-2 text-right text-[var(--ink-secondary)]">
                              {l.returnedQty > 0 ? `${l.returnedQty} (−${formatINR(l.returnCreditPaise)})` : '—'}
                            </td>
                            <td className="tabular-nums px-4 py-2 text-right font-bold text-[var(--accent-primary)]">
                              {formatINR(l.netPaise)}
                            </td>
                          </tr>
                        ))}
                      {bill.totalSuppliedQty === 0 && bill.totalReturnedQty === 0 && (
                        <tr>
                          <td colSpan={8} className="px-4 py-6 text-center text-[var(--ink-muted)]">
                            {pickText(
                              language,
                              'இந்த நாளில் வழங்கல் பதிவு இல்லை.',
                              'No supply recorded on this date.'
                            )}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Settlement Summary Box */}
                <div className="grid gap-3 border-t-2 border-[var(--border-strong)] bg-[var(--bg-paper)] p-5 sm:grid-cols-2">
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-[var(--ink-secondary)]">{STRINGS.bills.gross[language]}</span>
                      <span className="tabular-nums font-semibold">{formatINR(bill.grossPaise)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--ink-secondary)]">{STRINGS.bills.commission[language]}</span>
                      <span className="tabular-nums font-semibold">−{formatINR(bill.commissionPaise)}</span>
                    </div>
                    {bill.returnCreditPaise > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[var(--ink-secondary)]">{STRINGS.bills.returnCredit[language]}</span>
                        <span className="tabular-nums font-semibold">−{formatINR(bill.returnCreditPaise)}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-[var(--border-ledger)] pt-2 text-base font-bold text-[var(--accent-primary)]">
                      <span>{STRINGS.bills.netBill[language]}</span>
                      <span className="tabular-nums">{formatINR(bill.netPaise)}</span>
                    </div>
                  </div>
                  <div className="space-y-2 rounded-xl border border-[var(--border-ledger)] bg-white p-3.5 text-sm">
                    <div className="flex justify-between">
                      <span className="text-[var(--ink-secondary)]">{STRINGS.bills.oldBalance[language]}</span>
                      <span className="tabular-nums font-semibold">{formatINR(bill.previousBalancePaise)}</span>
                    </div>
                    <div className="flex justify-between font-bold">
                      <span>{STRINGS.bills.totalDue[language]}</span>
                      <span className="tabular-nums">{formatINR(bill.totalDuePaise)}</span>
                    </div>
                    <div className="flex justify-between text-[var(--accent-success)]">
                      <span>{STRINGS.bills.paidToday[language]}</span>
                      <span className="tabular-nums font-bold">−{formatINR(bill.paidPaise)}</span>
                    </div>
                    <div className="flex justify-between border-t border-[var(--border-strong)] pt-2 text-base font-bold text-[var(--accent-danger)]">
                      <span>{STRINGS.bills.newBalance[language]}</span>
                      <span className="tabular-nums">{formatINR(bill.newBalancePaise)}</span>
                    </div>
                  </div>
                </div>
              </Card>
            )}

            {/* Payment Entry Form */}
            <Card className="no-print p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
                <IndianRupee className="h-4 w-4 text-[var(--accent-primary)]" />
                {STRINGS.bills.recordPayment[language]} — {partyLabel(bill.party, language)}
              </div>
              <form onSubmit={handleRecordPayment} className="grid gap-3 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
                    {STRINGS.amount[language]} (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={isDateLocked}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="1500"
                    className="tabular-nums w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-base font-bold"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
                    {STRINGS.bills.paymentMode[language]}
                  </label>
                  <select
                    disabled={isDateLocked}
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value as PaymentEntry['mode'])}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm font-medium"
                  >
                    <option value="cash">{STRINGS.bills.cash[language]}</option>
                    <option value="upi">{STRINGS.bills.upi[language]}</option>
                    <option value="bank">{STRINGS.bills.bank[language]}</option>
                    <option value="cheque">{STRINGS.bills.cheque[language]}</option>
                  </select>
                </div>
                <div className="sm:col-span-4">
                  <label className="mb-1 block text-xs font-semibold text-[var(--ink-secondary)]">
                    {STRINGS.note[language]}
                  </label>
                  <input
                    type="text"
                    disabled={isDateLocked}
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    placeholder={pickText(language, 'விருப்பக் குறிப்பு', 'Optional note')}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex items-end sm:col-span-2">
                  <Button type="submit" variant="primary" className="w-full" disabled={isDateLocked}>
                    {STRINGS.add[language]}
                  </Button>
                </div>
              </form>

              {bill.payments.length > 0 && (
                <div className="mt-4 border-t border-[var(--border-ledger)] pt-3">
                  <div className="mb-2 text-xs font-bold text-[var(--ink-secondary)]">
                    {pickText(language, 'இன்றைய வசூல் பதிவுகள்', 'Payments on this date')}
                  </div>
                  <div className="space-y-1.5">
                    {bill.payments.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                      >
                        <div>
                          <span className="tabular-nums font-bold text-[var(--accent-success)]">
                            {formatINR(p.amountPaise)}
                          </span>
                          <Badge tone="neutral" className="ml-2">
                            {STRINGS.bills[p.mode][language]}
                          </Badge>
                          {p.note && (
                            <span className="ml-2 text-xs text-[var(--ink-secondary)]">{p.note}</span>
                          )}
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isDateLocked}
                          onClick={() => deletePayment(p.id)}
                          aria-label="Delete payment"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--accent-danger)]" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
};
