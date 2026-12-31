import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, IndianRupee, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { computeSalarySheet, formatDateIN } from '../domain/calculations';
import { formatINR, paiseToRupeesInput, rupeesToPaise } from '../domain/money';
import type { Employee, EmployeeRole, SalaryType } from '../domain/types';
import { getTodayISO } from '../db/storage';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';

type EmpTab = 'directory' | 'attendance' | 'advances' | 'salary';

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
    notify,
  } = useApp();

  const [tab, setTab] = useState<EmpTab>('directory');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<EmployeeRole>('delivery');
  const [area, setArea] = useState('');
  const [salaryType, setSalaryType] = useState<SalaryType>('monthly');
  const [salary, setSalary] = useState('');
  const [joiningDate, setJoiningDate] = useState(() => getTodayISO());

  // Advances state
  const [advEmpId, setAdvEmpId] = useState('');
  const [advAmount, setAdvAmount] = useState('');
  const [advNote, setAdvNote] = useState('');

  // Salary month state (keeps synced when top Date Picker switches months)
  const [monthISO, setMonthISO] = useState(selectedDate.slice(0, 7));
  useEffect(() => {
    setMonthISO(selectedDate.slice(0, 7));
  }, [selectedDate]);

  const activeEmployees = useMemo(() => db.employees.filter((e) => e.active), [db.employees]);
  const selectedAdvEmp = advEmpId || activeEmployees[0]?.id || '';

  const attByEmp = useMemo(() => {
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

  return (
    <div>
      <PageHeader
        title="Employees"
        subtitle="Manage staff, daily attendance, salary advances, and monthly payroll."
        actions={
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['directory', Users, 'Staff List'],
                ['attendance', CalendarCheck, 'Attendance'],
                ['advances', IndianRupee, 'Advances'],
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
              </Button>
            ))}
          </div>
        }
      />

      {tab === 'directory' && (
        <div className="space-y-4">
          <Card className="p-4">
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
                placeholder="Line / Area"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-2"
              />
              <select
                value={salaryType}
                onChange={(e) => setSalaryType(e.target.value as SalaryType)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-3"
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
                {editingId && (
                  <Button variant="ghost" onClick={resetForm}>
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          </Card>

          <Card className="overflow-hidden">
            {db.employees.length === 0 ? (
              <EmptyState
                title="No employees added yet"
                description="Add delivery, collection, or office staff using the form above."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-base">
                  <thead className="bg-[var(--bg-subtle)] text-sm font-bold text-[var(--ink-secondary)]">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Name</th>
                      <th className="px-3 py-2.5 text-left">Role</th>
                      <th className="px-3 py-2.5 text-left">Area / Phone</th>
                      <th className="px-3 py-2.5 text-right">Salary</th>
                      <th className="px-3 py-2.5 text-left">Joined</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                    {db.employees.map((emp) => (
                      <tr key={emp.id}>
                        <td className="px-4 py-2.5 font-semibold">{emp.name}</td>
                        <td className="px-3 py-2.5">
                          <Badge tone="primary">{emp.role}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-sm text-[var(--ink-secondary)]">
                          {emp.area || '—'} {emp.phone && `• ${emp.phone}`}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right font-bold">
                          {formatINR(emp.salaryPaise)}{' '}
                          <span className="text-xs font-normal text-[var(--ink-muted)]">
                            /{emp.salaryType}
                          </span>
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-sm">
                          {formatDateIN(emp.joiningDate)}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setEditingId(emp.id);
                              setName(emp.name);
                              setPhone(emp.phone);
                              setRole(emp.role);
                              setArea(emp.area);
                              setSalaryType(emp.salaryType);
                              setSalary(paiseToRupeesInput(emp.salaryPaise));
                              setJoiningDate(emp.joiningDate);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="ml-1"
                            onClick={() => {
                              if (window.confirm(`Delete employee "${emp.name}"?`)) {
                                deleteEmployee(emp.id);
                              }
                            }}
                          >
                            <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                          </Button>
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
            <div className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
              {activeEmployees.map((emp) => {
                const status = attByEmp.get(emp.id);
                return (
                  <div key={emp.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <div className="text-base font-bold">{emp.name}</div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        {emp.role} {emp.area && `• ${emp.area}`}
                      </div>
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
                onChange={(e) => setAdvEmpId(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-4"
              >
                {activeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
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
                placeholder="Note (optional)"
                value={advNote}
                onChange={(e) => setAdvNote(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-3"
              />
              <Button type="submit" variant="primary" className="sm:col-span-2" disabled={!selectedAdvEmp}>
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
                    <th className="w-12 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                  {db.salaryAdvances.map((adv) => {
                    const emp = db.employees.find((e) => e.id === adv.employeeId);
                    return (
                      <tr key={adv.id}>
                        <td className="tabular-nums px-4 py-2.5">{formatDateIN(adv.date)}</td>
                        <td className="px-3 py-2.5 font-semibold">{emp?.name ?? adv.employeeId}</td>
                        <td className="px-3 py-2.5 text-sm text-[var(--ink-secondary)]">{adv.note || '—'}</td>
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
