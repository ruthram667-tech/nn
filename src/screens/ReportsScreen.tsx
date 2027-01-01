import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import {
  computeCashBookOpeningForDate,
  computeCashBookSummary,
  computeDailySummaryReport,
  computeEmployeeCollections,
  computeEmployeeDailySupplyReport,
  computeExtrasSummary,
  computeMonthlyCustomerBill,
  computePartyStatement,
  computeProfitSummary,
  computePublicationSalesRange,
  computePurchaseBillReport,
  computeSalarySheet,
  computeStockSummary,
  formatDateIN,
  getMonthEndISO,
} from '../domain/calculations';
import { formatINR, formatQty } from '../domain/money';
import type { ReportId } from '../domain/types';
import { STRINGS, headLabel, partyLabel, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { exportToCsv, exportToExcel, printWithMode } from '../utils/export';
import { Badge, Button, Card, PageHeader } from '../components/ui';

const REPORT_IDS: ReportId[] = [
  'daily_summary',
  'purchase_bill',
  'daily_supply',
  'purchase_vs_supply',
  'party_statement',
  'monthly_bill',
  'outstanding_list',
  'publication_sales',
  'cash_book',
  'employee_collection',
  'attendance_report',
  'salary_sheet',
  'extras_summary',
  'profit_report',
];

export const ReportsScreen: React.FC = () => {
  const { db, selectedDate } = useApp();
  const [reportId, setReportId] = useState<ReportId>('daily_summary');
  const [fromDate, setFromDate] = useState(selectedDate);
  const [toDate, setToDate] = useState(selectedDate);
  const [monthISO, setMonthISO] = useState(selectedDate.slice(0, 7));
  const [partyId, setPartyId] = useState(db.parties[0]?.id ?? '');

  // Selectable Xerox / Print sections inside Daily Summary (All-in-One)
  const [includeSections, setIncludeSections] = useState({
    purchase: true,
    supply: true,
    cashbook: true,
    returns: true,
    collections: true,
  });

  useEffect(() => {
    const nextMonth = selectedDate.slice(0, 7);
    if (monthISO !== nextMonth) {
      setMonthISO(nextMonth);
    }
    if (reportId === 'purchase_bill') {
      setFromDate(selectedDate);
      setToDate(selectedDate);
    } else if (fromDate.slice(0, 7) !== nextMonth) {
      setFromDate(`${nextMonth}-01`);
      setToDate(getMonthEndISO(selectedDate));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  const selectReport = (next: ReportId) => {
    setReportId(next);
    if (next === 'purchase_bill') {
      setFromDate(selectedDate);
      setToDate(selectedDate);
    } else if (fromDate === toDate && fromDate === selectedDate) {
      const m = selectedDate.slice(0, 7);
      setFromDate(`${m}-01`);
      setToDate(getMonthEndISO(selectedDate));
    }
  };

  const purchaseBillReport = useMemo(
    () => computePurchaseBillReport(fromDate, toDate, db),
    [db, fromDate, toDate]
  );
  const dailySummary = useMemo(
    () => computeDailySummaryReport(selectedDate, db),
    [db, selectedDate]
  );

  const parties = useMemo(
    () => [...db.parties].filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [db.parties]
  );
  const dailySupplyReport = useMemo(
    () => computeEmployeeDailySupplyReport(selectedDate, db),
    [selectedDate, db]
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
  const unifiedMonthlyBillRows = useMemo(() => {
    const activeMonth = fromDate.slice(0, 7);
    const persistedByCust = new Map(
      (db.monthlyBills ?? [])
        .filter((b) => !b.deletedAt && b.monthISO === activeMonth)
        .map((b) => [b.customerId, b])
    );
    return parties.map((party) => {
      const persisted = persistedByCust.get(party.id);
      if (persisted) {
        return {
          party,
          copies: persisted.items.reduce(
            (s, it) => s + it.dailyQty * (it.billedDays ?? it.daysInMonth),
            0
          ),
          prevBalancePaise: persisted.previousUnpaidCarryOverPaise,
          netBillPaise: persisted.currentMonthChargePaise,
          paidPaise: persisted.paidAmountPaise,
          closingDuePaise:
            persisted.status === 'ROLLED_OVER' ? 0 : Math.max(0, persisted.balanceDuePaise),
          status: persisted.status,
        };
      }
      const computed = computeMonthlyCustomerBill(party, activeMonth, db);
      return {
        party,
        copies: computed.totalBilledCopies,
        prevBalancePaise: computed.previousBalancePaise,
        netBillPaise: computed.netBillPaise,
        paidPaise: computed.paidPaise,
        closingDuePaise: Math.max(0, computed.closingBalancePaise),
        status: computed.closingBalancePaise <= 0 && computed.paidPaise > 0 ? 'PAID' : 'PENDING',
      };
    });
  }, [db, fromDate, parties]);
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
  const cashPeriodOpeningPaise = useMemo(
    () =>
      computeCashBookOpeningForDate(
        fromDate,
        db.settings.cashBookOpeningBalancePaise,
        db.cashEntries
      ),
    [fromDate, db.settings.cashBookOpeningBalancePaise, db.cashEntries]
  );
  const cashSummary = useMemo(
    () => computeCashBookSummary(cashFiltered, db.cashHeads, cashPeriodOpeningPaise),
    [cashFiltered, db.cashHeads, cashPeriodOpeningPaise]
  );
  const empCollections = useMemo(
    () => computeEmployeeCollections(fromDate, toDate, db),
    [fromDate, toDate, db]
  );
  const salarySheet = useMemo(() => computeSalarySheet(monthISO, db), [monthISO, db]);
  const extrasSummary = useMemo(
    () => computeExtrasSummary(fromDate, toDate, db),
    [fromDate, toDate, db]
  );
  const profitSummary = useMemo(
    () => computeProfitSummary(fromDate, toDate, db),
    [fromDate, toDate, db]
  );
  const attendanceRows = useMemo(() => {
    return db.employees
      .filter((e) => e.active)
      .map((emp) => {
        const logs = db.attendance.filter(
          (a) => a.employeeId === emp.id && a.date >= fromDate && a.date <= toDate
        );
        return {
          emp,
          present: logs.filter((a) => a.status === 'present').length,
          absent: logs.filter((a) => a.status === 'absent').length,
        };
      });
  }, [db.attendance, db.employees, fromDate, toDate]);

  const buildRowsForExport = (): Array<Array<string | number>> => {
    switch (reportId) {
      case 'daily_summary': {
        const rows: Array<Array<string | number>> = [
          [`Daily Summary (${formatDateIN(selectedDate)})`, db.settings.agencyNameEn || 'UnitaryX Invoice'],
          [],
        ];
        if (includeSections.purchase) {
          rows.push(['--- PURCHASE BILL (PAPER-WISE) ---']);
          rows.push(['Newspaper', 'Buy Rate', 'Received', 'Purchase Bill (Rs)', 'Supplied', 'Sales', 'Balance', 'Direct Sales (Rs)']);
          for (const r of dailySummary.purchaseBill.rows) {
            rows.push([
              pubLabel(r.publication),
              r.unitPurchaseRatePaise / 100,
              r.receivedQty,
              r.purchaseBillAmountPaise / 100,
              r.suppliedQty,
              r.directSalesQty,
              r.balanceQty,
              r.directSalesAmountPaise / 100,
            ]);
          }
          rows.push([
            'Purchase Total',
            '',
            dailySummary.purchaseBill.totalReceivedQty,
            dailySummary.purchaseBill.totalPurchaseBillAmountPaise / 100,
            dailySummary.purchaseBill.totalSuppliedQty,
            dailySummary.purchaseBill.totalDirectSalesQty,
            dailySummary.purchaseBill.totalBalanceQty,
            dailySummary.purchaseBill.totalDirectSalesAmountPaise / 100,
          ]);
          rows.push([]);
        }
        if (includeSections.supply) {
          rows.push(['--- SUPPLY SHEET (EMPLOYEES) ---']);
          rows.push(['Employee', 'Supplied', 'Sales', 'Return', 'Net', 'Sales Amt (Rs)', 'Pending Amt (Rs)']);
          for (const r of dailySummary.supplyRows) {
            rows.push([
              r.employee.name,
              r.suppliedQty,
              r.salesQty,
              r.returnQty,
              r.netQty,
              r.actualSalesPaise / 100,
              r.pendingAmountPaise / 100,
            ]);
          }
          rows.push([
            'Supply Total',
            dailySummary.totalSuppliedQty,
            dailySummary.totalSupplySalesQty,
            dailySummary.totalSupplyReturnQty,
            dailySummary.totalSupplyNetQty,
            dailySummary.totalActualSalesPaise / 100,
            dailySummary.totalPendingAmountPaise / 100,
          ]);
          rows.push([]);
        }
        if (includeSections.cashbook) {
          rows.push(['--- INCOME & EXPENSE (CASH BOOK) ---']);
          rows.push(['Opening Cash (Rs)', dailySummary.cashBook.openingBalancePaise / 100]);
          rows.push(['Type', 'Head', 'Description', 'Amount (Rs)']);
          for (const c of [...dailySummary.cashBook.incomeEntries, ...dailySummary.cashBook.expenseEntries]) {
            const h = db.cashHeads.find((ch) => ch.id === c.headId);
            rows.push([
              c.type,
              c.headName || (h ? headLabel(h) : c.headId || 'General'),
              c.description,
              c.amountPaise / 100,
            ]);
          }
          rows.push(['Total Income (Rs)', dailySummary.cashBook.totalIncomePaise / 100]);
          rows.push(['Total Expense (Rs)', dailySummary.cashBook.totalExpensePaise / 100]);
          rows.push(['Closing Cash (Rs)', dailySummary.cashBook.closingBalancePaise / 100]);
          rows.push([]);
        }
        if (includeSections.returns) {
          rows.push(['--- RETURNS ---']);
          rows.push(['Source', 'Name', 'Newspaper', 'Returned Qty', 'Notes']);
          for (const r of dailySummary.returns) {
            rows.push([r.entry.sourceType, r.sourceName, r.publicationName, r.entry.quantity, r.entry.notes ?? '']);
          }
        }
        return rows;
      }
      case 'purchase_bill': {
        return [
          ['Newspaper', 'Buy Rate (Rs)', 'Received Qty', 'Purchase Bill Amount (Rs)', 'Supplied Qty', 'Direct Sales Qty', 'Balance Qty', 'Direct Sales Value (Rs)'],
          ...purchaseBillReport.rows.map((r) => [
            pubLabel(r.publication),
            r.unitPurchaseRatePaise / 100,
            r.receivedQty,
            r.purchaseBillAmountPaise / 100,
            r.suppliedQty,
            r.directSalesQty,
            r.balanceQty,
            r.directSalesAmountPaise / 100,
          ]),
          [
            'Total',
            '',
            purchaseBillReport.totalReceivedQty,
            purchaseBillReport.totalPurchaseBillAmountPaise / 100,
            purchaseBillReport.totalSuppliedQty,
            purchaseBillReport.totalDirectSalesQty,
            purchaseBillReport.totalBalanceQty,
            purchaseBillReport.totalDirectSalesAmountPaise / 100,
          ],
        ];
      }
      case 'daily_supply': {
        const header = ['Employee', 'Supplied', 'Sales', 'Return', 'Net'];
        const body: Array<Array<string | number>> = dailySupplyReport.rows.map((r) => [
          r.employee.name,
          r.suppliedQty,
          r.salesQty,
          r.returnQty,
          r.netQty,
        ]);
        body.push([
          'Total',
          dailySupplyReport.totalSuppliedQty,
          dailySupplyReport.totalSalesQty,
          dailySupplyReport.totalReturnQty,
          dailySupplyReport.totalNetQty,
        ]);
        return [header, ...body];
      }
      case 'purchase_vs_supply':
        return [
          ['Newspaper', 'Buy Rate', 'Sell Rate', 'Received', 'Supplied', 'Returns', 'Balance', 'Value'],
          ...stock.rows.map((r) => [
            pubLabel(r.publication),
            r.purchaseRatePaise / 100,
            r.ratePaise / 100,
            r.receivedQty,
            r.suppliedQty,
            r.returnsQty,
            r.balanceQty,
            r.balanceValuePaise / 100,
          ]),
        ];
      case 'party_statement':
        return [
          ['Date', 'Copies', 'Returns', 'Gross', 'Comm', 'Extras', 'Net', 'Paid', 'Balance'],
          ...(statement?.rows ?? []).map((r) => [
            formatDateIN(r.date),
            r.suppliedQty,
            r.returnedQty,
            r.grossPaise / 100,
            r.commissionPaise / 100,
            r.extrasTotalPaise / 100,
            r.netPaise / 100,
            r.paidPaise / 100,
            r.runningBalancePaise / 100,
          ]),
        ];
      case 'monthly_bill':
        return [
          ['Customer', 'Copies', 'Current Charge (Rs)', 'Prev Unpaid (Rs)', 'Paid (Rs)', 'Closing Due (Rs)'],
          ...unifiedMonthlyBillRows.map((r) => [
            partyLabel(r.party),
            r.copies,
            r.netBillPaise / 100,
            r.prevBalancePaise / 100,
            r.paidPaise / 100,
            r.closingDuePaise / 100,
          ]),
        ];
      case 'outstanding_list':
        return [
          ['Customer', 'Area', 'Opening Balance', 'Current Charge', 'Paid', 'Closing Due'],
          ...unifiedMonthlyBillRows.map((r) => [
            partyLabel(r.party),
            r.party.area,
            r.prevBalancePaise / 100,
            r.netBillPaise / 100,
            r.paidPaise / 100,
            r.closingDuePaise / 100,
          ]),
        ];
      case 'publication_sales':
        return [
          [
            'Newspaper',
            'Received',
            'Purchase Direct Sales',
            'Purchase Direct (Rs)',
            'Employee Supply Sheet Sales',
            'Total Sold',
          ],
          ...pubSalesRange.map((r) => [
            pubLabel(r.publication),
            r.receivedQty,
            r.purchaseDirectSalesQty,
            r.purchaseDirectSalesPaise / 100,
            r.employeeSupplySalesQty,
            r.totalSoldQty,
          ]),
        ];
      case 'cash_book': {
        const headMap = new Map(db.cashHeads.map((h) => [h.id, headLabel(h)]));
        return [
          ['Date', 'Type', 'Head', 'Description', 'Amount'],
          ...cashFiltered.map((c) => [
            formatDateIN(c.date),
            c.type,
            c.headName || headMap.get(c.headId) || c.headId || 'General',
            c.description,
            c.amountPaise / 100,
          ]),
        ];
      }
      case 'employee_collection':
        return [
          ['Employee', 'Role', 'Payments', 'Total Collected (Rs)'],
          ...empCollections.map((r) => [r.employeeName, r.role, r.count, r.totalPaise / 100]),
        ];
      case 'attendance_report':
        return [
          ['Employee', 'Role', 'Present Days', 'Absent Days'],
          ...attendanceRows.map((r) => [r.emp.name, r.emp.role, r.present, r.absent]),
        ];
      case 'salary_sheet':
        return [
          ['Employee', 'Present', 'Absent', 'Base Salary', 'Absence Ded.', 'Advances', 'Net Payable'],
          ...salarySheet.map((r) => [
            r.employee.name,
            r.presentDays,
            r.absentDays,
            r.baseSalaryPaise / 100,
            r.absenceDeductionPaise / 100,
            r.advancesPaise / 100,
            r.netPayablePaise / 100,
          ]),
        ];
      case 'extras_summary':
        return [
          ['Name', 'Type', 'Target', 'Frequency', 'Occurrences', 'Total (Rs)'],
          ...extrasSummary.items.map((i) => [
            i.extra.name,
            i.extra.type,
            i.extra.target,
            i.extra.frequency,
            i.occurrences,
            i.totalPaise / 100,
          ]),
        ];
      case 'profit_report':
        return [
          ['Metric', 'Amount (Rs)'],
          ['Purchase Direct Sales', profitSummary.purchaseDirectSalesPaise / 100],
          ['Customer Monthly Billed', profitSummary.customerMonthlyBilledPaise / 100],
          ['Sales Revenue (excl. Employee Supply Sheet)', profitSummary.salesPaise / 100],
          ['Purchases (at buy rate)', -profitSummary.purchasesPaise / 100],
          ['Salaries', -profitSummary.salariesPaise / 100],
          ['Expenses (Cash Book + Cash Book Extras)', -profitSummary.expensesPaise / 100],
          ['Extra Income (Cash Book)', profitSummary.extraIncomePaise / 100],
          ['Net Profit', profitSummary.profitPaise / 100],
        ];
    }
  };

  const usesRange = [
    'purchase_bill',
    'party_statement',
    'monthly_bill',
    'publication_sales',
    'cash_book',
    'employee_collection',
    'attendance_report',
    'extras_summary',
    'profit_report',
  ].includes(reportId);

  return (
    <div>
      <PageHeader
        title={STRINGS.reports.title}
        subtitle="A4, PDF, and 80mm thermal print layouts with offline Excel and CSV exports."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                exportToExcel(`report-${reportId}-${selectedDate}.xlsx`, [
                  { name: STRINGS.reports[reportId], rows: buildRowsForExport() },
                ])
              }
            >
              <FileSpreadsheet className="h-4 w-4" />
              {STRINGS.exportExcel}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportToCsv(`report-${reportId}-${selectedDate}.csv`, buildRowsForExport())}
            >
              <Download className="h-4 w-4" />
              {STRINGS.exportCsv}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => printWithMode('a4', reportId === 'daily_supply')}
            >
              <Printer className="h-4 w-4" />
              {STRINGS.printA4}
            </Button>
            <Button variant="primary" size="sm" onClick={() => printWithMode('thermal80')}>
              <Printer className="h-4 w-4" />
              {STRINGS.printThermal}
            </Button>
          </>
        }
      />

      <div className="no-print mb-4 flex flex-wrap gap-1.5">
        {REPORT_IDS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => selectReport(id)}
            className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm font-semibold transition ${
              reportId === id
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--ink-on-accent)]'
                : 'border-[var(--border-ledger)] bg-[var(--bg-elevated)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            {STRINGS.reports[id]}
          </button>
        ))}
      </div>

      {/* Section Checkboxes inside Daily Summary so user can Xerox ALL together OR pick sections */}
      {reportId === 'daily_summary' && (
        <Card className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold text-[var(--ink-primary)]">Include in Xerox / Print:</span>
            {(
              [
                ['purchase', 'Purchase Bill'],
                ['supply', 'Supply Sheet'],
                ['cashbook', 'Income & Expense'],
                ['returns', 'Returns'],
                ['collections', 'Collections'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
                <input
                  type="checkbox"
                  checked={includeSections[key]}
                  onChange={(e) =>
                    setIncludeSections((prev) => ({ ...prev, [key]: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[var(--accent-primary)]"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setIncludeSections({
                purchase: true,
                supply: true,
                cashbook: true,
                returns: true,
                collections: true,
              })
            }
          >
            Select All
          </Button>
        </Card>
      )}

      {(usesRange || reportId === 'salary_sheet') && (
        <Card className="no-print mb-4 flex flex-wrap items-center gap-3 px-4 py-3 text-sm font-semibold">
          {reportId === 'salary_sheet' ? (
            <label className="flex items-center gap-2">
              Month:
              <input
                type="month"
                value={monthISO}
                onChange={(e) => e.target.value && setMonthISO(e.target.value)}
                className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1"
              />
            </label>
          ) : (
            <>
              {reportId === 'purchase_bill' && (
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant={fromDate === selectedDate && toDate === selectedDate ? 'primary' : 'secondary'}
                    onClick={() => {
                      setFromDate(selectedDate);
                      setToDate(selectedDate);
                    }}
                  >
                    Day ({formatDateIN(selectedDate)})
                  </Button>
                  <Button
                    size="sm"
                    variant={fromDate !== toDate ? 'primary' : 'secondary'}
                    onClick={() => {
                      const m = selectedDate.slice(0, 7);
                      setFromDate(`${m}-01`);
                      setToDate(getMonthEndISO(selectedDate));
                    }}
                  >
                    Full Month
                  </Button>
                </div>
              )}
              <label className="flex items-center gap-1.5">
                From:
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1"
                />
              </label>
              <label className="flex items-center gap-1.5">
                To:
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1"
                />
              </label>
            </>
          )}
          {reportId === 'party_statement' && (
            <label className="flex items-center gap-1.5">
              Customer:
              <select
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
                className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1"
              >
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {partyLabel(p)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </Card>
      )}

      <Card className="print-surface thermal-receipt overflow-hidden">
        <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-5 py-3">
          <div className="text-base font-bold text-[var(--ink-primary)]">
            {STRINGS.reports[reportId]}
          </div>
          <div className="text-xs text-[var(--ink-secondary)]">
            {db.settings.agencyNameEn || 'UnitaryX Invoice'} •{' '}
            {reportId === 'salary_sheet'
              ? monthISO
              : usesRange
              ? `${formatDateIN(fromDate)} – ${formatDateIN(toDate)}`
              : formatDateIN(selectedDate)}
          </div>
        </div>

        <div className="overflow-x-auto">
          {reportId === 'daily_summary' && (
            <div className="space-y-5 p-4">
              {/* Top Quick Summary Bar */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-app)] p-3">
                  <div className="text-xs font-semibold text-[var(--ink-muted)]">Day Purchase Bill</div>
                  <div className="tabular-nums mt-1 text-lg font-bold text-[var(--accent-due)]">
                    {formatINR(dailySummary.purchaseBill.totalPurchaseBillAmountPaise)}
                  </div>
                  <div className="text-[11px] text-[var(--ink-secondary)]">
                    {formatQty(dailySummary.purchaseBill.totalReceivedQty)} copies
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-app)] p-3">
                  <div className="text-xs font-semibold text-[var(--ink-muted)]">Supply Sheet Net</div>
                  <div className="tabular-nums mt-1 text-lg font-bold text-[var(--ink-primary)]">
                    {formatQty(dailySummary.totalSupplyNetQty)} copies
                  </div>
                  <div className="text-[11px] text-[var(--ink-secondary)]">
                    Actual: {formatINR(dailySummary.totalActualSalesPaise)} • Pending:{' '}
                    {formatINR(dailySummary.totalPendingAmountPaise)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-app)] p-3">
                  <div className="text-xs font-semibold text-[var(--ink-muted)]">Day Income / Expense</div>
                  <div className="tabular-nums mt-1 text-base font-bold text-[var(--accent-in)]">
                    +{formatINR(dailySummary.cashBook.totalIncomePaise)}
                  </div>
                  <div className="tabular-nums text-xs font-bold text-[var(--accent-due)]">
                    −{formatINR(dailySummary.cashBook.totalExpensePaise)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-app)] p-3">
                  <div className="text-xs font-semibold text-[var(--ink-muted)]">Closing Cash</div>
                  <div className="tabular-nums mt-1 text-lg font-bold text-[var(--accent-primary)]">
                    {formatINR(dailySummary.cashBook.closingBalancePaise)}
                  </div>
                  <div className="text-[11px] text-[var(--ink-secondary)]">
                    Opening: {formatINR(dailySummary.cashBook.openingBalancePaise)}
                  </div>
                </div>
              </div>

              {includeSections.purchase && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-sm font-bold text-[var(--ink-primary)]">
                    <span>1. Purchase Bill (Paper-Wise) — {formatDateIN(selectedDate)}</span>
                    <span className="tabular-nums text-[var(--accent-due)]">
                      Total Purchase Bill: {formatINR(dailySummary.purchaseBill.totalPurchaseBillAmountPaise)}
                    </span>
                  </div>
                  <table className="w-full border border-[var(--border-ledger)] text-sm">
                    <thead className="bg-[var(--bg-app)] font-bold">
                      <tr>
                        <th className="px-3 py-2 text-left">Newspaper</th>
                        <th className="px-2 py-2 text-right">Buy Rate</th>
                        <th className="px-2 py-2 text-right">Received</th>
                        <th className="px-2 py-2 text-right">Purchase Bill Amt</th>
                        <th className="px-2 py-2 text-right">Supplied</th>
                        <th className="px-2 py-2 text-right">Direct Sales</th>
                        <th className="px-3 py-2 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-ledger)]">
                      {dailySummary.purchaseBill.rows.map((r) => (
                        <tr key={r.publication.id}>
                          <td className="px-3 py-1.5 font-semibold">{pubLabel(r.publication)}</td>
                          <td className="tabular-nums px-2 py-1.5 text-right">{formatINR(r.unitPurchaseRatePaise)}</td>
                          <td className="tabular-nums px-2 py-1.5 text-right">{formatQty(r.receivedQty)}</td>
                          <td className="tabular-nums px-2 py-1.5 text-right font-bold text-[var(--accent-due)]">
                            {formatINR(r.purchaseBillAmountPaise)}
                          </td>
                          <td className="tabular-nums px-2 py-1.5 text-right">{formatQty(r.suppliedQty)}</td>
                          <td className="tabular-nums px-2 py-1.5 text-right">{formatQty(r.directSalesQty)}</td>
                          <td className="tabular-nums px-3 py-1.5 text-right">{formatQty(r.balanceQty)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                      <tr>
                        <td className="px-3 py-2" colSpan={2}>Total</td>
                        <td className="tabular-nums px-2 py-2 text-right">{formatQty(dailySummary.purchaseBill.totalReceivedQty)}</td>
                        <td className="tabular-nums px-2 py-2 text-right text-[var(--accent-due)]">
                          {formatINR(dailySummary.purchaseBill.totalPurchaseBillAmountPaise)}
                        </td>
                        <td className="tabular-nums px-2 py-2 text-right">{formatQty(dailySummary.purchaseBill.totalSuppliedQty)}</td>
                        <td className="tabular-nums px-2 py-2 text-right">{formatQty(dailySummary.purchaseBill.totalDirectSalesQty)}</td>
                        <td className="tabular-nums px-3 py-2 text-right">{formatQty(dailySummary.purchaseBill.totalBalanceQty)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {includeSections.supply && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-sm font-bold text-[var(--ink-primary)]">
                    <span>2. Supply Sheet (Employees &amp; Sales / Pending) — {formatDateIN(selectedDate)}</span>
                    {dailySummary.partySupplyQty > 0 && (
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                        + Bulk Party Supplies: {formatQty(dailySummary.partySupplyQty)} copies
                      </span>
                    )}
                  </div>
                  <table className="w-full border border-[var(--border-ledger)] text-sm">
                    <thead className="bg-[var(--bg-app)] font-bold">
                      <tr>
                        <th className="px-3 py-2 text-left">Employee</th>
                        <th className="px-2 py-2 text-right">Supplied</th>
                        <th className="px-2 py-2 text-right">Return</th>
                        <th className="px-2 py-2 text-right">Net</th>
                        <th className="px-2 py-2 text-right">Sales Amt</th>
                        <th className="px-3 py-2 text-right">Pending Amt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-ledger)]">
                      {dailySummary.supplyRows.map((r) => (
                        <tr key={r.employee.id}>
                          <td className="px-3 py-1.5 font-semibold">{r.employee.name}</td>
                          <td className="tabular-nums px-2 py-1.5 text-right">{formatQty(r.suppliedQty)}</td>
                          <td className="tabular-nums px-2 py-1.5 text-right text-[var(--accent-due)]">{formatQty(r.returnQty)}</td>
                          <td className="tabular-nums px-2 py-1.5 text-right font-bold">{formatQty(r.netQty)}</td>
                          <td className="tabular-nums px-2 py-1.5 text-right text-[var(--accent-in)]">{formatINR(r.actualSalesPaise)}</td>
                          <td className="tabular-nums px-3 py-1.5 text-right font-bold text-[var(--accent-due)]">{formatINR(r.pendingAmountPaise)}</td>
                        </tr>
                      ))}
                      {dailySummary.supplyRows.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-3 py-4 text-center text-xs text-[var(--ink-muted)]">
                            No employee supply entries on {formatDateIN(selectedDate)}.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                      <tr>
                        <td className="px-3 py-2">Total</td>
                        <td className="tabular-nums px-2 py-2 text-right">{formatQty(dailySummary.totalSuppliedQty)}</td>
                        <td className="tabular-nums px-2 py-2 text-right text-[var(--accent-due)]">{formatQty(dailySummary.totalSupplyReturnQty)}</td>
                        <td className="tabular-nums px-2 py-2 text-right">{formatQty(dailySummary.totalSupplyNetQty)}</td>
                        <td className="tabular-nums px-2 py-2 text-right text-[var(--accent-in)]">{formatINR(dailySummary.totalActualSalesPaise)}</td>
                        <td className="tabular-nums px-3 py-2 text-right text-[var(--accent-due)]">{formatINR(dailySummary.totalPendingAmountPaise)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {includeSections.cashbook && (
                <div>
                  <div className="mb-1.5 text-sm font-bold text-[var(--ink-primary)]">
                    3. Income &amp; Expense (Cash Book) — {formatDateIN(selectedDate)}
                  </div>
                  <table className="w-full border border-[var(--border-ledger)] text-sm">
                    <thead className="bg-[var(--bg-app)] font-bold">
                      <tr>
                        <th className="px-3 py-2 text-left">Type / Head</th>
                        <th className="px-3 py-2 text-left">Description</th>
                        <th className="px-2 py-2 text-right">Income</th>
                        <th className="px-3 py-2 text-right">Expense</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-ledger)]">
                      <tr className="bg-[var(--bg-app)]/60 font-semibold">
                        <td className="px-3 py-1.5" colSpan={2}>Opening Cash</td>
                        <td className="tabular-nums px-3 py-1.5 text-right" colSpan={2}>
                          {formatINR(dailySummary.cashBook.openingBalancePaise)}
                        </td>
                      </tr>
                      {[...dailySummary.cashBook.incomeEntries, ...dailySummary.cashBook.expenseEntries].map((c) => {
                        const h = db.cashHeads.find((ch) => ch.id === c.headId);
                        const label = c.headName || (h ? headLabel(h) : c.headId || 'General');
                        return (
                          <tr key={c.id}>
                            <td className="px-3 py-1.5 font-semibold">{label}</td>
                            <td className="px-3 py-1.5">{c.description}</td>
                            <td className="tabular-nums px-2 py-1.5 text-right text-[var(--accent-in)]">
                              {c.type === 'income' ? formatINR(c.amountPaise) : '—'}
                            </td>
                            <td className="tabular-nums px-3 py-1.5 text-right text-[var(--accent-due)]">
                              {c.type === 'expense' ? formatINR(c.amountPaise) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                      <tr>
                        <td className="px-3 py-2" colSpan={2}>Day Total</td>
                        <td className="tabular-nums px-2 py-2 text-right text-[var(--accent-in)]">
                          {formatINR(dailySummary.cashBook.totalIncomePaise)}
                        </td>
                        <td className="tabular-nums px-3 py-2 text-right text-[var(--accent-due)]">
                          {formatINR(dailySummary.cashBook.totalExpensePaise)}
                        </td>
                      </tr>
                      <tr className="border-t border-[var(--border-ledger)]">
                        <td className="px-3 py-2" colSpan={2}>Closing Cash</td>
                        <td className="tabular-nums px-3 py-2 text-right text-[var(--accent-primary)]" colSpan={2}>
                          {formatINR(dailySummary.cashBook.closingBalancePaise)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {includeSections.returns && dailySummary.returns.length > 0 && (
                <div>
                  <div className="mb-1.5 text-sm font-bold text-[var(--ink-primary)]">
                    4. Returns ({formatQty(dailySummary.totalReturnedQty)} copies)
                  </div>
                  <table className="w-full border border-[var(--border-ledger)] text-sm">
                    <thead className="bg-[var(--bg-app)] font-bold">
                      <tr>
                        <th className="px-3 py-1.5 text-left">Source</th>
                        <th className="px-3 py-1.5 text-left">Name</th>
                        <th className="px-3 py-1.5 text-left">Newspaper</th>
                        <th className="px-3 py-1.5 text-right">Qty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-ledger)]">
                      {dailySummary.returns.map((r) => (
                        <tr key={`${r.entry.sourceType}-${r.entry.id}`}>
                          <td className="px-3 py-1.5 capitalize">{r.entry.sourceType}</td>
                          <td className="px-3 py-1.5 font-semibold">{r.sourceName}</td>
                          <td className="px-3 py-1.5">{r.publicationName}</td>
                          <td className="tabular-nums px-3 py-1.5 text-right font-bold text-[var(--accent-due)]">
                            {formatQty(r.entry.quantity)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {includeSections.collections && dailySummary.payments.length > 0 && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-sm font-bold text-[var(--ink-primary)]">
                    <span>5. Customer Collections</span>
                    <span className="tabular-nums text-[var(--accent-in)]">
                      Total Collected: {formatINR(dailySummary.totalPaymentsPaise)}
                    </span>
                  </div>
                  <table className="w-full border border-[var(--border-ledger)] text-sm">
                    <thead className="bg-[var(--bg-app)] font-bold">
                      <tr>
                        <th className="px-3 py-1.5 text-left">Customer</th>
                        <th className="px-3 py-1.5 text-left">Mode</th>
                        <th className="px-3 py-1.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-ledger)]">
                      {dailySummary.payments.map((p) => {
                        const cust = db.parties.find((pt) => pt.id === p.partyId);
                        return (
                          <tr key={p.id}>
                            <td className="px-3 py-1.5 font-semibold">{cust ? partyLabel(cust) : p.partyId}</td>
                            <td className="px-3 py-1.5 uppercase">{p.mode}</td>
                            <td className="tabular-nums px-3 py-1.5 text-right font-bold text-[var(--accent-in)]">
                              {formatINR(p.amountPaise)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {reportId === 'purchase_bill' && (
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-app)] text-sm font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">Newspaper</th>
                  <th className="px-3 py-2.5 text-right">Buy Rate</th>
                  <th className="px-3 py-2.5 text-right">Received Qty</th>
                  <th className="px-3 py-2.5 text-right">Purchase Bill Amt</th>
                  <th className="px-3 py-2.5 text-right">Supplied</th>
                  <th className="px-3 py-2.5 text-right">Direct Sales</th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                  <th className="px-4 py-2.5 text-right">Direct Sales Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {purchaseBillReport.rows.map((r) => (
                  <tr key={r.publication.id}>
                    <td className="px-4 py-2.5 font-semibold">{pubLabel(r.publication)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{formatINR(r.unitPurchaseRatePaise)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-semibold">{formatQty(r.receivedQty)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--accent-due)]">
                      {formatINR(r.purchaseBillAmountPaise)}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(r.suppliedQty)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(r.directSalesQty)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(r.balanceQty)}</td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-bold text-[var(--accent-in)]">
                      {formatINR(r.directSalesAmountPaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                <tr>
                  <td className="px-4 py-3" colSpan={2}>Total Purchase Bill</td>
                  <td className="tabular-nums px-3 py-3 text-right">{formatQty(purchaseBillReport.totalReceivedQty)}</td>
                  <td className="tabular-nums px-3 py-3 text-right text-[var(--accent-due)]">
                    {formatINR(purchaseBillReport.totalPurchaseBillAmountPaise)}
                  </td>
                  <td className="tabular-nums px-3 py-3 text-right">{formatQty(purchaseBillReport.totalSuppliedQty)}</td>
                  <td className="tabular-nums px-3 py-3 text-right">{formatQty(purchaseBillReport.totalDirectSalesQty)}</td>
                  <td className="tabular-nums px-3 py-3 text-right">{formatQty(purchaseBillReport.totalBalanceQty)}</td>
                  <td className="tabular-nums px-4 py-3 text-right text-[var(--accent-in)]">
                    {formatINR(purchaseBillReport.totalDirectSalesAmountPaise)}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}

          {reportId === 'daily_supply' && (
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-app)] text-sm font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">Employee</th>
                  <th className="px-3 py-2.5 text-right">Supplied</th>
                  <th className="px-3 py-2.5 text-right">Sales</th>
                  <th className="px-3 py-2.5 text-right">Return</th>
                  <th className="px-4 py-2.5 text-right">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {dailySupplyReport.rows.map((r) => (
                  <tr key={r.employee.id}>
                    <td className="px-4 py-2.5 font-semibold">
                      {r.employee.name}
                      {!r.employee.active && (
                        <Badge tone="amber" className="ml-2">
                          Inactive
                        </Badge>
                      )}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(r.suppliedQty)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-semibold text-[var(--accent-primary)]">
                      {formatQty(r.salesQty)}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-due)]">
                      {formatQty(r.returnQty)}
                    </td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-bold">
                      {formatQty(r.netQty)}
                    </td>
                  </tr>
                ))}
                {dailySupplyReport.rows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-[var(--ink-muted)]">
                      No employee supply entries recorded on {formatDateIN(selectedDate)}.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                <tr>
                  <td className="px-4 py-2.5">Total</td>
                  <td className="tabular-nums px-3 py-2.5 text-right">{formatQty(dailySupplyReport.totalSuppliedQty)}</td>
                  <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-primary)]">{formatQty(dailySupplyReport.totalSalesQty)}</td>
                  <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-due)]">{formatQty(dailySupplyReport.totalReturnQty)}</td>
                  <td className="tabular-nums px-4 py-2.5 text-right">{formatQty(dailySupplyReport.totalNetQty)}</td>
                </tr>
              </tfoot>
            </table>
          )}

          {reportId === 'purchase_vs_supply' && (
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-app)] text-sm font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">Newspaper</th>
                  <th className="px-3 py-2.5 text-right">Buy</th>
                  <th className="px-3 py-2.5 text-right">Sell</th>
                  <th className="px-3 py-2.5 text-right">Received</th>
                  <th className="px-3 py-2.5 text-right">Supplied</th>
                  <th className="px-3 py-2.5 text-right">Returns</th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                  <th className="px-4 py-2.5 text-right">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {stock.rows.map((r) => (
                  <tr key={r.publication.id}>
                    <td className="px-4 py-2 font-semibold">{pubLabel(r.publication)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatINR(r.purchaseRatePaise)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatINR(r.ratePaise)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.receivedQty)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.suppliedQty)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.returnsQty)}</td>
                    <td className="tabular-nums px-3 py-2 text-right font-bold">{formatQty(r.balanceQty)}</td>
                    <td className="tabular-nums px-4 py-2 text-right font-bold text-[var(--accent-primary)]">
                      {formatINR(r.balanceValuePaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportId === 'party_statement' && statement && activeParty && (
            <div className="p-4">
              <div className="mb-3 flex flex-wrap justify-between gap-2 text-base">
                <div>
                  <strong>{partyLabel(activeParty)}</strong> • Opening:{' '}
                  <strong className="tabular-nums">{formatINR(statement.openingBalancePaise)}</strong>
                </div>
                <div>
                  Closing:{' '}
                  <strong className="tabular-nums text-[var(--accent-due)]">
                    {formatINR(statement.closingBalancePaise)}
                  </strong>
                </div>
              </div>
              <table className="w-full text-sm">
                <thead className="bg-[var(--bg-app)] font-bold">
                  <tr>
                    <th className="px-3 py-2 text-left">Date</th>
                    <th className="px-3 py-2 text-right">Copies</th>
                    <th className="px-3 py-2 text-right">Gross</th>
                    <th className="px-3 py-2 text-right">Comm</th>
                    <th className="px-3 py-2 text-right">Extras</th>
                    <th className="px-3 py-2 text-right">Net</th>
                    <th className="px-3 py-2 text-right">Paid</th>
                    <th className="px-3 py-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-ledger)]">
                  {statement.rows.map((r) => (
                    <tr key={r.date}>
                      <td className="tabular-nums px-3 py-2">{formatDateIN(r.date)}</td>
                      <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.suppliedQty)}</td>
                      <td className="tabular-nums px-3 py-2 text-right">{formatINR(r.grossPaise)}</td>
                      <td className="tabular-nums px-3 py-2 text-right">−{formatINR(r.commissionPaise)}</td>
                      <td className="tabular-nums px-3 py-2 text-right">
                        {r.extrasTotalPaise === 0
                          ? '—'
                          : r.extrasTotalPaise > 0
                          ? `+${formatINR(r.extrasTotalPaise)}`
                          : `−${formatINR(-r.extrasTotalPaise)}`}
                      </td>
                      <td className="tabular-nums px-3 py-2 text-right font-semibold">{formatINR(r.netPaise)}</td>
                      <td className="tabular-nums px-3 py-2 text-right text-[var(--accent-in)]">{formatINR(r.paidPaise)}</td>
                      <td className="tabular-nums px-3 py-2 text-right font-bold text-[var(--accent-due)]">{formatINR(r.runningBalancePaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {reportId === 'monthly_bill' && (
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-app)] text-sm font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">Customer</th>
                  <th className="px-3 py-2.5 text-right">Copies</th>
                  <th className="px-3 py-2.5 text-right">Current Charge</th>
                  <th className="px-3 py-2.5 text-right">Paid</th>
                  <th className="px-4 py-2.5 text-right">Closing Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {unifiedMonthlyBillRows.map((r) => (
                  <tr key={r.party.id}>
                    <td className="px-4 py-2 font-semibold">{partyLabel(r.party)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.copies)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatINR(r.netBillPaise)}</td>
                    <td className="tabular-nums px-3 py-2 text-right text-[var(--accent-in)]">{formatINR(r.paidPaise)}</td>
                    <td className="tabular-nums px-4 py-2 text-right font-bold text-[var(--accent-due)]">{formatINR(r.closingDuePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportId === 'outstanding_list' && (
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-app)] text-sm font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">Customer</th>
                  <th className="px-3 py-2.5 text-left">Area</th>
                  <th className="px-3 py-2.5 text-right">Opening</th>
                  <th className="px-3 py-2.5 text-right">Current Charge</th>
                  <th className="px-3 py-2.5 text-right">Paid</th>
                  <th className="px-4 py-2.5 text-right">Closing Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {unifiedMonthlyBillRows
                  .slice()
                  .sort((a, b) => b.closingDuePaise - a.closingDuePaise)
                  .map((r) => (
                    <tr key={r.party.id}>
                      <td className="px-4 py-2 font-semibold">{partyLabel(r.party)}</td>
                      <td className="px-3 py-2 text-[var(--ink-muted)]">{r.party.area || '—'}</td>
                      <td className="tabular-nums px-3 py-2 text-right">{formatINR(r.prevBalancePaise)}</td>
                      <td className="tabular-nums px-3 py-2 text-right">{formatINR(r.netBillPaise)}</td>
                      <td className="tabular-nums px-3 py-2 text-right text-[var(--accent-in)]">{formatINR(r.paidPaise)}</td>
                      <td className="tabular-nums px-4 py-2 text-right font-bold text-[var(--accent-due)]">{formatINR(r.closingDuePaise)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}

          {reportId === 'publication_sales' && (
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-app)] text-sm font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">Newspaper</th>
                  <th className="px-3 py-2.5 text-right">Received</th>
                  <th className="px-3 py-2.5 text-right">Purchase Direct Sales</th>
                  <th className="px-3 py-2.5 text-right">Direct Sales (₹)</th>
                  <th className="px-3 py-2.5 text-right">Employee Supply Sales</th>
                  <th className="px-4 py-2.5 text-right">Total Sold</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {pubSalesRange.map((r) => (
                  <tr key={r.publication.id}>
                    <td className="px-4 py-2 font-semibold">{pubLabel(r.publication)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.receivedQty)}</td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.purchaseDirectSalesQty)}</td>
                    <td className="tabular-nums px-3 py-2 text-right text-[var(--accent-in)]">
                      {formatINR(r.purchaseDirectSalesPaise)}
                    </td>
                    <td className="tabular-nums px-3 py-2 text-right">{formatQty(r.employeeSupplySalesQty)}</td>
                    <td className="tabular-nums px-4 py-2 text-right font-bold text-[var(--accent-primary)]">
                      {formatQty(r.totalSoldQty)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportId === 'cash_book' && (
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-app)] text-sm font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">Date</th>
                  <th className="px-3 py-2.5 text-left">Head</th>
                  <th className="px-3 py-2.5 text-left">Description</th>
                  <th className="px-3 py-2.5 text-right">Income</th>
                  <th className="px-4 py-2.5 text-right">Expense</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                <tr className="bg-[var(--bg-app)]/60 text-sm font-semibold">
                  <td className="px-4 py-2" colSpan={3}>
                    Opening Cash ({formatDateIN(fromDate)}, incl. earlier entries)
                  </td>
                  <td className="tabular-nums px-4 py-2 text-right" colSpan={2}>
                    {formatINR(cashSummary.openingBalancePaise)}
                  </td>
                </tr>
                {cashFiltered.map((c) => {
                  const head = db.cashHeads.find((h) => h.id === c.headId);
                  return (
                    <tr key={c.id}>
                      <td className="tabular-nums px-4 py-2">{formatDateIN(c.date)}</td>
                      <td className="px-3 py-2">{c.headName || (head ? headLabel(head) : c.headId || 'General')}</td>
                      <td className="px-3 py-2">{c.description}</td>
                      <td className="tabular-nums px-3 py-2 text-right text-[var(--accent-in)]">
                        {c.type === 'income' ? formatINR(c.amountPaise) : '—'}
                      </td>
                      <td className="tabular-nums px-4 py-2 text-right text-[var(--accent-due)]">
                        {c.type === 'expense' ? formatINR(c.amountPaise) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                <tr>
                  <td className="px-4 py-2.5" colSpan={3}>Total</td>
                  <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-in)]">{formatINR(cashSummary.totalIncomePaise)}</td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-[var(--accent-due)]">{formatINR(cashSummary.totalExpensePaise)}</td>
                </tr>
                <tr className="border-t border-[var(--border-ledger)]">
                  <td className="px-4 py-2.5" colSpan={3}>Closing Cash</td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-[var(--accent-primary)]" colSpan={2}>
                    {formatINR(cashSummary.closingBalancePaise)}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}

          {reportId === 'employee_collection' && (
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-app)] text-sm font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">Employee</th>
                  <th className="px-3 py-2.5 text-left">Role</th>
                  <th className="px-3 py-2.5 text-right">Payments</th>
                  <th className="px-4 py-2.5 text-right">Total Collected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {empCollections.map((r) => (
                  <tr key={r.employeeId}>
                    <td className="px-4 py-2.5 font-semibold">{r.employeeName}</td>
                    <td className="px-3 py-2.5"><Badge tone="neutral">{r.role}</Badge></td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{r.count}</td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-bold text-[var(--accent-in)]">
                      {formatINR(r.totalPaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportId === 'attendance_report' && (
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-app)] text-sm font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">Employee</th>
                  <th className="px-3 py-2.5 text-left">Role</th>
                  <th className="px-3 py-2.5 text-right">Present Days</th>
                  <th className="px-4 py-2.5 text-right">Absent Days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {attendanceRows.map((r) => (
                  <tr key={r.emp.id}>
                    <td className="px-4 py-2.5 font-semibold">{r.emp.name}</td>
                    <td className="px-3 py-2.5"><Badge tone="neutral">{r.emp.role}</Badge></td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--accent-in)]">{r.present}</td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-bold text-[var(--accent-due)]">{r.absent}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportId === 'salary_sheet' && (
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-app)] text-sm font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">Employee</th>
                  <th className="px-3 py-2.5 text-right">Present</th>
                  <th className="px-3 py-2.5 text-right">Absent</th>
                  <th className="px-3 py-2.5 text-right">Base Salary</th>
                  <th className="px-3 py-2.5 text-right">Absence Ded.</th>
                  <th className="px-3 py-2.5 text-right">Advances</th>
                  <th className="px-4 py-2.5 text-right">Net Payable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {salarySheet.map((r) => (
                  <tr key={r.employee.id}>
                    <td className="px-4 py-2.5 font-semibold">{r.employee.name}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{r.presentDays}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{r.absentDays}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{formatINR(r.baseSalaryPaise)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-due)]">
                      {r.absenceDeductionPaise > 0 ? `−${formatINR(r.absenceDeductionPaise)}` : '—'}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-due)]">
                      {r.advancesPaise > 0 ? `−${formatINR(r.advancesPaise)}` : '—'}
                    </td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-bold text-[var(--accent-primary)]">
                      {formatINR(r.netPayablePaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportId === 'extras_summary' && (
            <table className="w-full text-base">
              <thead className="bg-[var(--bg-app)] text-sm font-bold">
                <tr>
                  <th className="px-4 py-2.5 text-left">Name</th>
                  <th className="px-3 py-2.5 text-left">Type</th>
                  <th className="px-3 py-2.5 text-left">Target</th>
                  <th className="px-3 py-2.5 text-left">Frequency</th>
                  <th className="px-3 py-2.5 text-right">Count</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {extrasSummary.items.map(({ extra, occurrences, totalPaise }) => (
                  <tr key={extra.id}>
                    <td className="px-4 py-2.5 font-semibold">{extra.name}</td>
                    <td className="px-3 py-2.5">
                      <Badge tone={extra.type === 'income' ? 'in' : 'due'}>{extra.type}</Badge>
                    </td>
                    <td className="px-3 py-2.5 text-sm">{extra.target}</td>
                    <td className="px-3 py-2.5 text-sm">{extra.frequency}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{occurrences}</td>
                    <td
                      className={`tabular-nums px-4 py-2.5 text-right font-bold ${
                        extra.type === 'income' ? 'text-[var(--accent-in)]' : 'text-[var(--accent-due)]'
                      }`}
                    >
                      {formatINR(totalPaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportId === 'profit_report' && (
            <div className="p-5">
              <div className="mx-auto max-w-xl space-y-3 text-base">
                <div className="flex justify-between text-sm">
                  <span className="text-[var(--ink-secondary)]">Purchase Direct Sales</span>
                  <span className="tabular-nums font-semibold text-[var(--accent-in)]">
                    +{formatINR(profitSummary.purchaseDirectSalesPaise)}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-[var(--ink-secondary)]">Customer Monthly Billed</span>
                  <span className="tabular-nums font-semibold text-[var(--accent-in)]">
                    +{formatINR(profitSummary.customerMonthlyBilledPaise)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[var(--border-ledger)] pt-2">
                  <span className="font-semibold text-[var(--ink-primary)]">
                    Sales Revenue <span className="text-xs font-normal text-[var(--ink-muted)]">(excl. Employee Supply Sheet)</span>
                  </span>
                  <span className="tabular-nums font-bold text-[var(--accent-in)]">
                    +{formatINR(profitSummary.salesPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--ink-secondary)]">Purchases (at buy rate)</span>
                  <span className="tabular-nums font-bold text-[var(--accent-due)]">
                    −{formatINR(profitSummary.purchasesPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--ink-secondary)]">Salaries</span>
                  <span className="tabular-nums font-bold text-[var(--accent-due)]">
                    −{formatINR(profitSummary.salariesPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--ink-secondary)]">Expenses (Cash Book + Cash Book Extras)</span>
                  <span className="tabular-nums font-bold text-[var(--accent-due)]">
                    −{formatINR(profitSummary.expensesPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--ink-secondary)]">Extra Income (Cash Book)</span>
                  <span className="tabular-nums font-bold text-[var(--accent-in)]">
                    +{formatINR(profitSummary.extraIncomePaise)}
                  </span>
                </div>
                <div className="flex justify-between border-t-2 border-[var(--border-strong)] pt-3 text-xl font-bold">
                  <span>Net Profit</span>
                  <span
                    className={`tabular-nums ${
                      profitSummary.profitPaise >= 0
                        ? 'text-[var(--accent-in)]'
                        : 'text-[var(--accent-due)]'
                    }`}
                  >
                    {formatINR(profitSummary.profitPaise)}
                  </span>
                </div>
                <p className="pt-1 text-xs text-[var(--ink-muted)]">
                  Formula: (Purchase Direct Sales + Customer Monthly Billed) − Purchases − Salaries − Expenses + Cash Book Extra Income
                </p>
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
};
