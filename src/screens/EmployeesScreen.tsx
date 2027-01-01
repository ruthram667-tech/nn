import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  Clock,
  Eye,
  FileText,
  IndianRupee,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  computeEmployeeDirectoryStats,
  computeEmployeePendingLedger,
  computeSalarySheet,
  formatDateIN,
  matchCustomersForEmployee,
} from '../domain/calculations';
import { pubLabel } from '../i18n/strings';
import { formatINR, paiseToRupeesInput, rupeesToPaise } from '../domain/money';
import type { Employee, EmployeeRole, SalaryType } from '../domain/types';
import { getTodayISO } from '../db/storage';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';

type EmpTab = 'directory' | 'attendance' | 'advances' | 'pending' | 'salary';

export const EmployeesScreen: React.FC = () => {
  const {
    db,
    selectedDate,
    upsertEmployee,
    deleteEmployee,
    setAttendance,
    markAllPresent,
    addSalaryAdvance,
    deleteSalaryAdvance,
    updateSettings,
    setEmployeeActualSales,
    setEmployeePendingAmount,
    markEmployeePendingPaid,
    generateCustomerMonthlyBill,
    setActiveScreen,
    notify,
  } = useApp();

  const [tab, setTab] = useState<EmpTab>('directory');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<EmployeeRole>('delivery');
  const [area, setArea] = useState('');
  const [salaryType, setSalaryType] = useState<SalaryType>('monthly');
  const [salary, setSalary] = useState('');
  const [joiningDate, setJoiningDate] = useState(getTodayISO());

  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [viewingCustomersForEmpId, setViewingCustomersForEmpId] = useState<string | null>(null);

  const [selectedAdvEmp, setSelectedAdvEmp] = useState(db.employees[0]?.id ?? '');
  const [advAmount, setAdvAmount] = useState('');
  const [advNote, setAdvNote] = useState('');
  const [pendingStatusFilter, setPendingStatusFilter] = useState<'pending' | 'paid'>('pending');
  const [pendingEmpFilter, setPendingEmpFilter] = useState('');
  const [pendDate, setPendDate] = useState(selectedDate);
  const [pendEmpId, setPendEmpId] = useState(db.employees[0]?.id ?? '');
  const [pendPubId, setPendPubId] = useState(db.publications[0]?.id ?? '');
  const [pendAmount, setPendAmount] = useState('');
  const [monthISO, setMonthISO] = useState(selectedDate.slice(0, 7));

  const currentMonthISO = selectedDate.slice(0, 7);

  const activeEmployees = useMemo(
    () => (db.employees ?? []).filter((e) => e.active && !e.deletedAt),
    [db.employees]
  );

  const activePubs = useMemo(
    () =>
      [...(db.publications ?? [])]
        .filter((p) => p.active && !p.deletedAt)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [db.publications]
  );

  const pendingLedger = useMemo(() => computeEmployeePendingLedger(db), [db]);

  const visiblePendingRows = useMemo(() => {
    const source =
      pendingStatusFilter === 'pending' ? pendingLedger.pendingRows : pendingLedger.paidRows;
    return pendingEmpFilter
      ? source.filter((r) => r.employee.id === pendingEmpFilter)
      : source;
  }, [pendingEmpFilter, pendingLedger, pendingStatusFilter]);

  const directoryStats = useMemo(
    () => computeEmployeeDirectoryStats(selectedDate, db),
    [selectedDate, db]
  );

  const selectedDirStat = useMemo(
    () => directoryStats.find((d) => d.employee.id === selectedEmpId) ?? null,
    [directoryStats, selectedEmpId]
  );

  const viewingEmployee = useMemo(
    () => (db.employees ?? []).find((e) => e.id === viewingCustomersForEmpId) ?? null,
    [db.employees, viewingCustomersForEmpId]
  );

  const matchedCustomerView = useMemo(
    () =>
      viewingEmployee
        ? matchCustomersForEmployee(viewingEmployee, currentMonthISO, db)
        : null,
    [currentMonthISO, db, viewingEmployee]
  );

  const attendanceMap = useMemo(() => {
    const map = new Map<string, 'present' | 'absent'>();
    for (const a of db.attendance) {
      if (a.date === selectedDate) map.set(a.employeeId, a.status);
    }
    return map;
  }, [db.attendance, selectedDate]);

  const salarySheet = useMemo(
    () => computeSalarySheet(monthISO, db),
    [monthISO, db]
  );

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setPhone('');
    setRole('delivery');
    setArea('');
    setSalaryType('monthly');
    setSalary('');
    setJoiningDate(getTodayISO());
    setShowAddForm(false);
  };

  const handleSaveEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const existing = editingId ? db.employees.find((x) => x.id === editingId) : undefined;
    const emp: Employee = {
      id: editingId ?? `emp-${Date.now()}`,
      name: name.trim(),
      phone: phone.trim(),
      role,
      area: area.trim(),
      salaryType,
      salaryPaise: rupeesToPaise(salary),
      joiningDate,
      active: existing?.active ?? true,
    };
    upsertEmployee(emp);
    resetForm();
    notify(editingId ? 'Employee updated' : 'Employee added', 'success');
  };

  const handleAddAdvance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAdvEmp) return;
    const paise = rupeesToPaise(advAmount);
    if (paise <= 0) {
      notify('Enter a valid advance amount.', 'warning');
      return;
    }
    if (
      addSalaryAdvance({
        date: selectedDate,
        employeeId: selectedAdvEmp,
        amountPaise: paise,
        note: advNote.trim() || undefined,
      })
    ) {
      setAdvAmount('');
      setAdvNote('');
      notify('Advance recorded', 'success');
    }
  };

  // Dedicated "View Customers" page for a clicked Employee (Location-matched + Newspaper-segregated)
  if (tab === 'directory' && viewingEmployee && matchedCustomerView) {
    const viewingStat = directoryStats.find((d) => d.employee.id === viewingEmployee.id);
    return (
      <div>
        <PageHeader
          title={`${viewingEmployee.name} — Assigned Customers`}
          subtitle={`Location(s): ${viewingEmployee.area || 'Not assigned'} • ${matchedCustomerView.totalCustomers} matched customer(s) • Month: ${currentMonthISO}`}
          actions={
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setViewingCustomersForEmpId(null)}
              >
                <ArrowLeft className="h-4 w-4" />
                Back to Employees
              </Button>
              <Button size="sm" variant="primary" onClick={() => setActiveScreen('bills')}>
                <FileText className="h-4 w-4" />
                Open Supply Bill
              </Button>
            </>
          }
        />

        {/* Employee Summary Banner */}
        <Card className="mb-5 p-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <div className="text-xs font-semibold text-[var(--ink-muted)]">Employee</div>
              <div className="text-base font-bold text-[var(--ink-primary)]">
                {viewingEmployee.name}
              </div>
              <div className="text-xs text-[var(--ink-secondary)]">
                {viewingEmployee.area || 'No location set'}
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-[var(--ink-muted)]">Customers Supplied</div>
              <div className="tabular-nums text-xl font-bold text-[var(--ink-primary)]">
                {matchedCustomerView.totalCustomers}
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-[var(--ink-muted)]">
                Daily Sales ({formatDateIN(selectedDate)})
              </div>
              <div className="tabular-nums text-xl font-bold text-[var(--accent-primary)]">
                {formatINR(viewingStat?.dailyExpectedSalesPaise ?? 0)}
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-[var(--ink-muted)]">
                Collected ({currentMonthISO})
              </div>
              <div className="tabular-nums text-xl font-bold text-[var(--accent-in)]">
                {formatINR(viewingStat?.totalCollectedPaise ?? 0)}
              </div>
            </div>
          </div>
        </Card>

        {matchedCustomerView.groups.length === 0 ? (
          <Card className="p-8 text-center">
            <EmptyState
              title="No customers matched to this employee"
              description={`Assign location "${viewingEmployee.area || 'Area'}" to customers on the Customers screen or select this employee directly on a customer record.`}
            />
          </Card>
        ) : (
          <div className="space-y-5">
            {matchedCustomerView.groups.map((group) => (
              <Card
                key={group.publication?.id ?? '__other__'}
                className="overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold text-[var(--ink-primary)]">
                      {group.publicationName}
                    </span>
                    <Badge tone="primary">{group.customers.length} customer(s)</Badge>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b border-[var(--border-strong)] bg-[var(--bg-app)] font-bold text-[var(--ink-secondary)]">
                      <tr>
                        <th className="px-4 py-2.5 text-left">Customer Name</th>
                        <th className="px-3 py-2.5 text-left">Assigned Employee</th>
                        <th className="px-3 py-2.5 text-left">Location</th>
                        <th className="px-3 py-2.5 text-center">Billing Frequency</th>
                        <th className="px-3 py-2.5 text-right">Amount Payable</th>
                        <th className="px-3 py-2.5 text-center">Payment Status</th>
                        <th className="px-3 py-2.5 text-center">Pending Arrears</th>
                        <th className="px-4 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                      {group.customers.map((row) => {
                        const freqLabel =
                          row.billingFrequency === 'weekly'
                            ? 'Weekly'
                            : row.billingFrequency === 'daily'
                              ? 'Daily'
                              : 'Monthly';
                        return (
                          <tr key={`${group.publication?.id ?? 'none'}-${row.customer.id}`} className="hover:bg-[var(--bg-app)]">
                            <td className="px-4 py-2.5 font-semibold text-[var(--ink-primary)]">
                              <div>{row.customer.nameEn || row.customer.nameTa}</div>
                              {row.dailyQtyForPaper > 0 && (
                                <div className="text-xs font-normal text-[var(--ink-muted)]">
                                  {row.dailyQtyForPaper} copy/day
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-[var(--ink-secondary)]">
                              {row.assignedEmployee.name}
                              {row.matchedBy === 'location' && (
                                <Badge tone="neutral" className="ml-1.5">
                                  Location match
                                </Badge>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-[var(--ink-secondary)]">
                              {row.location}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <Badge tone="neutral">{freqLabel}</Badge>
                            </td>
                            <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--ink-primary)]">
                              {formatINR(row.amountPayablePaise)}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <Badge tone={row.currentPaymentStatus === 'Paid' ? 'in' : 'due'}>
                                {row.currentPaymentStatus}
                              </Badge>
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <div className="inline-flex flex-col items-center gap-0.5">
                                <Badge tone={row.pendingArrearsStatus === 'Paid' ? 'in' : 'due'}>
                                  {row.pendingArrearsStatus}
                                </Badge>
                                {row.pendingArrearsPaise > 0 && (
                                  <span className="tabular-nums text-[11px] font-semibold text-[var(--accent-due)]">
                                    {formatINR(row.pendingArrearsPaise)}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => {
                                  const created = generateCustomerMonthlyBill(
                                    currentMonthISO,
                                    row.customer.id
                                  );
                                  if (created) {
                                    notify(
                                      `Generated ${currentMonthISO} bill for ${created.customerName} (${formatINR(created.totalAmountDuePaise)})`,
                                      'success'
                                    );
                                  }
                                }}
                              >
                                <FileText className="h-3.5 w-3.5" />
                                Generate Bill
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Employees"
        subtitle="Manage employees, location-based customer assignments, daily sales, attendance & payroll."
        actions={
          <div className="flex flex-wrap gap-1.5">
            {tab === 'directory' && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  resetForm();
                  setShowAddForm(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Add Employee
              </Button>
            )}
            {(
              [
                ['directory', Users, 'Staff List'],
                ['attendance', CalendarCheck, 'Attendance'],
                ['advances', IndianRupee, 'Advances'],
                ['pending', Clock, 'Pending Amount'],
                ['salary', IndianRupee, 'Salary Sheet'],
              ] as Array<[EmpTab, typeof Users, string]>
            ).map(([id, Icon, label]) => (
              <Button
                key={id}
                size="sm"
                variant={tab === id ? 'primary' : 'secondary'}
                onClick={() => setTab(id)}
              >
                <Icon className="h-4 w-4" />
                {label}
                {id === 'pending' && pendingLedger.pendingRows.length > 0 && (
                  <span className="ml-1 inline-flex items-center rounded-full bg-[var(--status-due-bg)] px-1.5 py-0.2 text-[11px] font-bold text-[var(--status-due-ink)]">
                    {pendingLedger.pendingRows.length}
                  </span>
                )}
              </Button>
            ))}
          </div>
        }
      />

      {tab === 'directory' && (
        <div className="space-y-4">
          {(showAddForm || editingId) && (
            <Card className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm font-bold text-[var(--ink-primary)]">
                  {editingId ? 'Edit Employee' : 'Add Employee'}
                </span>
                <button
                  type="button"
                  onClick={resetForm}
                  className="cursor-pointer rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
                  aria-label="Close employee form"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form onSubmit={handleSaveEmployee} className="grid gap-3 sm:grid-cols-12">
                <input
                  type="text"
                  placeholder="Employee name *"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-3"
                />
                <input
                  type="text"
                  placeholder="Phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-2"
                />
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as EmployeeRole)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base sm:col-span-2"
                >
                  <option value="delivery">Delivery</option>
                  <option value="collection">Collection</option>
                  <option value="office">Office</option>
                </select>
                <input
                  type="text"
                  placeholder="Assigned Location(s), e.g., Thirunagar"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-3"
                />
                <select
                  value={salaryType}
                  onChange={(e) => setSalaryType(e.target.value as SalaryType)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-2"
                >
                  <option value="monthly">Monthly Salary</option>
                  <option value="daily">Daily Wage</option>
                </select>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Salary ₹"
                  value={salary}
                  onChange={(e) => setSalary(e.target.value)}
                  className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base font-bold sm:col-span-3"
                />
                <input
                  type="date"
                  value={joiningDate}
                  onChange={(e) => setJoiningDate(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-3"
                />
                <div className="flex gap-2 sm:col-span-6">
                  <Button type="submit" variant="primary">
                    <Plus className="h-4 w-4" />
                    {editingId ? 'Save Employee' : 'Add Employee'}
                  </Button>
                  <Button type="button" variant="ghost" onClick={resetForm}>
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          )}

          <div className="grid gap-4 lg:grid-cols-12">
            {/* Employee Directory Table */}
            <Card className={`overflow-hidden ${selectedDirStat ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
              {directoryStats.length === 0 ? (
                <EmptyState
                  title="No employees added yet"
                  description="Click Add Employee to add delivery or collection staff."
                  actionLabel="Add Employee"
                  onAction={() => setShowAddForm(true)}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-[var(--bg-subtle)] font-bold text-[var(--ink-secondary)]">
                      <tr>
                        <th className="px-4 py-2.5 text-left">Employee Name</th>
                        <th className="px-3 py-2.5 text-left">Assigned Location(s)</th>
                        <th className="px-3 py-2.5 text-right">Customers Supplied</th>
                        <th className="px-3 py-2.5 text-right">Total Daily Sales</th>
                        <th className="px-4 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                      {directoryStats.map((stat) => {
                        const emp = stat.employee;
                        const isSelected = selectedEmpId === emp.id;
                        return (
                          <tr
                            key={emp.id}
                            onClick={() =>
                              setSelectedEmpId((prev) => (prev === emp.id ? null : emp.id))
                            }
                            className={`cursor-pointer transition ${
                              isSelected
                                ? 'bg-[var(--accent-soft)]'
                                : 'hover:bg-[var(--bg-app)]'
                            }`}
                          >
                            <td className="px-4 py-2.5">
                              <div className="flex items-center gap-2 font-semibold text-[var(--ink-primary)]">
                                <span>{emp.name}</span>
                                <Badge tone="neutral">{emp.role}</Badge>
                              </div>
                              {emp.phone && (
                                <div className="text-xs text-[var(--ink-muted)]">{emp.phone}</div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-[var(--ink-secondary)]">
                              {stat.locations.length > 0 ? stat.locations.join(', ') : '—'}
                            </td>
                            <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--ink-primary)]">
                              {stat.customerCount}
                            </td>
                            <td className="tabular-nums px-3 py-2.5 text-right">
                              <div className="font-bold text-[var(--accent-primary)]">
                                {formatINR(stat.dailyExpectedSalesPaise)}
                              </div>
                              {stat.totalCollectedPaise > 0 && (
                                <div className="text-[11px] text-[var(--accent-in)]">
                                  Bills collected: {formatINR(stat.totalCollectedPaise)}
                                </div>
                              )}
                            </td>
                            <td
                              className="px-4 py-2.5 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setViewingCustomersForEmpId(emp.id)}
                                title="View Customers"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                View Customers
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="ml-1"
                                onClick={() => {
                                  setEditingId(emp.id);
                                  setShowAddForm(true);
                                  setName(emp.name);
                                  setPhone(emp.phone);
                                  setRole(emp.role);
                                  setArea(emp.area);
                                  setSalaryType(emp.salaryType);
                                  setSalary(paiseToRupeesInput(emp.salaryPaise));
                                  setJoiningDate(emp.joiningDate);
                                }}
                                aria-label={`Edit ${emp.name}`}
                              >
                                <Pencil className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  if (window.confirm(`Delete employee "${emp.name}"?`)) {
                                    deleteEmployee(emp.id);
                                    if (selectedEmpId === emp.id) setSelectedEmpId(null);
                                  }
                                }}
                                aria-label={`Delete ${emp.name}`}
                              >
                                <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {/* Clickable Employee Side Drawer / Inspector */}
            {selectedDirStat && (
              <Card className="h-fit border-[var(--accent-primary)] p-4 lg:col-span-4">
                <div className="mb-3 flex items-start justify-between gap-2 border-b border-[var(--border-ledger)] pb-3">
                  <div>
                    <div className="text-base font-bold text-[var(--ink-primary)]">
                      {selectedDirStat.employee.name}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                      <MapPin className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      {selectedDirStat.locations.length > 0
                        ? selectedDirStat.locations.join(', ')
                        : 'No location assigned'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedEmpId(null)}
                    className="cursor-pointer rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
                    aria-label="Close drawer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">Assigned Customers</span>
                    <span className="tabular-nums font-bold">
                      {selectedDirStat.customerCount}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">
                      Daily Sales ({formatDateIN(selectedDate)})
                    </span>
                    <span className="tabular-nums font-bold text-[var(--accent-primary)]">
                      {formatINR(selectedDirStat.dailyExpectedSalesPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">
                      Actual Handed Over ({formatDateIN(selectedDate)})
                    </span>
                    <span className="tabular-nums font-bold">
                      {formatINR(selectedDirStat.dailyActualSalesPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">
                      Bills Collected ({currentMonthISO})
                    </span>
                    <span className="tabular-nums font-bold text-[var(--accent-in)]">
                      {formatINR(selectedDirStat.totalCollectedPaise)}
                    </span>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-[var(--border-ledger)]">
                  <Button
                    variant="primary"
                    className="w-full"
                    onClick={() => setViewingCustomersForEmpId(selectedDirStat.employee.id)}
                  >
                    <Users className="h-4 w-4" />
                    View Customers ({selectedDirStat.customerCount})
                    <ChevronRight className="ml-auto h-4 w-4" />
                  </Button>
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      {tab === 'attendance' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3">
            <span className="font-bold">Attendance — {formatDateIN(selectedDate)}</span>
            {activeEmployees.length > 0 && (
              <Button size="sm" variant="in" onClick={() => markAllPresent(selectedDate)}>
                Mark All Present
              </Button>
            )}
          </div>
          {activeEmployees.length === 0 ? (
            <EmptyState
              title="No active employees"
              description="Add employees first to record daily attendance."
              actionLabel="Go to Staff List"
              onAction={() => setTab('directory')}
            />
          ) : (
            <div className="divide-y divide-[var(--border-ledger)]">
              {activeEmployees.map((emp) => {
                const status = attendanceMap.get(emp.id);
                return (
                  <div key={emp.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <span className="font-bold text-[var(--ink-primary)]">{emp.name}</span>
                      <span className="ml-2 text-xs text-[var(--ink-muted)]">{emp.role}</span>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant={status === 'present' ? 'in' : 'secondary'}
                        onClick={() => setAttendance(selectedDate, emp.id, 'present')}
                      >
                        Present
                      </Button>
                      <Button
                        size="sm"
                        variant={status === 'absent' ? 'danger' : 'secondary'}
                        onClick={() => setAttendance(selectedDate, emp.id, 'absent')}
                      >
                        Absent
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {tab === 'advances' && (
        <div className="space-y-4">
          <Card className="p-4">
            <form onSubmit={handleAddAdvance} className="grid gap-3 sm:grid-cols-12">
              <select
                value={selectedAdvEmp}
                onChange={(e) => setSelectedAdvEmp(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-4"
              >
                {activeEmployees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Advance ₹"
                value={advAmount}
                onChange={(e) => setAdvAmount(e.target.value)}
                className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base font-bold sm:col-span-3"
              />
              <input
                type="text"
                placeholder="Note"
                value={advNote}
                onChange={(e) => setAdvNote(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-3"
              />
              <Button type="submit" variant="primary" className="sm:col-span-2">
                Add
              </Button>
            </form>
          </Card>

          <Card className="overflow-hidden">
            {db.salaryAdvances.length === 0 ? (
              <EmptyState title="No salary advances recorded" />
            ) : (
              <table className="w-full text-base">
                <thead className="bg-[var(--bg-subtle)] text-sm font-bold text-[var(--ink-secondary)]">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Date</th>
                    <th className="px-3 py-2.5 text-left">Employee</th>
                    <th className="px-3 py-2.5 text-left">Note</th>
                    <th className="px-3 py-2.5 text-right">Amount</th>
                    <th className="w-16 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                  {db.salaryAdvances.map((adv) => {
                    const emp = db.employees.find((e) => e.id === adv.employeeId);
                    return (
                      <tr key={adv.id}>
                        <td className="tabular-nums px-4 py-2.5">{formatDateIN(adv.date)}</td>
                        <td className="px-3 py-2.5 font-semibold">{emp?.name ?? adv.employeeId}</td>
                        <td className="px-3 py-2.5 text-[var(--ink-secondary)]">{adv.note ?? '—'}</td>
                        <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[var(--accent-due)]">
                          {formatINR(adv.amountPaise)}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              if (window.confirm(`Delete advance ${formatINR(adv.amountPaise)}?`)) {
                                deleteSalaryAdvance(adv.id);
                              }
                            }}
                          >
                            <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      )}

      {tab === 'pending' && (
        <div className="space-y-4">
          {/* Pending Summary Strip */}
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
                Total Pending Amount
              </div>
              <div
                className={`tabular-nums mt-1 text-2xl font-bold ${
                  pendingLedger.totalPendingPaise > 0
                    ? 'text-[var(--accent-due)]'
                    : 'text-[var(--accent-in)]'
                }`}
              >
                {formatINR(pendingLedger.totalPendingPaise)}
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
                Unpaid Pending Entries
              </div>
              <div className="tabular-nums mt-1 text-2xl font-bold text-[var(--ink-primary)]">
                {pendingLedger.pendingRows.length}
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
                Settled (Paid) Entries
              </div>
              <div className="tabular-nums mt-1 text-2xl font-bold text-[var(--status-paid-ink)]">
                {pendingLedger.paidRows.length}
              </div>
            </Card>
          </div>

          {/* Quick Add Manual Pending Entry */}
          <Card className="p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const empId = pendEmpId || activeEmployees[0]?.id;
                const pubId = pendPubId || activePubs[0]?.id;
                const paise = rupeesToPaise(pendAmount);
                if (!empId || !pubId) {
                  notify('Select both an employee and a newspaper.', 'warning');
                  return;
                }
                if (paise <= 0) {
                  notify('Enter a valid pending amount greater than ₹0.', 'warning');
                  return;
                }
                const res = setEmployeePendingAmount(pendDate, empId, pubId, paise);
                if (!res.ok) {
                  notify(res.error ?? 'Failed to add pending entry.', 'danger');
                  return;
                }
                setPendAmount('');
                setPendingStatusFilter('pending');
                notify('Pending amount added to employee ledger.', 'success');
              }}
              className="grid gap-3 sm:grid-cols-12"
            >
              <input
                type="date"
                value={pendDate}
                onChange={(e) => e.target.value && setPendDate(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium sm:col-span-3"
              />
              <select
                value={pendEmpId || activeEmployees[0]?.id || ''}
                onChange={(e) => setPendEmpId(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-medium sm:col-span-3"
              >
                {activeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
                  </option>
                ))}
              </select>
              <select
                value={pendPubId || activePubs[0]?.id || ''}
                onChange={(e) => setPendPubId(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-medium sm:col-span-2"
              >
                {activePubs.map((pub) => (
                  <option key={pub.id} value={pub.id}>
                    {pubLabel(pub)}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Pending ₹"
                value={pendAmount}
                onChange={(e) => setPendAmount(e.target.value)}
                className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base font-bold sm:col-span-2"
              />
              <Button type="submit" variant="primary" className="sm:col-span-2">
                Add Pending
              </Button>
            </form>
          </Card>

          {/* Pending vs Paid Switch & Table */}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3">
              <div className="inline-flex rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-0.5">
                <button
                  type="button"
                  onClick={() => setPendingStatusFilter('pending')}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-bold transition ${
                    pendingStatusFilter === 'pending'
                      ? 'bg-[var(--status-due-solid)] text-white shadow-xs'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  Pending ({pendingLedger.pendingRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPendingStatusFilter('paid')}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-bold transition ${
                    pendingStatusFilter === 'paid'
                      ? 'bg-[var(--accent-primary)] text-white shadow-xs'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Paid ({pendingLedger.paidRows.length})
                </button>
              </div>

              <select
                value={pendingEmpFilter}
                onChange={(e) => setPendingEmpFilter(e.target.value)}
                aria-label="Filter pending entries by employee"
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-medium text-[var(--ink-primary)]"
              >
                <option value="">All Employees</option>
                {activeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
                  </option>
                ))}
              </select>
            </div>

            {visiblePendingRows.length === 0 ? (
              <EmptyState
                title={
                  pendingStatusFilter === 'pending'
                    ? 'No pending employee balances!'
                    : 'No settled / paid entries yet'
                }
                description={
                  pendingStatusFilter === 'pending'
                    ? 'Any unpaid amount from Supply Sheet or added above appears here. Marking Paid automatically removes it from Pending.'
                    : 'Items marked as Paid from the Pending list appear here.'
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-[var(--bg-subtle)] text-xs font-bold uppercase tracking-wide text-[var(--ink-secondary)]">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Date</th>
                      <th className="px-3 py-2.5 text-left">Employee</th>
                      <th className="px-3 py-2.5 text-left">Newspaper</th>
                      <th className="px-3 py-2.5 text-right">Net Copies</th>
                      <th className="px-3 py-2.5 text-right">Expected</th>
                      <th className="px-3 py-2.5 text-right">Collected</th>
                      <th className="px-3 py-2.5 text-right">Pending</th>
                      <th className="px-4 py-2.5 text-center">Status (Pending / Paid)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                    {visiblePendingRows.map((row) => (
                      <tr key={row.id} className="hover:bg-[var(--bg-subtle)]/50">
                        <td className="tabular-nums px-4 py-2.5 font-medium">
                          {formatDateIN(row.date)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-bold text-[var(--ink-primary)]">
                            {row.employee.name}
                          </div>
                          {row.employee.area && (
                            <div className="text-xs text-[var(--ink-muted)]">
                              {row.employee.area}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-medium">{pubLabel(row.publication)}</td>
                        <td className="tabular-nums px-3 py-2.5 text-right">{row.salesQty}</td>
                        <td className="tabular-nums px-3 py-2.5 text-right">
                          {formatINR(row.expectedSalesPaise)}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right font-semibold text-[var(--status-paid-ink)]">
                          {formatINR(row.actualSalesPaise)}
                        </td>
                        <td
                          className={`tabular-nums px-3 py-2.5 text-right font-bold ${
                            row.pendingPaise > 0
                              ? 'text-[var(--accent-due)]'
                              : 'text-[var(--status-paid-ink)]'
                          }`}
                        >
                          {formatINR(row.pendingPaise)}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <div className="inline-flex rounded-md border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-0.5">
                            <button
                              type="button"
                              disabled={row.status === 'pending'}
                              onClick={() => {
                                setEmployeeActualSales(
                                  row.date,
                                  row.employee.id,
                                  row.publication.id,
                                  0
                                );
                                setEmployeePendingAmount(
                                  row.date,
                                  row.employee.id,
                                  row.publication.id,
                                  row.expectedSalesPaise > 0 ? null : row.actualSalesPaise
                                );
                                notify(
                                  `${row.employee.name} (${pubLabel(row.publication)}) moved back to Pending.`,
                                  'warning'
                                );
                              }}
                              className={`rounded px-2.5 py-1 text-xs font-bold transition ${
                                row.status === 'pending'
                                  ? 'bg-[var(--status-due-solid)] text-white'
                                  : 'cursor-pointer text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                              }`}
                            >
                              Pending
                            </button>
                            <button
                              type="button"
                              disabled={row.status === 'paid'}
                              onClick={() => {
                                markEmployeePendingPaid(
                                  row.date,
                                  row.employee.id,
                                  row.publication.id
                                );
                                notify(
                                  `${row.employee.name} (${pubLabel(row.publication)}) marked Paid — automatically removed from Pending.`,
                                  'success'
                                );
                              }}
                              className={`rounded px-2.5 py-1 text-xs font-bold transition ${
                                row.status === 'paid'
                                  ? 'bg-[var(--accent-primary)] text-white'
                                  : 'cursor-pointer text-[var(--ink-secondary)] hover:bg-[var(--status-paid-bg)] hover:text-[var(--status-paid-ink)]'
                              }`}
                            >
                              Paid
                            </button>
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

      {tab === 'salary' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3">
            <label className="flex items-center gap-2 text-sm font-bold">
              Month:
              <input
                type="month"
                value={monthISO}
                onChange={(e) => e.target.value && setMonthISO(e.target.value)}
                className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-sm"
              />
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={db.settings.deductAbsenceFromSalary}
                onChange={(e) =>
                  updateSettings(
                    { deductAbsenceFromSalary: e.target.checked },
                    'Updated absence deduction setting'
                  )
                }
                className="h-4 w-4 accent-[var(--accent-primary)]"
              />
              Deduct absent days from monthly salary
            </label>
          </div>
          {salarySheet.length === 0 ? (
            <EmptyState title="No employees to calculate salaries" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-base">
                <thead className="bg-[var(--bg-app)] text-sm font-bold text-[var(--ink-secondary)]">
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
                <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                  {salarySheet.map((row) => (
                    <tr key={row.employee.id}>
                      <td className="px-4 py-2.5 font-semibold">{row.employee.name}</td>
                      <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-in)]">{row.presentDays}</td>
                      <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-due)]">{row.absentDays}</td>
                      <td className="tabular-nums px-3 py-2.5 text-right">{formatINR(row.baseSalaryPaise)}</td>
                      <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-due)]">
                        {row.absenceDeductionPaise > 0 ? `−${formatINR(row.absenceDeductionPaise)}` : '—'}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-right text-[var(--accent-due)]">
                        {row.advancesPaise > 0 ? `−${formatINR(row.advancesPaise)}` : '—'}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right font-bold text-[var(--accent-primary)]">
                        {formatINR(row.netPayablePaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] font-bold">
                  <tr>
                    <td className="px-4 py-3" colSpan={6}>Total Net Payable</td>
                    <td className="tabular-nums px-4 py-3 text-right text-[var(--accent-primary)]">
                      {formatINR(salarySheet.reduce((s, r) => s + r.netPayablePaise, 0))}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
};
