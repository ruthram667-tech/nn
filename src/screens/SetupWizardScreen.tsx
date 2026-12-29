import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  IndianRupee,
  Pencil,
  Plus,
  Power,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { formatINR, paiseToRupeesInput, rupeesToPaise } from '../domain/money';
import type {
  EmployeeRole,
  ExtraFrequency,
  ExtraTarget,
  ExtraType,
  SalaryType,
  WeekdayIndex,
} from '../domain/types';
import { getTodayISO } from '../db/storage';
import { pubLabel, weekdayLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, PageHeader } from '../components/ui';

const NEWSPAPER_SUGGESTIONS = [
  { name: 'The Hindu', short: 'TH' },
  { name: 'Indian Express', short: 'EXP' },
  { name: 'Daily Thanthi', short: 'THT' },
  { name: 'Dinamalar', short: 'MLR' },
  { name: 'Dinakaran', short: 'DNK' },
  { name: 'Dinamani', short: 'MNI' },
  { name: 'Hindu Tamil', short: 'HT' },
  { name: 'Theekkathir', short: 'THK' },
  { name: 'Times of India', short: 'TOI' },
];

const EXTRA_SUGGESTIONS: Array<{
  name: string;
  type: ExtraType;
  target: ExtraTarget;
  frequency: ExtraFrequency;
}> = [
  { name: 'Delivery Charge', type: 'income', target: 'bill', frequency: 'monthly' },
  { name: 'Supplement', type: 'income', target: 'bill', frequency: 'one_time' },
  { name: 'Shop Rent', type: 'expense', target: 'cashbook', frequency: 'monthly' },
  { name: 'Fuel', type: 'expense', target: 'cashbook', frequency: 'one_time' },
];

const STEPS = [
  { id: 0, title: 'Newspapers', icon: BookOpen },
  { id: 1, title: 'Rates', icon: IndianRupee },
  { id: 2, title: 'Employees', icon: UserPlus },
  { id: 3, title: 'Customers / Parties', icon: Users },
  { id: 4, title: 'Extras', icon: Sparkles },
] as const;

