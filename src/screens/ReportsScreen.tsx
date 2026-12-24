import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import {
  computeAllPartyBillsForDate,
  computeCashBookSummary,
  computePartyStatement,
  computePublicationSalesRange,
  computeStockSummary,
  formatDateIN,
  getMonthEndISO,
} from '../domain/calculations';
import { formatINR, formatQty } from '../domain/money';
import type { ReportId } from '../domain/types';
import { STRINGS, partyLabel, pickText, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { exportToCsv, exportToExcel, printWithMode } from '../utils/export';
import { Button, Card, PageHeader } from '../components/ui';

const REPORT_IDS: ReportId[] = [
  'daily_supply',
  'purchase_vs_supply',
  'party_statement',
  'monthly_bill',
  'outstanding_list',
  'publication_sales',
  'cash_book',
];

export const ReportsScreen: React.FC = () => {
  const { db, language, selectedDate } = useApp();
  const [reportId, setReportId] = useState<ReportId>('daily_supply');
  const [fromDate, setFromDate] = useState(selectedDate.slice(0, 7) + '-01');
  const [toDate, setToDate] = useState(() => getMonthEndISO(selectedDate));
  const [partyId, setPartyId] = useState(db.parties[0]?.id ?? 'neelakandan');

  const pubs = useMemo(
    () => [...db.publications].filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [db.publications]
  );

  const parties = useMemo(
    () => [...db.parties].filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [db.parties]
  );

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

  const allBillsToday = useMemo(
    () => computeAllPartyBillsForDate(selectedDate, db),
    [selectedDate, db]
  );

  const activeParty = parties.find((p) => p.id === partyId) ?? parties[0];

  const statement = useMemo(
    () => (activeParty ? computePartyStatement(activeParty, fromDate, toDate, db) : null),
    [activeParty, fromDate, toDate, db]
  );

  const pubSalesRange = useMemo(
    () => computePublicationSalesRange(fromDate, toDate, db),
    [fromDate, toDate, db]
  );

  const cashFiltered = useMemo(
    () =>
      db.cashEntries
        .filter((c) => c.date >= fromDate && c.date <= toDate)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [db.cashEntries, fromDate, toDate]
  );

  const cashSummary = useMemo(
    () =>
      computeCashBookSummary(
        cashFiltered,
        db.cashHeads,
        db.settings.cashBookOpeningBalancePaise
      ),
    [cashFiltered, db.cashHeads, db.settings.cashBookOpeningBalancePaise]
  );

  const buildRowsForExport = (): Array<Array<string | number>> => {
    switch (reportId) {
      case 'daily_supply': {
        const header = ['Party', ...pubs.map((p) => pubLabel(p, language)), 'Total'];
        const body = parties.map((party) => {
          const vals = pubs.map(
            (pub) =>
              db.supplies.find(
                (s) => s.date === selectedDate && s.partyId === party.id && s.publicationId === pub.id
              )?.quantity ?? 0
          );
          return [partyLabel(party, language), ...vals, vals.reduce((a, b) => a + b, 0)];
        });
        body.push([
          STRINGS.total[language],
          ...pubs.map((pub) => stock.rows.find((r) => r.publication.id === pub.id)?.suppliedQty ?? 0),
          stock.totalSuppliedQty,
        ]);
        return [header, ...body];
      }
      case 'purchase_vs_supply': {
        const header = ['Publication', 'Rate (Rs)', 'Received', 'Supplied', 'Returns', 'Balance', 'Value (Rs)'];
        const body = stock.rows.map((r) => [
          pubLabel(r.publication, language),
          r.ratePaise / 100,
          r.receivedQty,
          r.suppliedQty,
          r.returnsQty,
          r.balanceQty,
          r.balanceValuePaise / 100,
        ]);
        return [header, ...body];
      }
      case 'party_statement': {
        const header = ['Date', 'Copies', 'Returns', 'Gross (Rs)', 'Comm (Rs)', 'Net (Rs)', 'Paid (Rs)', 'Balance (Rs)'];
        const body = (statement?.rows ?? []).map((r) => [
          formatDateIN(r.date),
          r.suppliedQty,
          r.returnedQty,
          r.grossPaise / 100,
          r.commissionPaise / 100,
          r.netPaise / 100,
          r.paidPaise / 100,
          r.runningBalancePaise / 100,
        ]);
        return [header, ...body];
      }
      case 'monthly_bill': {
        const header = ['Party', 'Copies', 'Gross (Rs)', 'Comm (Rs)', 'Returns (Rs)', 'Net (Rs)', 'Paid (Rs)', 'Closing Balance (Rs)'];
        const body = parties
          .filter((p) => !p.isHome || db.settings.billIndividualHouseCustomers)
          .map((party) => {
            const st = computePartyStatement(party, fromDate, toDate, db);
            const gross = st.rows.reduce((s, r) => s + r.grossPaise, 0);
            const comm = st.rows.reduce((s, r) => s + r.commissionPaise, 0);
            const ret = st.rows.reduce((s, r) => s + r.returnCreditPaise, 0);
            return [
              partyLabel(party, language),
              st.totalSuppliedQty,
              gross / 100,
              comm / 100,
              ret / 100,
              st.totalNetPaise / 100,
              st.totalPaidPaise / 100,
              st.closingBalancePaise / 100,
            ];
          });
        return [header, ...body];
      }
      case 'outstanding_list': {
        const header = ['Party', 'Phone', 'Area', 'Old Balance (Rs)', 'Today Net (Rs)', 'Paid (Rs)', 'Balance Due (Rs)'];
        return [
          header,
          ...allBillsToday.map((b) => [
            partyLabel(b.party, language),
            b.party.phone,
            b.party.area,
            b.previousBalancePaise / 100,
            b.netPaise / 100,
            b.paidPaise / 100,
            b.newBalancePaise / 100,
          ]),
        ];
      }
      case 'publication_sales': {
        const header = ['Publication', 'Received', 'Supplied', 'Returns', 'Net Sold', 'Balance', 'Gross Sales (Rs)'];
        return [
          header,
          ...pubSalesRange.map((r) => [
            pubLabel(r.publication, language),
            r.receivedQty,
            r.suppliedQty,
            r.returnedQty,
            r.netSoldQty,
            r.balanceQty,
            r.grossSalesPaise / 100,
          ]),
        ];
      }
      case 'cash_book': {
        const header = ['Date', 'Type', 'Head', 'Description', 'Amount (Rs)'];
        const headMap = new Map(db.cashHeads.map((h) => [h.id, language === 'ta' ? h.nameTa : h.nameEn]));
        return [
          header,
          ...cashFiltered.map((c) => [
            formatDateIN(c.date),
            c.type,
            headMap.get(c.headId) ?? c.headId,
            c.description,
            c.amountPaise / 100,
          ]),
        ];
      }
    }
  };

  const handleExportExcel = () => {
    exportToExcel(`report-${reportId}-${selectedDate}.xlsx`, [
      { name: STRINGS.reports[reportId].en, rows: buildRowsForExport() },
    ]);
  };

  const handleExportCsv = () => {
    exportToCsv(`report-${reportId}-${selectedDate}.csv`, buildRowsForExport());
  };

  const usesRange = ['party_statement', 'monthly_bill', 'publication_sales', 'cash_book'].includes(
    reportId
  );

  return (
    <div>
      <PageHeader
        title={STRINGS.reports.title[language]}
        subtitle={pickText(
          language,
          'A4, PDF மற்றும் 80mm தெர்மல் அச்சு வசதி • Excel (.xlsx) & CSV பதிவிறக்கம்',
          'Print-ready A4, PDF, and 80mm thermal layouts • Offline Excel (.xlsx) & CSV export'
        )}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleExportExcel}>
              <FileSpreadsheet className="h-4 w-4" />
              {STRINGS.exportExcel[language]}
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportCsv}>
              <Download className="h-4 w-4" />
              {STRINGS.exportCsv[language]}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => printWithMode('a4', reportId === 'daily_supply')}>
              <Printer className="h-4 w-4" />
              {STRINGS.printA4[language]}
            </Button>
            <Button variant="primary" size="sm" onClick={() => printWithMode('thermal80')}>
              <Printer className="h-4 w-4" />
              {STRINGS.printThermal[language]}
            </Button>
          </>
        }
      />

      {/* Report Tabs */}
      <div className="no-print mb-4 flex flex-wrap gap-1.5">
        {REPORT_IDS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setReportId(id)}
            className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
              reportId === id
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                : 'border-[var(--border-ledger)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            {STRINGS.reports[id][language]}
          </button>
        ))}
      </div>

      {/* Filters */}
      {(usesRange || reportId === 'party_statement') && (
        <Card className="no-print mb-4 flex flex-wrap items-center gap-3 px-4 py-3 text-xs font-semibold">
          {usesRange && (
            <>
              <label className="flex items-center gap-1.5">
                {STRINGS.cashbook.fromDate[language]}:
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded-md border border-[var(--border-strong)] bg-white px-2 py-1"
                />
              </label>
              <label className="flex items-center gap-1.5">
                {STRINGS.cashbook.toDate[language]}:
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="rounded-md border border-[var(--border-strong)] bg-white px-2 py-1"
                />
              </label>
            </>
          )}
          {reportId === 'party_statement' && (
            <label className="flex items-center gap-1.5">
              {STRINGS.bills.selectParty[language]}:
              <select
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
                className="rounded-md border border-[var(--border-strong)] bg-white px-2.5 py-1 text-sm"
              >
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {partyLabel(p, language)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </Card>
      )}

      {/* Printable Report Surface */}
      <Card className="print-surface thermal-receipt overflow-hidden">
        <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-5 py-3">
          <div className="text-base font-bold text-[var(--ink-primary)]">
            {STRINGS.reports[reportId][language]}
          </div>
          <div className="text-xs text-[var(--ink-secondary)]">
            {pickText(language, db.settings.agencyNameTa, db.settings.agencyNameEn)} •{' '}
            {usesRange ? `${formatDateIN(fromDate)} – ${formatDateIN(toDate)}` : formatDateIN(selectedDate)}
          </div>
        </div>

        <div className="overflow-x-auto">
          {reportId === 'daily_supply' && (
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-[var(--bg-paper)] font-bold">
                <tr>
                  <th className="px-3 py-2.5 text-left">{STRINGS.supply.partyCol[language]}</th>
                  {pubs.map((p) => (
                    <th key={p.id} className="px-2 py-2.5 text-right">{pubLabel(p, language)}</th>
                  ))}
                  <th className="px-3 py-2.5 text-right">{STRINGS.total[language]}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {parties.map((party) => {
                  const vals = pubs.map(
                    (pub) =>
                      db.supplies.find(
                        (s) => s.date === selectedDate && s.partyId === party.id && s.publicationId === pub.id
                      )?.quantity ?? 0
                  );
                  return (
                    <tr key={party.id}>
                      <td className="px-3 py-2 font-semibold">{partyLabel(party, language)}</td>
                      {vals.map((v, i) => (
                        <td key={pubs[i].id} className="tabular-nums px-2 py-2 text-right">
                          {v > 0 ? formatQty(v) : '·'}
                        </td>
                      ))}
                      <td className="tabular-nums px-3 py-2 text-right font-bold">
                        {formatQty(vals.reduce((a, b) => a + b, 0))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                <tr>
                  <td className="px-3 py-2.5">{STRINGS.total[language]}</td>
                  {pubs.map((pub) => (
                    <td key={pub.id} className="tabular-nums px-2 py-2.5 text-right">
                      {formatQty(stock.rows.find((r) => r.publication.id === pub.id)?.suppliedQty ?? 0)}
                    </td>
                  ))}
                  <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-primary)]">
                    {formatQty(stock.totalSuppliedQty)}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}

          {reportId === 'purchase_vs_supply' && (
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-paper)] text-xs font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">{pickText(language, 'நாளிதழ்', 'Publication')}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.rate[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.stock.received[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.stock.supplied[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.stock.returns[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.stock.balance[language]}</th>
                  <th className="px-4 py-2.5 text-right">{STRINGS.value[language]}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {stock.rows.map((r) => (
                  <tr key={r.publication.id}>
                    <td className="px-4 py-2 font-semibold">{pubLabel(r.publication, language)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{r.isRateConfirmed ? formatINR(r.ratePaise) : '—'}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.receivedQty)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.suppliedQty)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.returnsQty)}</td>
                    <td className="tabular-nums px-3 py-2 text-right font-bold">{formatQty(r.balanceQty)}</td>
                    <td className="tabular-nums px-4 py-2 text-right font-bold text-[var(--accent-primary)]">{formatINR(r.balanceValuePaise)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                <tr>
                  <td className="px-4 py-2.5" colSpan={2}>{STRINGS.total[language]}</td>
                  <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(stock.totalReceivedQty)}</td>
                  <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(stock.totalSuppliedQty)}</td>
                  <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(stock.totalReturnsQty)}</td>
                  <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(stock.totalBalanceQty)}</td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-[var(--accent-primary)]">{formatINR(stock.totalBalanceValuePaise)}</td>
                </tr>
              </tfoot>
            </table>
          )}

          {reportId === 'party_statement' && statement && activeParty && (
            <div className="p-4">
              <div className="mb-3 flex flex-wrap justify-between gap-2 text-sm">
                <div>
                  <strong>{partyLabel(activeParty, language)}</strong> •{' '}
                  {pickText(language, 'ஆரம்ப பாக்கி', 'Opening Balance')}:{' '}
                  <strong className="tabular-nums">{formatINR(statement.openingBalancePaise)}</strong>
                </div>
                <div>
                  {pickText(language, 'இறுதி பாக்கி', 'Closing Balance')}:{' '}
                  <strong className="tabular-nums text-[var(--accent-danger)]">
                    {formatINR(statement.closingBalancePaise)}
                  </strong>
                </div>
              </div>
              <table className="w-full text-sm">
                <thead className="bg-[var(--bg-paper)] text-xs font-bold">
                  <tr>
                    <th className="px-3 py-2 text-left">{STRINGS.date[language]}</th>
                    <th className="px-3 py-2 text-right">{STRINGS.copies[language]}</th>
                    <th className="px-3 py-2 text-right">{pickText(language, 'மொத்தம்', 'Gross')}</th>
                    <th className="px-3 py-2 text-right">{pickText(language, 'கழிவு', 'Comm')}</th>
                    <th className="px-3 py-2 text-right">{pickText(language, 'நிகரம்', 'Net')}</th>
                    <th className="px-3 py-2 text-right">{pickText(language, 'வசூல்', 'Paid')}</th>
                    <th className="px-3 py-2 text-right">{pickText(language, 'பாக்கி', 'Balance')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-ledger)]">
                  {statement.rows.map((r) => (
                    <tr key={r.date}>
                      <td className="tabular-nums px-3 py-2">{formatDateIN(r.date)}</td>
                      <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.suppliedQty)}</td>
                      <td className="tabular-nums px-3 py-2 text-right">{formatINR(r.grossPaise)}</td>
                      <td className="tabular-nums px-3 py-2 text-right">−{formatINR(r.commissionPaise)}</td>
                      <td className="tabular-nums px-3 py-2 text-right font-semibold">{formatINR(r.netPaise)}</td>
                      <td className="tabular-nums px-3 py-2 text-right text-[var(--accent-success)]">{formatINR(r.paidPaise)}</td>
                      <td className="tabular-nums px-3 py-2 text-right font-bold text-[var(--accent-danger)]">{formatINR(r.runningBalancePaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {reportId === 'monthly_bill' && (
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-paper)] text-xs font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">{STRINGS.supply.partyCol[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.copies[language]}</th>
                  <th className="px-3 py-2.5 text-right">{pickText(language, 'நிகர பில்', 'Total Net')}</th>
                  <th className="px-3 py-2.5 text-right">{pickText(language, 'வசூல்', 'Total Paid')}</th>
                  <th className="px-4 py-2.5 text-right">{pickText(language, 'இறுதி பாக்கி', 'Closing Due')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {parties
                  .filter((p) => !p.isHome || db.settings.billIndividualHouseCustomers)
                  .map((party) => {
                    const st = computePartyStatement(party, fromDate, toDate, db);
                    return (
                      <tr key={party.id}>
                        <td className="px-4 py-2 font-semibold">{partyLabel(party, language)}</td>
                        <td className="tabular-nums px-3 py-2 text-right">{formatQty(st.totalSuppliedQty)}</td>
                        <td className="tabular-nums px-3 py-2 text-right">{formatINR(st.totalNetPaise)}</td>
                        <td className="tabular-nums px-3 py-2 text-right text-[var(--accent-success)]">{formatINR(st.totalPaidPaise)}</td>
                        <td className="tabular-nums px-4 py-2 text-right font-bold text-[var(--accent-danger)]">{formatINR(st.closingBalancePaise)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          )}

          {reportId === 'outstanding_list' && (
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-paper)] text-xs font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">{STRINGS.supply.partyCol[language]}</th>
                  <th className="px-3 py-2.5 text-left">{pickText(language, 'பகுதி', 'Area')}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.bills.oldBalance[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.bills.netBill[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.bills.paidToday[language]}</th>
                  <th className="px-4 py-2.5 text-right">{STRINGS.bills.newBalance[language]}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {allBillsToday
                  .slice()
                  .sort((a, b) => b.newBalancePaise - a.newBalancePaise)
                  .map((b) => (
                    <tr key={b.party.id}>
                      <td className="px-4 py-2 font-semibold">{partyLabel(b.party, language)}</td>
                      <td className="px-3 py-2 text-[var(--ink-muted)]">{b.party.area || '—'}</td>
                      <td className="tabular-nums px-3 py-2 text-right">{formatINR(b.previousBalancePaise)}</td>
                      <td className="tabular-nums px-3 py-2 text-right">{formatINR(b.netPaise)}</td>
                      <td className="tabular-nums px-3 py-2 text-right text-[var(--accent-success)]">{formatINR(b.paidPaise)}</td>
                      <td className="tabular-nums px-4 py-2 text-right font-bold text-[var(--accent-danger)]">{formatINR(b.newBalancePaise)}</td>
                    </tr>
                  ))}
              </tbody>
              <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                <tr>
                  <td className="px-4 py-2.5" colSpan={5}>{STRINGS.total[language]}</td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-[var(--accent-danger)]">
                    {formatINR(allBillsToday.reduce((s, b) => s + Math.max(0, b.newBalancePaise), 0))}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}

          {reportId === 'publication_sales' && (
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-paper)] text-xs font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">{pickText(language, 'நாளிதழ்', 'Publication')}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.stock.received[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.stock.supplied[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.stock.returns[language]}</th>
                  <th className="px-3 py-2.5 text-right">{pickText(language, 'நிகர விற்பனை', 'Net Sold')}</th>
                  <th className="px-4 py-2.5 text-right">{pickText(language, 'மொத்த விற்பனை ₹', 'Gross Sales')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {pubSalesRange.map((r) => (
                  <tr key={r.publication.id}>
                    <td className="px-4 py-2 font-semibold">{pubLabel(r.publication, language)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.receivedQty)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.suppliedQty)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.returnedQty)}</td>
                    <td className="tabular-nums px-3 py-2 text-right font-semibold">{formatQty(r.netSoldQty)}</td>
                    <td className="tabular-nums px-4 py-2 text-right font-bold text-[var(--accent-primary)]">{formatINR(r.grossSalesPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportId === 'cash_book' && (
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-paper)] text-xs font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">{STRINGS.date[language]}</th>
                  <th className="px-3 py-2.5 text-left">{STRINGS.cashbook.head[language]}</th>
                  <th className="px-3 py-2.5 text-left">{STRINGS.cashbook.description[language]}</th>
                  <th className="px-3 py-2.5 text-right">{STRINGS.cashbook.income[language]}</th>
                  <th className="px-4 py-2.5 text-right">{STRINGS.cashbook.expense[language]}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {cashFiltered.map((c) => {
                  const head = db.cashHeads.find((h) => h.id === c.headId);
                  return (
                    <tr key={c.id}>
                      <td className="tabular-nums px-4 py-2">{formatDateIN(c.date)}</td>
                      <td className="px-3 py-2">{head ? (language === 'ta' ? head.nameTa : head.nameEn) : c.headId}</td>
                      <td className="px-3 py-2">{c.description}</td>
                      <td className="tabular-nums px-3 py-2 text-right text-[var(--accent-success)]">
                        {c.type === 'income' ? formatINR(c.amountPaise) : '—'}
                      </td>
                      <td className="tabular-nums px-4 py-2 text-right text-[var(--accent-danger)]">
                        {c.type === 'expense' ? formatINR(c.amountPaise) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                <tr>
                  <td className="px-4 py-2.5" colSpan={3}>{STRINGS.total[language]}</td>
                  <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-success)]">{formatINR(cashSummary.totalIncomePaise)}</td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-[var(--accent-danger)]">{formatINR(cashSummary.totalExpensePaise)}</td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5" colSpan={4}>{STRINGS.cashbook.closingCash[language]}</td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-[var(--accent-primary)]">{formatINR(cashSummary.closingBalancePaise)}</td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
};
