import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Power,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  getCustomerLastMonthPaymentStatus,
  resolveAssignedEmployee,
} from '../domain/calculations';
import {
  buildCustomerTemplateRows,
  canDeleteCustomer,
  createCustomerWorkbookBuffer,
  customerNaturalKey,
  parseCustomerWorkbook,
  type CustomerImportPreview,
} from '../domain/customerImport';
import {
  bpsToPercentLabel,
  formatINR,
  paiseToRupeesInput,
  percentToBps,
  rupeesToPaise,
} from '../domain/money';
import type { CustomerBillingType, Party } from '../domain/types';
import { partyLabel, pubLabel } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';

const PAGE_SIZE = 50;

export const CustomersScreen: React.FC = () => {
  const {
    db,
    currentUser,
    isOwner,
    selectedDate,
    upsertParty,
    batchImportCustomers,
    deleteParty,
    notify,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Filters & Pagination
  const [search, setSearch] = useState('');
  const [areaFilter, setAreaFilter] = useState('all');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [paperFilter, setPaperFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all'>('active');
  const [page, setPage] = useState(1);

  // Manual Add/Edit Customer Form
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [phone, setPhone] = useState('');
  const [assignedEmployeeId, setAssignedEmployeeId] = useState('');
  const [billingType, setBillingType] = useState<CustomerBillingType>('monthly');
  const [commissionPct, setCommissionPct] = useState('0');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [selectedPapers, setSelectedPapers] = useState<Record<string, number>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [inspectedCustomerId, setInspectedCustomerId] = useState<string | null>(null);

  // Excel Upload Preview
  const [importPreview, setImportPreview] = useState<CustomerImportPreview | null>(null);
  const [importFileName, setImportFileName] = useState('');

  const pubById = useMemo(
    () => new Map(db.publications.map((p) => [p.id, p])),
    [db.publications]
  );
  const activePubs = useMemo(
    () => [...db.publications].filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [db.publications]
  );
  const activeEmployees = useMemo(
    () => [...db.employees].filter((e) => e.active).sort((a, b) => a.name.localeCompare(b.name)),
    [db.employees]
  );

  // Unique non-empty location/area options
  const areaOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of db.parties) {
      if (p.area.trim()) set.add(p.area.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [db.parties]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...db.parties]
      .filter((p) => {
        if (statusFilter === 'active' && !p.active) return false;
        if (statusFilter === 'inactive' && p.active) return false;
        if (areaFilter !== 'all' && p.area.trim().toLowerCase() !== areaFilter.toLowerCase()) {
          return false;
        }
        if (supplierFilter === '__unassigned__' && p.assignedEmployeeId) return false;
        if (
          supplierFilter !== 'all' &&
          supplierFilter !== '__unassigned__' &&
          p.assignedEmployeeId !== supplierFilter
        ) {
          return false;
        }
        if (paperFilter !== 'all' && !((p.defaultQty?.[paperFilter] ?? 0) > 0)) {
          return false;
        }
        if (q) {
          const hit =
            p.nameEn.toLowerCase().includes(q) ||
            p.nameTa.toLowerCase().includes(q) ||
            p.area.toLowerCase().includes(q) ||
            p.phone.toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder || a.nameEn.localeCompare(b.nameEn));
  }, [areaFilter, db.parties, paperFilter, search, statusFilter, supplierFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredCustomers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const pageRows = useMemo(
    () => filteredCustomers.slice(startIndex, startIndex + PAGE_SIZE),
    [filteredCustomers, startIndex]
  );

  const resetFilters = () => {
    setSearch('');
    setAreaFilter('all');
    setSupplierFilter('all');
    setPaperFilter('all');
    setStatusFilter('active');
    setPage(1);
  };

  const openAddForm = () => {
    setEditingId(null);
    setName('');
    setArea('');
    setPhone('');
    setAssignedEmployeeId('');
    setBillingType('monthly');
    setCommissionPct('0');
    setOpeningBalance('0');
    setSelectedPapers({});
    setFormError(null);
    setShowForm(true);
  };

  const openEditForm = (party: Party) => {
    setEditingId(party.id);
    setName(partyLabel(party));
    setArea(party.area);
    setPhone(party.phone);
    setAssignedEmployeeId(party.assignedEmployeeId ?? '');
    setBillingType(party.billingType ?? 'monthly');
    setCommissionPct(bpsToPercentLabel(party.commissionBps));
    setOpeningBalance(paiseToRupeesInput(party.openingBalancePaise));
    const papers: Record<string, number> = {};
    for (const [pubId, qty] of Object.entries(party.defaultQty ?? {})) {
      if (qty > 0) papers[pubId] = qty;
    }
    setSelectedPapers(papers);
    setFormError(null);
    setShowForm(true);
  };

  const togglePaper = (pubId: string) => {
    setSelectedPapers((prev) => {
      const next = { ...prev };
      if (pubId in next) delete next[pubId];
      else next[pubId] = 1;
      return next;
    });
  };

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanName = name.trim();
    const cleanArea = area.trim();
    if (!cleanName) {
      setFormError('Customer Name is required.');
      return;
    }

    const dupKey = customerNaturalKey(cleanName, cleanArea);
    const duplicate = db.parties.find(
      (p) =>
        p.id !== editingId &&
        (customerNaturalKey(p.nameEn, p.area) === dupKey ||
          customerNaturalKey(p.nameTa, p.area) === dupKey)
    );
    if (duplicate) {
      setFormError(`A customer named "${cleanName}" in "${cleanArea || '—'}" already exists.`);
      return;
    }

    const cleanDefaultQty: Record<string, number> = {};
    for (const [pubId, qty] of Object.entries(selectedPapers)) {
      const safe = Math.max(0, Math.trunc(qty));
      if (safe > 0) cleanDefaultQty[pubId] = safe;
    }

    const existing = editingId ? db.parties.find((p) => p.id === editingId) : undefined;
    const maxSort = db.parties.reduce((m, p) => Math.max(m, p.sortOrder), 0);

    const payload: Party = {
      id: existing?.id ?? `party-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nameTa: cleanName,
      nameEn: cleanName,
      phone: phone.trim(),
      area: cleanArea,
      assignedEmployeeId: assignedEmployeeId || undefined,
      billingType,
      isHome: existing?.isHome ?? false,
      isIndividualHouse: existing?.isIndividualHouse ?? true,
      commissionBps: percentToBps(commissionPct),
      publicationCommissionBps: existing?.publicationCommissionBps ?? {},
      openingBalancePaise: rupeesToPaise(openingBalance),
      openingBalanceDate: existing?.openingBalanceDate ?? selectedDate,
      defaultQty: cleanDefaultQty,
      sortOrder: existing?.sortOrder ?? maxSort + 1,
      active: existing?.active ?? true,
    };

    upsertParty(payload);
    setShowForm(false);
    setEditingId(null);
    notify(existing ? `Updated "${cleanName}"` : `Added customer "${cleanName}"`, 'success');
  };

  const handleToggleActive = (party: Party) => {
    upsertParty({ ...party, active: !party.active });
    notify(
      `${partyLabel(party)} ${party.active ? 'deactivated' : 'reactivated'}`,
      party.active ? 'info' : 'success'
    );
  };

  const handleDelete = (party: Party) => {
    if (!isOwner) return;
    const check = canDeleteCustomer(currentUser?.role, party.id, db);
    if (!check.ok) {
      notify(check.error ?? 'Cannot delete this customer.', 'warning');
      return;
    }
    if (!window.confirm(`Delete customer "${partyLabel(party)}"?`)) return;
    deleteParty(party.id);
  };

  const handleDownloadTemplate = () => {
    const rows = buildCustomerTemplateRows(db);
    const buffer = createCustomerWorkbookBuffer(rows);
    const blob = new Blob([buffer as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'customers-sample-template.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const preview = parseCustomerWorkbook(buffer, db, selectedDate);
      setImportFileName(file.name);
      setImportPreview(preview);
    } catch {
      notify('Could not read the selected Excel file.', 'danger');
    }
  };

  const handleConfirmImport = () => {
    if (!importPreview || importPreview.ready.length === 0) return;
    const count = batchImportCustomers(
      importPreview.ready.map((item) => item.party),
      importFileName || 'Excel Upload'
    );
    notify(
      `Imported ${count} customer(s)` +
        (importPreview.duplicates.length > 0 ? ` • ${importPreview.duplicates.length} duplicate(s) skipped` : '') +
        (importPreview.errors.length > 0 ? ` • ${importPreview.errors.length} error row(s) skipped` : ''),
      'success'
    );
    setImportPreview(null);
    setImportFileName('');
    setPage(1);
  };

  return (
    <div>
      <PageHeader
        title="Customers"
        subtitle={`${db.parties.length.toLocaleString('en-IN')} total customer(s) • Search, filter, manage, or bulk upload via Excel.`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleDownloadTemplate}>
              <Download className="h-4 w-4" />
              Download Sample Template
            </Button>
            <Button variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
              <Upload className="h-4 w-4" />
              Upload Excel
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              className="hidden"
              onChange={(e) => void handleFileChange(e)}
            />
            <Button variant="primary" size="sm" onClick={openAddForm}>
              <Plus className="h-4 w-4" />
              Add Customer
            </Button>
          </>
        }
      />

      {/* Excel Upload Preview & Validation Summary */}
      {importPreview && (
        <Card className="mb-5 overflow-hidden border-[var(--accent-border)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-5 py-3.5">
            <div>
              <h2 className="text-base font-bold text-[var(--ink-primary)]">
                Excel Import Preview — {importFileName}
              </h2>
              <p className="text-xs text-[var(--ink-muted)]">
                {importPreview.totalDataRows} row(s) scanned • Review summary before importing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setImportPreview(null)}
              className="cursor-pointer rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-app)]"
              aria-label="Close preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="space-y-4 p-5">
            {importPreview.headerErrors.length > 0 && (
              <div className="rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] p-3 text-sm text-[var(--accent-due)]">
                <div className="font-bold">Header errors:</div>
                <ul className="mt-1 list-disc pl-5">
                  {importPreview.headerErrors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-[var(--accent-in-border)] bg-[var(--accent-in-soft)] px-4 py-3">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-[var(--accent-in)]">
                  <CheckCircle2 className="h-4 w-4" />
                  Ready to Import
                </div>
                <div className="tabular-nums mt-1 text-2xl font-bold text-[var(--accent-in)]">
                  {importPreview.ready.length}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] px-4 py-3">
                <div className="text-xs font-bold uppercase text-[var(--accent-amber)]">
                  Duplicates Skipped
                </div>
                <div className="tabular-nums mt-1 text-2xl font-bold text-[var(--accent-amber)]">
                  {importPreview.duplicates.length}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-4 py-3">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-[var(--accent-due)]">
                  <AlertTriangle className="h-4 w-4" />
                  Errors
                </div>
                <div className="tabular-nums mt-1 text-2xl font-bold text-[var(--accent-due)]">
                  {importPreview.errors.length}
                </div>
              </div>
            </div>

            {importPreview.ready.length > 0 && (
              <div>
                <div className="mb-1.5 text-sm font-bold text-[var(--ink-primary)]">
                  Ready Customers{' '}
                  {importPreview.ready.length > 50 && `(showing first 50 of ${importPreview.ready.length})`}
                </div>
                <div className="max-h-56 overflow-auto rounded-lg border border-[var(--border-ledger)]">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-[var(--bg-app)] font-bold text-[var(--ink-secondary)]">
                      <tr>
                        <th className="px-3 py-2 text-left">Rows</th>
                        <th className="px-3 py-2 text-left">Customer Name</th>
                        <th className="px-3 py-2 text-left">Newspaper(s)</th>
                        <th className="px-3 py-2 text-left">Location</th>
                        <th className="px-3 py-2 text-left">Supplier</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                      {importPreview.ready.slice(0, 50).map((item, idx) => (
                        <tr key={idx}>
                          <td className="tabular-nums px-3 py-1.5 text-xs text-[var(--ink-muted)]">
                            {item.rowNumbers.join(', ')}
                          </td>
                          <td className="px-3 py-1.5 font-semibold">{item.party.nameEn}</td>
                          <td className="px-3 py-1.5">{item.paperNames.join(', ')}</td>
                          <td className="px-3 py-1.5">{item.party.area || '—'}</td>
                          <td className="px-3 py-1.5">{item.supplierName || 'Unassigned'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {importPreview.duplicates.length > 0 && (
              <div>
                <div className="mb-1.5 text-sm font-bold text-[var(--accent-amber)]">
                  Duplicates Skipped ({importPreview.duplicates.length})
                </div>
                <div className="max-h-40 overflow-auto rounded-lg border border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)]/50 p-3 text-xs">
                  {importPreview.duplicates.slice(0, 100).map((dup, i) => (
                    <div key={i} className="py-0.5">
                      <strong>Row {dup.rowNumbers.join(', ')}</strong> — {dup.name}
                      {dup.location ? ` (${dup.location})` : ''}: {dup.reason}
                    </div>
                  ))}
                  {importPreview.duplicates.length > 100 && (
                    <div className="pt-1 font-semibold">
                      ...and {importPreview.duplicates.length - 100} more duplicate(s).
                    </div>
                  )}
                </div>
              </div>
            )}

            {importPreview.errors.length > 0 && (
              <div>
                <div className="mb-1.5 text-sm font-bold text-[var(--accent-due)]">
                  Row Errors ({importPreview.errors.length})
                </div>
                <div className="max-h-44 overflow-auto rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)]/50 p-3 text-xs text-[var(--accent-due)]">
                  {importPreview.errors.slice(0, 100).map((err, i) => (
                    <div key={i} className="py-0.5">
                      <strong>Row {err.rowNumber}</strong> ({err.name}): {err.reason}
                    </div>
                  ))}
                  {importPreview.errors.length > 100 && (
                    <div className="pt-1 font-semibold">
                      ...and {importPreview.errors.length - 100} more error row(s).
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-ledger)] pt-3">
              <Button variant="secondary" onClick={() => setImportPreview(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={importPreview.ready.length === 0 || importPreview.headerErrors.length > 0}
                onClick={handleConfirmImport}
              >
                Import {importPreview.ready.length} Customer(s)
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Manual Add / Edit Customer Form */}
      {showForm && (
        <Card className="mb-5 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--ink-primary)]">
              {editingId ? 'Edit Customer' : 'Add Customer'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="cursor-pointer rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              aria-label="Close form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {formError && (
            <div className="mb-3 rounded-lg border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-3 py-2 text-sm text-[var(--accent-due)]">
              {formError}
            </div>
          )}
          <form onSubmit={handleSaveCustomer} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-12">
              <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-4">
                Customer Name *
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Customer name"
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-medium text-[var(--ink-primary)]"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-3">
                Location / Area
                <input
                  type="text"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  placeholder="Street / Area"
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-medium text-[var(--ink-primary)]"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-2">
                Phone
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-base font-medium text-[var(--ink-primary)]"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-2">
                Assigned Supplier
                <select
                  value={assignedEmployeeId}
                  onChange={(e) => setAssignedEmployeeId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm font-medium text-[var(--ink-primary)]"
                >
                  <option value="">Auto (Match Location)</option>
                  {activeEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-2">
                Billing Type *
                <select
                  required
                  value={billingType}
                  onChange={(e) => setBillingType(e.target.value as CustomerBillingType)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm font-semibold text-[var(--ink-primary)]"
                >
                  <option value="monthly">Monthly</option>
                  <option value="weekly">Weekly</option>
                  <option value="daily">Daily</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-2">
                Commission (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={commissionPct}
                  onChange={(e) => setCommissionPct(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base font-medium text-[var(--ink-primary)]"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--ink-secondary)] sm:col-span-2">
                Opening Balance (₹)
                <input
                  type="number"
                  step="0.01"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-right text-base font-medium text-[var(--ink-primary)]"
                />
              </label>
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold text-[var(--ink-secondary)]">
                Newspaper(s) Purchased (select papers &amp; daily copies)
              </div>
              {activePubs.length === 0 ? (
                <p className="text-xs text-[var(--ink-muted)]">
                  No active newspapers configured yet. Add newspapers first on Purchase or Setup.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {activePubs.map((pub) => {
                    const checked = pub.id in selectedPapers;
                    return (
                      <div
                        key={pub.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                          checked
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-ledger)] bg-[var(--bg-app)]'
                        }`}
                      >
                        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePaper(pub.id)}
                            className="h-4 w-4 accent-[var(--accent-primary)]"
                          />
                          <span>{pubLabel(pub)}</span>
                        </label>
                        {checked && (
                          <input
                            type="number"
                            min={1}
                            step={1}
                            aria-label={`${pubLabel(pub)} daily copies`}
                            value={selectedPapers[pub.id]}
                            onChange={(e) =>
                              setSelectedPapers((prev) => ({
                                ...prev,
                                [pub.id]: Math.max(1, parseInt(e.target.value, 10) || 1),
                              }))
                            }
                            className="tabular-nums w-16 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-0.5 text-right text-sm font-bold"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                {editingId ? 'Save Changes' : 'Save Customer'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Search & Filters */}
      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <div className="relative lg:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, location, phone..."
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <select
            value={areaFilter}
            onChange={(e) => {
              setAreaFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by location"
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm lg:col-span-2"
          >
            <option value="all">All Locations</option>
            {areaOptions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <select
            value={supplierFilter}
            onChange={(e) => {
              setSupplierFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by supplier"
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm lg:col-span-2"
          >
            <option value="all">All Suppliers</option>
            <option value="__unassigned__">Unassigned</option>
            {activeEmployees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.name}
              </option>
            ))}
          </select>
          <select
            value={paperFilter}
            onChange={(e) => {
              setPaperFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by newspaper"
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-sm lg:col-span-2"
          >
            <option value="all">All Newspapers</option>
            {activePubs.map((pub) => (
              <option key={pub.id} value={pub.id}>
                {pubLabel(pub)}
              </option>
            ))}
          </select>
          <div className="flex gap-1.5 lg:col-span-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'active' | 'inactive' | 'all');
                setPage(1);
              }}
              aria-label="Filter by status"
              className="flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-2 text-sm"
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="all">All</option>
            </select>
            <Button size="sm" variant="ghost" onClick={resetFilters} title="Reset filters">
              Reset
            </Button>
          </div>
        </div>
      </Card>

      {/* Paginated Customer Table */}
      <Card className="overflow-hidden">
        {filteredCustomers.length === 0 ? (
          <EmptyState
            title="No customers match your filters"
            description="Add a customer manually or upload an Excel (.xlsx / .xls) file to import in bulk."
            actionLabel="Add Customer"
            onAction={openAddForm}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-2.5 text-sm">
              <span className="font-semibold text-[var(--ink-secondary)]">
                Showing {startIndex + 1}–
                {Math.min(startIndex + PAGE_SIZE, filteredCustomers.length)} of{' '}
                {filteredCustomers.length.toLocaleString('en-IN')} customer(s)
              </span>
              <span className="text-xs text-[var(--ink-muted)]">
                Page {safePage} of {totalPages}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-[var(--border-strong)] bg-[var(--bg-app)] font-bold text-[var(--ink-secondary)]">
                  <tr>
                    <th className="px-4 py-3 text-left">Customer Name</th>
                    <th className="px-3 py-3 text-left">Location</th>
                    <th className="px-3 py-3 text-left">Assigned Employee</th>
                    <th className="px-3 py-3 text-left">Newspaper(s)</th>
                    <th className="px-3 py-3 text-center">Billing Type</th>
                    <th className="px-3 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-ledger)] bg-[var(--bg-surface)]">
                  {pageRows.map((party) => {
                    const label = partyLabel(party);
                    const paperEntries = Object.entries(party.defaultQty ?? {}).filter(
                      ([, qty]) => qty > 0
                    );
                    const supplier = resolveAssignedEmployee(party, db.employees);
                    const billingLabel =
                      party.billingType === 'weekly'
                        ? 'Weekly'
                        : party.billingType === 'daily'
                          ? 'Daily'
                          : 'Monthly';
                    const isSelectedRow = inspectedCustomerId === party.id;
                    const deleteCheck = isOwner
                      ? canDeleteCustomer(currentUser?.role, party.id, db)
                      : { ok: false, error: '' };

                    return (
                      <tr
                        key={party.id}
                        onClick={() =>
                          setInspectedCustomerId((prev) => (prev === party.id ? null : party.id))
                        }
                        className={`cursor-pointer transition ${
                          isSelectedRow
                            ? 'bg-[var(--accent-soft)]/70'
                            : 'hover:bg-[var(--bg-app)]'
                        }`}
                      >
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-[var(--ink-primary)]">{label}</div>
                          {party.phone && (
                            <div className="tabular-nums text-xs text-[var(--ink-muted)]">
                              {party.phone}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-[var(--ink-secondary)]">
                          {party.area || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-[var(--ink-secondary)]">
                          {supplier ? (
                            <span>
                              {supplier.name}
                              {!party.assignedEmployeeId && (
                                <span className="ml-1 text-[10px] text-[var(--ink-muted)]">
                                  (auto)
                                </span>
                              )}
                            </span>
                          ) : (
                            'Unassigned'
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          {paperEntries.length === 0 ? (
                            <span className="text-xs text-[var(--ink-muted)]">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {paperEntries.map(([pubId, qty]) => {
                                const pub = pubById.get(pubId);
                                return (
                                  <Badge key={pubId} tone="neutral">
                                    {pub ? pubLabel(pub) : pubId}
                                    {qty > 1 ? ` ×${qty}` : ''}
                                  </Badge>
                                );
                              })}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <Badge tone="primary">{billingLabel}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <Badge tone={party.active ? 'in' : 'neutral'}>
                            {party.active ? 'Active' : 'Inactive'}
                          </Badge>
                        </td>
                        <td
                          className="px-4 py-2.5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openEditForm(party)}
                              aria-label={`Edit ${label}`}
                              title="Edit"
                            >
                              <Pencil className="h-4 w-4 text-[var(--accent-primary)]" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleToggleActive(party)}
                              aria-label={party.active ? `Deactivate ${label}` : `Reactivate ${label}`}
                              title={party.active ? 'Deactivate' : 'Reactivate'}
                            >
                              <Power
                                className={`h-4 w-4 ${
                                  party.active ? 'text-[var(--accent-amber)]' : 'text-[var(--accent-in)]'
                                }`}
                              />
                            </Button>
                            {/* Delete hidden completely for Staff; Owner blocked if history exists */}
                            {isOwner && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={!deleteCheck.ok}
                                onClick={() => handleDelete(party)}
                                aria-label={`Delete ${label}`}
                                title={
                                  deleteCheck.ok
                                    ? 'Delete customer'
                                    : deleteCheck.error
                                }
                              >
                                <Trash2
                                  className={`h-4 w-4 ${
                                    deleteCheck.ok
                                      ? 'text-[var(--accent-due)]'
                                      : 'text-[var(--ink-muted)]'
                                  }`}
                                />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3">
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={safePage <= 1}
                    onClick={() => setPage(1)}
                  >
                    First
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Prev
                  </Button>
                </div>
                <span className="tabular-nums text-sm font-semibold text-[var(--ink-primary)]">
                  Page {safePage} / {totalPages}
                </span>
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage(totalPages)}
                  >
                    Last
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      {/* Customer Click Inspector: Last Month Paid/Unpaid Indicator + Pending Balance */}
      {(() => {
        const inspected = inspectedCustomerId
          ? db.parties.find((p) => p.id === inspectedCustomerId) ?? null
          : null;
        if (!inspected) return null;
        const monthISO = selectedDate.slice(0, 7);
        const lastStatus = getCustomerLastMonthPaymentStatus(inspected, monthISO, db);
        const assignedEmp = resolveAssignedEmployee(inspected, db.employees);
        return (
          <Card className="mt-4 border-[var(--accent-primary)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-[var(--ink-primary)]">
                    {partyLabel(inspected)}
                  </h3>
                  <Badge
                    tone={
                      lastStatus.status === 'Paid'
                        ? 'in'
                        : lastStatus.status === 'Unpaid'
                          ? 'due'
                          : 'neutral'
                    }
                  >
                    Last Month ({lastStatus.prevMonthISO}): {lastStatus.status}
                  </Badge>
                  {lastStatus.rolledOverLabel && (
                    <Badge tone="amber">{lastStatus.rolledOverLabel}</Badge>
                  )}
                </div>
                <div className="mt-1 text-xs text-[var(--ink-secondary)]">
                  Location: <strong>{inspected.area || '—'}</strong> • Employee:{' '}
                  <strong>{assignedEmp?.name ?? 'Unassigned'}</strong> • Billing Type:{' '}
                  <strong className="capitalize">{inspected.billingType ?? 'monthly'}</strong>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="text-right">
                  <div className="text-xs text-[var(--ink-muted)]">Current Pending Balance</div>
                  <div
                    className={`tabular-nums text-lg font-bold ${
                      lastStatus.pendingBalancePaise > 0
                        ? 'text-[var(--accent-due)]'
                        : 'text-[var(--accent-in)]'
                    }`}
                  >
                    {formatINR(lastStatus.pendingBalancePaise)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedCustomerId(null)}
                  className="cursor-pointer rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
                  aria-label="Close customer details"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </Card>
        );
      })()}
    </div>
  );
};