export const SetupWizardScreen: React.FC = () => {
  const {
    db,
    upsertPublication,
    deletePublication,
    upsertRateRule,
    deleteRateRule,
    upsertEmployee,
    deleteEmployee,
    upsertParty,
    deleteParty,
    upsertExtra,
    deleteExtra,
    completeSetup,
    notify,
  } = useApp();

  const [step, setStep] = useState(0);
  const today = getTodayISO();

  // Step 1: Newspaper
  const [editingPubId, setEditingPubId] = useState<string | null>(null);
  const [pubName, setPubName] = useState('');
  const [pubShort, setPubShort] = useState('');

  // Step 2: Rate
  const [editingRateId, setEditingRateId] = useState<string | null>(null);
  const [ratePubId, setRatePubId] = useState('');
  const [buyRate, setBuyRate] = useState('');
  const [sellRate, setSellRate] = useState('');
  const [rateDate, setRateDate] = useState(today);
  const [rateWeekday, setRateWeekday] = useState('all');
  const [rateLabel, setRateLabel] = useState('');

  // Step 3: Employee
  const [empName, setEmpName] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empRole, setEmpRole] = useState<EmployeeRole>('delivery');
  const [empArea, setEmpArea] = useState('');
  const [empSalaryType, setEmpSalaryType] = useState<SalaryType>('monthly');
  const [empSalary, setEmpSalary] = useState('');
  const [empJoinDate, setEmpJoinDate] = useState(today);

  // Step 4: Party
  const [partyName, setPartyName] = useState('');
  const [partyPhone, setPartyPhone] = useState('');
  const [partyArea, setPartyArea] = useState('');
  const [partyEmpId, setPartyEmpId] = useState('');
  const [partyOpening, setPartyOpening] = useState('0');
  const [partyQty, setPartyQty] = useState<Record<string, string>>({});

  // Step 5: Extras
  const [exName, setExName] = useState('');
  const [exAmount, setExAmount] = useState('');
  const [exType, setExType] = useState<ExtraType>('expense');
  const [exTarget, setExTarget] = useState<ExtraTarget>('cashbook');
  const [exFreq, setExFreq] = useState<ExtraFrequency>('monthly');
  const [exDate, setExDate] = useState(today);

  const selectedRatePub = ratePubId || db.publications[0]?.id || '';

  const saveNewspaper = (name: string, short?: string) => {
    const clean = name.trim();
    if (!clean) return;
    const existing = editingPubId ? db.publications.find((p) => p.id === editingPubId) : undefined;
    upsertPublication({
      id: existing?.id ?? `pub-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      nameTa: clean,
      nameEn: clean,
      shortName: (short ?? existing?.shortName ?? clean.slice(0, 4)).toUpperCase(),
      sortOrder: existing?.sortOrder ?? db.publications.length + 1,
      active: existing?.active ?? true,
      rateConfirmed: true,
    });
    setEditingPubId(null);
    setPubName('');
    setPubShort('');
    notify(existing ? `Updated "${clean}"` : `Added "${clean}"`, 'success');
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Agency Setup Wizard"
        subtitle="Add only what your agency actually uses. Every step can be skipped or edited later."
        actions={
          <Button variant="secondary" size="sm" onClick={completeSetup}>
            {db.setupCompleted ? 'Done' : 'Skip & Go to Dashboard'}
          </Button>
        }
      />

      {/* Stepper */}
      <div className="mb-5 grid grid-cols-5 gap-2">
        {STEPS.map((s) => {
          const Icon = s.icon;
          const active = step === s.id;
          const done = s.id < step;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border px-2 py-3 text-center text-xs font-semibold transition sm:text-sm ${
                active
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--ink-on-accent)] shadow-sm'
                  : done
                  ? 'border-[var(--accent-in-border)] bg-[var(--accent-in-soft)] text-[var(--accent-in)]'
                  : 'border-[var(--border-ledger)] bg-[var(--bg-elevated)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <span className="flex items-center gap-1">
                {done ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
              </span>
              <span className="truncate">{s.title}</span>
            </button>
          );
        })}
      </div>

      <Card className="p-5 sm:p-6">
        {/* Step 1: Newspapers */}
        {step === 0 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-bold">1. Newspapers</h2>
              <p className="text-sm text-[var(--ink-secondary)]">
                Add your own newspapers below, or click optional suggestions (nothing is added unless you choose it).
              </p>
            </div>

            <form
              className="grid gap-3 sm:grid-cols-12"
              onSubmit={(e) => {
                e.preventDefault();
                saveNewspaper(pubName, pubShort || undefined);
              }}
            >
              <input
                type="text"
                value={pubName}
                onChange={(e) => setPubName(e.target.value)}
                placeholder="Newspaper name (English or Tamil)"
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-base sm:col-span-6"
              />
              <input
                type="text"
                value={pubShort}
                onChange={(e) => setPubShort(e.target.value)}
                placeholder="Short code"
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-base sm:col-span-3"
              />
              <div className="flex gap-1.5 sm:col-span-3">
                <Button type="submit" variant="primary" className="flex-1">
                  <Plus className="h-4 w-4" />
                  {editingPubId ? 'Save' : 'Add'}
                </Button>
                {editingPubId && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditingPubId(null);
                      setPubName('');
                      setPubShort('');
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </form>

            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                Optional Suggestions (click to add)
              </div>
              <div className="flex flex-wrap gap-2">
                {NEWSPAPER_SUGGESTIONS.filter(
                  (sug) =>
                    !db.publications.some(
                      (p) => p.nameEn.toLowerCase() === sug.name.toLowerCase()
                    )
                ).map((sug) => (
                  <button
                    key={sug.name}
                    type="button"
                    onClick={() => {
                      setEditingPubId(null);
                      saveNewspaper(sug.name, sug.short);
                    }}
                    className="cursor-pointer rounded-full border border-[var(--border-strong)] bg-[var(--bg-app)] px-3 py-1 text-sm font-medium text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
                  >
                    + {sug.name}
                  </button>
                ))}
              </div>
            </div>

            {db.publications.length > 0 && (
              <div className="divide-y divide-[var(--border-ledger)] rounded-xl border border-[var(--border-ledger)]">
                {[...db.publications]
                  .sort((a, b) => a.sortOrder - b.sortOrder)
                  .map((pub) => (
                    <div key={pub.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{pubLabel(pub)}</span>
                        <span className="text-xs text-[var(--ink-muted)]">({pub.shortName})</span>
                        <Badge tone={pub.active ? 'in' : 'neutral'}>
                          {pub.active ? 'Active' : 'Inactive'}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Edit newspaper"
                          aria-label={`Edit ${pubLabel(pub)}`}
                          onClick={() => {
                            setEditingPubId(pub.id);
                            setPubName(pubLabel(pub));
                            setPubShort(pub.shortName);
                          }}
                        >
                          <Pencil className="h-4 w-4 text-[var(--accent-primary)]" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title={pub.active ? 'Deactivate' : 'Reactivate'}
                          aria-label={pub.active ? `Deactivate ${pubLabel(pub)}` : `Reactivate ${pubLabel(pub)}`}
                          onClick={() => {
                            upsertPublication({ ...pub, active: !pub.active });
                            notify(
                              `${pubLabel(pub)} ${pub.active ? 'deactivated' : 'reactivated'}`,
                              pub.active ? 'info' : 'success'
                            );
                          }}
                        >
                          <Power
                            className={`h-4 w-4 ${
                              pub.active ? 'text-[var(--accent-amber)]' : 'text-[var(--accent-in)]'
                            }`}
                          />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Delete newspaper"
                          aria-label={`Delete ${pubLabel(pub)}`}
                          onClick={() => {
                            if (window.confirm(`Remove "${pubLabel(pub)}" and its related entries?`)) {
                              deletePublication(pub.id);
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                        </Button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}

        {/* Step 2: Rates */}
        {step === 1 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-bold">2. Rates (Purchase & Selling)</h2>
              <p className="text-sm text-[var(--ink-secondary)]">
                Rates are dated — changing a rate from a new date never alters older bills.
              </p>
            </div>

            {db.publications.length === 0 ? (
              <div className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-app)] p-6 text-center text-sm text-[var(--ink-muted)]">
                Add at least one newspaper in Step 1 first.
              </div>
            ) : (
              <>
                <form
                  className="grid gap-3 sm:grid-cols-12"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!selectedRatePub) return;
                    upsertRateRule({
                      id: editingRateId ?? `rate-${Date.now()}`,
                      publicationId: selectedRatePub,
                      effectiveFrom: rateDate,
                      weekday:
                        rateWeekday === 'all' ? null : (parseInt(rateWeekday, 10) as WeekdayIndex),
                      purchaseRatePaise: rupeesToPaise(buyRate),
                      ratePaise: rupeesToPaise(sellRate),
                      isConfirmed: true,
                      label: rateLabel.trim() || undefined,
                    });
                    setEditingRateId(null);
                    setBuyRate('');
                    setSellRate('');
                    setRateLabel('');
                    notify(editingRateId ? 'Rate updated' : 'Rate saved', 'success');
                  }}
                >
                  <select
                    value={selectedRatePub}
                    onChange={(e) => setRatePubId(e.target.value)}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-3"
                  >
                    {db.publications.map((p) => (
                      <option key={p.id} value={p.id}>
                        {pubLabel(p)}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={buyRate}
                    onChange={(e) => setBuyRate(e.target.value)}
                    placeholder="Buy ₹"
                    className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-right text-base sm:col-span-2"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={sellRate}
                    onChange={(e) => setSellRate(e.target.value)}
                    placeholder="Sell ₹"
                    className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-right text-base sm:col-span-2"
                  />
                  <input
                    type="date"
                    value={rateDate}
                    onChange={(e) => setRateDate(e.target.value)}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-2 text-sm sm:col-span-3"
                  />
                  <select
                    value={rateWeekday}
                    onChange={(e) => setRateWeekday(e.target.value)}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-2 text-sm sm:col-span-2"
                  >
                    <option value="all">All Days</option>
                    {([0, 1, 2, 3, 4, 5, 6] as WeekdayIndex[]).map((w) => (
                      <option key={w} value={String(w)}>
                        {weekdayLabel(w)}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={rateLabel}
                    onChange={(e) => setRateLabel(e.target.value)}
                    placeholder="Optional label (e.g. Sunday Supplement)"
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm sm:col-span-8"
                  />
                  <div className="flex gap-1.5 sm:col-span-4">
                    <Button type="submit" variant="primary" className="flex-1">
                      {editingRateId ? 'Update Rate' : 'Save Rate'}
                    </Button>
                    {editingRateId && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setEditingRateId(null);
                          setBuyRate('');
                          setSellRate('');
                          setRateLabel('');
                        }}
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                </form>

                {db.rateRules.length > 0 && (
                  <div className="divide-y divide-[var(--border-ledger)] rounded-xl border border-[var(--border-ledger)]">
                    {db.rateRules.map((r) => {
                      const pub = db.publications.find((p) => p.id === r.publicationId);
                      return (
                        <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                          <div>
                            <span className="font-semibold">{pub ? pubLabel(pub) : r.publicationId}</span>
                            <span className="ml-2 text-xs text-[var(--ink-muted)]">
                              from {r.effectiveFrom} ({r.weekday === null ? 'All Days' : weekdayLabel(r.weekday)})
                            </span>
                            {r.label && (
                              <Badge tone="neutral" className="ml-2">
                                {r.label}
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums text-xs text-[var(--ink-secondary)]">
                              Buy: <strong>{formatINR(r.purchaseRatePaise)}</strong>
                            </span>
                            <span className="tabular-nums text-xs text-[var(--accent-primary)]">
                              Sell: <strong>{formatINR(r.ratePaise)}</strong>
                            </span>
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Edit rate"
                              aria-label="Edit rate"
                              onClick={() => {
                                setEditingRateId(r.id);
                                setRatePubId(r.publicationId);
                                setRateDate(r.effectiveFrom);
                                setRateWeekday(r.weekday === null ? 'all' : String(r.weekday));
                                setBuyRate(paiseToRupeesInput(r.purchaseRatePaise));
                                setSellRate(paiseToRupeesInput(r.ratePaise));
                                setRateLabel(r.label ?? '');
                              }}
                            >
                              <Pencil className="h-4 w-4 text-[var(--accent-primary)]" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Delete rate"
                              aria-label="Delete rate"
                              onClick={() => {
                                if (window.confirm('Delete this rate?')) deleteRateRule(r.id);
                              }}
                            >
                              <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Step 3: Employees */}
        {step === 2 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-bold">3. Employees</h2>
              <p className="text-sm text-[var(--ink-secondary)]">
                Add delivery, collection, or office staff for attendance, advances, salary sheets, and collections.
              </p>
            </div>

            <form
              className="grid gap-3 sm:grid-cols-12"
              onSubmit={(e) => {
                e.preventDefault();
                if (!empName.trim()) return;
                upsertEmployee({
                  id: `emp-${Date.now()}`,
                  name: empName.trim(),
                  phone: empPhone.trim(),
                  role: empRole,
                  area: empArea.trim(),
                  salaryType: empSalaryType,
                  salaryPaise: rupeesToPaise(empSalary),
                  joiningDate: empJoinDate,
                  active: true,
                });
                setEmpName('');
                setEmpPhone('');
                setEmpArea('');
                setEmpSalary('');
                notify('Employee added', 'success');
              }}
            >
              <input
                type="text"
                placeholder="Employee name *"
                value={empName}
                onChange={(e) => setEmpName(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-4"
              />
              <input
                type="text"
                placeholder="Phone"
                value={empPhone}
                onChange={(e) => setEmpPhone(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-3"
              />
              <select
                value={empRole}
                onChange={(e) => setEmpRole(e.target.value as EmployeeRole)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base sm:col-span-2"
              >
                <option value="delivery">Delivery</option>
                <option value="collection">Collection</option>
                <option value="office">Office</option>
              </select>
              <input
                type="text"
                placeholder="Line / Area"
                value={empArea}
                onChange={(e) => setEmpArea(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-3"
              />
              <select
                value={empSalaryType}
                onChange={(e) => setEmpSalaryType(e.target.value as SalaryType)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base sm:col-span-3"
              >
                <option value="monthly">Monthly Salary</option>
                <option value="daily">Daily Wage</option>
              </select>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Salary ₹"
                value={empSalary}
                onChange={(e) => setEmpSalary(e.target.value)}
                className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base sm:col-span-3"
              />
              <input
                type="date"
                value={empJoinDate}
                onChange={(e) => setEmpJoinDate(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-3"
              />
              <Button type="submit" variant="primary" className="sm:col-span-3">
                <Plus className="h-4 w-4" />
                Add Employee
              </Button>
            </form>

            {db.employees.length > 0 && (
              <div className="divide-y divide-[var(--border-ledger)] rounded-xl border border-[var(--border-ledger)]">
                {db.employees.map((emp) => (
                  <div key={emp.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                    <div>
                      <span className="font-semibold">{emp.name}</span>
                      <Badge tone="primary" className="ml-2">{emp.role}</Badge>
                      {emp.area && <span className="ml-2 text-xs text-[var(--ink-muted)]">{emp.area}</span>}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="tabular-nums font-semibold">
                        {formatINR(emp.salaryPaise)} / {emp.salaryType}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          if (window.confirm(`Delete "${emp.name}"?`)) deleteEmployee(emp.id);
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Step 4: Customers / Parties */}
        {step === 3 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-bold">4. Customers / Parties (Optional)</h2>
              <p className="text-sm text-[var(--ink-secondary)]">
                Add parties with assigned employee, default newspaper quantities, and opening balance. You can skip and add them later.
              </p>
            </div>

            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!partyName.trim()) return;
                const defaultQty: Record<string, number> = {};
                for (const [pubId, val] of Object.entries(partyQty)) {
                  const n = parseInt(val, 10) || 0;
                  if (n > 0) defaultQty[pubId] = n;
                }
                upsertParty({
                  id: `party-${Date.now()}`,
                  nameTa: partyName.trim(),
                  nameEn: partyName.trim(),
                  phone: partyPhone.trim(),
                  area: partyArea.trim(),
                  assignedEmployeeId: partyEmpId || undefined,
                  isHome: false,
                  isIndividualHouse: false,
                  commissionBps: 0,
                  publicationCommissionBps: {},
                  openingBalancePaise: rupeesToPaise(partyOpening),
                  openingBalanceDate: today,
                  defaultQty,
                  sortOrder: db.parties.length + 1,
                  active: true,
                });
                setPartyName('');
                setPartyPhone('');
                setPartyArea('');
                setPartyOpening('0');
                setPartyQty({});
                notify('Party added', 'success');
              }}
            >
              <div className="grid gap-3 sm:grid-cols-12">
                <input
                  type="text"
                  placeholder="Customer / Party name *"
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-4"
                />
                <input
                  type="text"
                  placeholder="Phone"
                  value={partyPhone}
                  onChange={(e) => setPartyPhone(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-2"
                />
                <input
                  type="text"
                  placeholder="Area"
                  value={partyArea}
                  onChange={(e) => setPartyArea(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-2"
                />
                <select
                  value={partyEmpId}
                  onChange={(e) => setPartyEmpId(e.target.value)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-2"
                >
                  <option value="">Employee (opt)</option>
                  {db.employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  placeholder="Opening ₹"
                  value={partyOpening}
                  onChange={(e) => setPartyOpening(e.target.value)}
                  className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-right text-base sm:col-span-2"
                />
              </div>

              {db.publications.length > 0 && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {db.publications.map((pub) => (
                    <label
                      key={pub.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-app)] px-2.5 py-1.5 text-sm"
                    >
                      <span className="truncate font-medium">{pubLabel(pub)}</span>
                      <input
                        type="number"
                        min={0}
                        placeholder="0"
                        value={partyQty[pub.id] ?? ''}
                        onChange={(e) =>
                          setPartyQty((prev) => ({ ...prev, [pub.id]: e.target.value }))
                        }
                        className="tabular-nums w-16 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-right font-bold"
                      />
                    </label>
                  ))}
                </div>
              )}

              <Button type="submit" variant="primary">
                <Plus className="h-4 w-4" />
                Add Party
              </Button>
            </form>

            {db.parties.length > 0 && (
              <div className="divide-y divide-[var(--border-ledger)] rounded-xl border border-[var(--border-ledger)]">
                {db.parties.map((party) => (
                  <div key={party.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <div>
                      <span className="font-semibold">{party.nameEn}</span>
                      {party.area && <span className="ml-2 text-xs text-[var(--ink-muted)]">{party.area}</span>}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="tabular-nums text-xs text-[var(--ink-secondary)]">
                        Opening: {formatINR(party.openingBalancePaise)}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          if (window.confirm(`Delete "${party.nameEn}"?`)) deleteParty(party.id);
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Step 5: Extras */}
        {step === 4 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-bold">5. Extras (Charges & Expenses)</h2>
              <p className="text-sm text-[var(--ink-secondary)]">
                Add recurring or one-time items like delivery charge, supplement, rent, or fuel.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {EXTRA_SUGGESTIONS.map((sug) => (
                <button
                  key={sug.name}
                  type="button"
                  onClick={() => {
                    setExName(sug.name);
                    setExType(sug.type);
                    setExTarget(sug.target);
                    setExFreq(sug.frequency);
                  }}
                  className="cursor-pointer rounded-full border border-[var(--border-strong)] bg-[var(--bg-app)] px-3 py-1 text-sm font-medium hover:border-[var(--accent-primary)] hover:bg-[var(--accent-soft)]"
                >
                  + {sug.name}
                </button>
              ))}
            </div>

            <form
              className="grid gap-3 sm:grid-cols-12"
              onSubmit={(e) => {
                e.preventDefault();
                const paise = rupeesToPaise(exAmount);
                if (!exName.trim() || paise <= 0) return;
                upsertExtra({
                  id: `ext-${Date.now()}`,
                  name: exName.trim(),
                  amountPaise: paise,
                  type: exType,
                  target: exTarget,
                  frequency: exFreq,
                  date: exDate,
                  active: true,
                });
                setExName('');
                setExAmount('');
                notify('Extra item added', 'success');
              }}
            >
              <input
                type="text"
                placeholder="Name (e.g. Delivery Charge)"
                value={exName}
                onChange={(e) => setExName(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base sm:col-span-4"
              />
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Amount ₹"
                value={exAmount}
                onChange={(e) => setExAmount(e.target.value)}
                className="tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base sm:col-span-2"
              />
              <select
                value={exType}
                onChange={(e) => setExType(e.target.value as ExtraType)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-2"
              >
                <option value="income">Income</option>
                <option value="expense">Expense</option>
              </select>
              <select
                value={exTarget}
                onChange={(e) => setExTarget(e.target.value as ExtraTarget)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-2"
              >
                <option value="bill">On Bill</option>
                <option value="cashbook">Cash Book</option>
              </select>
              <select
                value={exFreq}
                onChange={(e) => setExFreq(e.target.value as ExtraFrequency)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-2"
              >
                <option value="one_time">One-time</option>
                <option value="monthly">Monthly</option>
              </select>
              <input
                type="date"
                value={exDate}
                onChange={(e) => setExDate(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm sm:col-span-3"
              />
              <Button type="submit" variant="primary" className="sm:col-span-3">
                <Plus className="h-4 w-4" />
                Add Extra
              </Button>
            </form>

            {db.extras.length > 0 && (
              <div className="divide-y divide-[var(--border-ledger)] rounded-xl border border-[var(--border-ledger)]">
                {db.extras.map((ex) => (
                  <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{ex.name}</span>
                      <Badge tone={ex.type === 'income' ? 'in' : 'due'}>{ex.type}</Badge>
                      <Badge tone="neutral">{ex.target}</Badge>
                      <Badge tone="primary">{ex.frequency}</Badge>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="tabular-nums font-bold">{formatINR(ex.amountPaise)}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          if (window.confirm(`Delete "${ex.name}"?`)) deleteExtra(ex.id);
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-[var(--accent-due)]" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Navigation Footer */}
        <div className="mt-6 flex items-center justify-between border-t border-[var(--border-ledger)] pt-4">
          <Button
            variant="secondary"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button variant="primary" onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
              Next
              <ArrowRight className="h-4 w-4" />
            </Button>
          ) : (
            <Button variant="in" size="lg" onClick={completeSetup}>
              <Check className="h-4 w-4" />
              Finish Setup
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
};
