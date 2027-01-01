import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { createIndexedDbAdapter } from '../indexedDb';
import {
  createSyncEngine,
  enqueueChangesForSync,
  orderOutboxForPush,
  type AgencyHeaderRow,
  type StaffEmployeeDirectoryRow,
  type SyncTransport,
  type TransportError,
  type TransportMutationResult,
} from '../syncEngine';
import {
  SYNCABLE_COLLECTION_TABLES,
  fromRemoteRow,
  toRemoteRow,
  toRemoteTableName,
} from '../syncMappers';
import { buildOutboxItem } from '../syncOutbox';
import { getSupabaseClient, isCloudSyncConfigured } from '../supabaseClient';
import { createEmptyDatabase } from '../../domain/seed';
import type { LedgerDatabase, Party, PaymentEntry, Publication, PurchaseEntry } from '../../domain/types';

const AGENCY_ID = '11111111-1111-4111-8111-111111111111';

function createMockStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
  };
}

async function setupAdapter() {
  const adapter = createIndexedDbAdapter({
    dbName: `sync-engine-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    getIndexedDB: () => new IDBFactory(),
    getLocalStorage: () => createMockStorage(),
  });
  await adapter.loadDatabaseResult();
  return adapter;
}

type RemoteRow = Record<string, unknown> & { id: string; server_updated_at: string };

class InMemorySyncTransport implements SyncTransport {
  readonly tables = new Map<string, Map<string, RemoteRow>>();
  readonly pushLog: Array<{
    remoteTable: string;
    row: Record<string, unknown>;
    opts: Parameters<SyncTransport['upsertRow']>[2];
  }> = [];
  readonly pullLog: Array<{
    remoteTable: string;
    cursor: { lastPulledAt: string | null; lastPulledId: string | null };
    limit: number;
  }> = [];
  staffDirectoryCalls = 0;
  agencyHeaderCalls = 0;
  staffDirectory: StaffEmployeeDirectoryRow[] = [];
  agencyHeader: AgencyHeaderRow | null = null;
  private tick = 0;

  onUpsert?: (
    remoteTable: string,
    row: Record<string, unknown>,
    opts: Parameters<SyncTransport['upsertRow']>[2]
  ) => TransportMutationResult | undefined;

  onPull?: (
    remoteTable: string,
    cursor: { lastPulledAt: string | null; lastPulledId: string | null },
    limit: number
  ) => TransportError | undefined;

  private nextTimestamp(): string {
    this.tick += 1;
    const base = Date.parse('2026-12-01T00:00:00.000Z');
    return new Date(base + this.tick * 1000).toISOString();
  }

  seedRow(remoteTable: string, row: Record<string, unknown>, serverUpdatedAt?: string): RemoteRow {
    const id = String(row.id);
    const full: RemoteRow = {
      ...row,
      id,
      agency_id: row.agency_id ?? AGENCY_ID,
      version: typeof row.version === 'number' ? row.version : 1,
      deleted_at: row.deleted_at ?? null,
      server_updated_at: serverUpdatedAt ?? this.nextTimestamp(),
    };
    const map = this.tables.get(remoteTable) ?? new Map<string, RemoteRow>();
    map.set(id, full);
    this.tables.set(remoteTable, map);
    return full;
  }

  async fetchRow(remoteTable: string, id: string) {
    const row = this.tables.get(remoteTable)?.get(id) ?? null;
    return { ok: true as const, row: row ? { ...row } : null };
  }

  async upsertRow(
    remoteTable: string,
    row: Record<string, unknown>,
    opts: Parameters<SyncTransport['upsertRow']>[2]
  ): Promise<TransportMutationResult> {
    this.pushLog.push({ remoteTable, row: { ...row }, opts });

    if (this.onUpsert) {
      const override = this.onUpsert(remoteTable, row, opts);
      if (override) return override;
    }

    const id = String(row.id);
    const map = this.tables.get(remoteTable) ?? new Map<string, RemoteRow>();
    const existing = map.get(id);

    if (opts.isFinancialEdit && existing && Number(existing.version) !== opts.baseVersion) {
      return {
        ok: false,
        status: 409,
        message: 'Financial record was updated on another device (version mismatch).',
        versionMismatch: true,
        serverRow: { ...existing },
      };
    }

    if (opts.isFinancialInsert && existing) {
      if (existing.client_mutation_id && existing.client_mutation_id === opts.clientMutationId) {
        return {
          ok: false,
          status: 409,
          code: '23505',
          message: 'duplicate key value violates unique constraint "uq_payments_idempotency"',
          duplicateMutation: true,
        };
      }
    }

    const nextVersion = existing ? Number(existing.version ?? 1) + 1 : 1;
    const saved: RemoteRow = {
      ...row,
      id,
      version: nextVersion,
      server_updated_at: this.nextTimestamp(),
    };
    map.set(id, saved);
    this.tables.set(remoteTable, map);
    return { ok: true, row: { ...saved } };
  }

  async pullDelta(
    remoteTable: string,
    cursor: { lastPulledAt: string | null; lastPulledId: string | null },
    limit: number
  ) {
    this.pullLog.push({ remoteTable, cursor, limit });
    if (this.onPull) {
      const err = this.onPull(remoteTable, cursor, limit);
      if (err) return err;
    }
    const all = [...(this.tables.get(remoteTable)?.values() ?? [])].sort(
      (a, b) =>
        a.server_updated_at.localeCompare(b.server_updated_at) || a.id.localeCompare(b.id)
    );
    const filtered = all.filter((r) => {
      if (!cursor.lastPulledAt) return true;
      if (r.server_updated_at > cursor.lastPulledAt) return true;
      if (r.server_updated_at === cursor.lastPulledAt && cursor.lastPulledId) {
        return r.id > cursor.lastPulledId;
      }
      return false;
    });
    return { ok: true as const, rows: filtered.slice(0, limit).map((r) => ({ ...r })) };
  }

  async fetchStaffEmployeeDirectory() {
    this.staffDirectoryCalls += 1;
    return { ok: true as const, rows: this.staffDirectory };
  }

  async fetchAgencyHeader() {
    this.agencyHeaderCalls += 1;
    return { ok: true as const, row: this.agencyHeader };
  }
}

function makeParty(overrides: Partial<Party> = {}): Party {
  return {
    id: overrides.id ?? 'party-1',
    nameTa: overrides.nameTa ?? 'Ravi Shop',
    nameEn: overrides.nameEn ?? 'Ravi Shop',
    phone: overrides.phone ?? '9876543210',
    area: overrides.area ?? 'North Street',
    isHome: false,
    isIndividualHouse: false,
    commissionBps: 500,
    publicationCommissionBps: {},
    openingBalancePaise: 12000,
    openingBalanceDate: '2026-12-01',
    defaultQty: { 'pub-1': 2 },
    sortOrder: 1,
    active: true,
    updatedAt: '2026-12-01T06:00:00.000Z',
    version: 1,
    deletedAt: null,
    syncStatus: 'pending',
    ...overrides,
  };
}

function makePublication(overrides: Partial<Publication> = {}): Publication {
  return {
    id: overrides.id ?? 'pub-1',
    nameTa: overrides.nameTa ?? 'Dinamalar',
    nameEn: overrides.nameEn ?? 'Dinamalar',
    shortName: overrides.shortName ?? 'DML',
    sortOrder: 1,
    active: true,
    rateConfirmed: true,
    updatedAt: '2026-12-01T06:00:00.000Z',
    version: 1,
    deletedAt: null,
    syncStatus: 'pending',
    ...overrides,
  };
}

function makePurchase(overrides: Partial<PurchaseEntry> = {}): PurchaseEntry {
  return {
    id: overrides.id ?? 'pur-1',
    date: '2026-12-01',
    publicationId: 'pub-1',
    quantity: 80,
    suppliedOverride: 70,
    balanceOverride: 5,
    updatedAt: '2026-12-01T06:00:00.000Z',
    version: 1,
    deletedAt: null,
    syncStatus: 'pending',
    ...overrides,
  };
}

function makePayment(overrides: Partial<PaymentEntry> = {}): PaymentEntry {
  return {
    id: overrides.id ?? 'pay-1',
    date: '2026-12-01',
    partyId: 'party-1',
    amountPaise: 50000,
    mode: 'cash',
    note: 'Morning receipt',
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z',
    version: 1,
    deletedAt: null,
    syncStatus: 'pending',
    ...overrides,
  };
}

describe('Phase 9C: Sync Engine, Conflict Handling & Schema Mapping', () => {
  it('enforces FK dependency ordering while keeping Billing/Cash priority among independent records', () => {
    const paymentItem = buildOutboxItem({
      table: 'payments',
      recordId: 'pay-1',
      operation: 'upsert',
      payload: makePayment() as unknown as Record<string, unknown>,
      now: '2026-12-01T08:01:00.000Z',
    });
    const partyItem = buildOutboxItem({
      table: 'parties',
      recordId: 'party-1',
      operation: 'upsert',
      payload: makeParty() as unknown as Record<string, unknown>,
      now: '2026-12-01T08:02:00.000Z',
    });
    const purchaseItem = buildOutboxItem({
      table: 'purchases',
      recordId: 'pur-1',
      operation: 'upsert',
      payload: makePurchase() as unknown as Record<string, unknown>,
      now: '2026-12-01T08:03:00.000Z',
    });
    const pubItem = buildOutboxItem({
      table: 'publications',
      recordId: 'pub-1',
      operation: 'upsert',
      payload: makePublication() as unknown as Record<string, unknown>,
      now: '2026-12-01T08:04:00.000Z',
    });
    const auditItem = buildOutboxItem({
      table: 'auditLogs',
      recordId: 'aud-1',
      operation: 'upsert',
      payload: { id: 'aud-1' },
      now: '2026-12-01T08:00:00.000Z',
    });

    const ordered = orderOutboxForPush([auditItem, purchaseItem, paymentItem, pubItem, partyItem]);
    const ids = ordered.map((x) => x.recordId);

    // Parents strictly before children
    expect(ids.indexOf('party-1')).toBeLessThan(ids.indexOf('pay-1'));
    expect(ids.indexOf('pub-1')).toBeLessThan(ids.indexOf('pur-1'));
    // Billing/Cash independent group ahead of audit logs
    expect(ids.indexOf('pay-1')).toBeLessThan(ids.indexOf('aud-1'));
    expect(ids.indexOf('pur-1')).toBeLessThan(ids.indexOf('aud-1'));
  });

  it('orders employeeSupplies & employeeReturns per Phase 9B trigger rules and strips _prevQuantity', async () => {
    const adapter = await setupAdapter();
    const transport = new InMemorySyncTransport();

    // Case 1: Insert / increase -> supply MUST push before return
    const incSupply = buildOutboxItem({
      table: 'employeeSupplies',
      recordId: 'es-1',
      operation: 'upsert',
      payload: {
        id: 'es-1',
        date: '2026-12-01',
        employeeId: 'emp-1',
        publicationId: 'pub-1',
        quantity: 20,
        _prevQuantity: 10,
      },
      now: '2026-12-01T06:00:00.000Z',
    });
    const incReturn = buildOutboxItem({
      table: 'employeeReturns',
      recordId: 'er-1',
      operation: 'upsert',
      payload: {
        id: 'er-1',
        date: '2026-12-01',
        employeeId: 'emp-1',
        publicationId: 'pub-1',
        quantity: 5,
      },
      now: '2026-12-01T05:59:00.000Z',
    });
    expect(orderOutboxForPush([incReturn, incSupply]).map((x) => x.table)).toEqual([
      'employeeSupplies',
      'employeeReturns',
    ]);

    // Case 2: Decrease via enqueueChangesForSync -> _prevQuantity attached, return MUST push before supply
    const prevDb: LedgerDatabase = {
      ...createEmptyDatabase(),
      employeeSupplies: [
        {
          id: 'es-1',
          date: '2026-12-01',
          employeeId: 'emp-1',
          publicationId: 'pub-1',
          quantity: 20,
          updatedAt: '2026-12-01T06:00:00.000Z',
          version: 1,
        },
      ],
      employeeReturns: [
        {
          id: 'er-1',
          date: '2026-12-01',
          employeeId: 'emp-1',
          publicationId: 'pub-1',
          quantity: 10,
          updatedAt: '2026-12-01T06:00:00.000Z',
          version: 1,
        },
      ],
    };
    const nextDb: LedgerDatabase = {
      ...prevDb,
      employeeSupplies: [{ ...prevDb.employeeSupplies[0], quantity: 8 }],
      employeeReturns: [{ ...prevDb.employeeReturns[0], quantity: 4 }],
    };
    await adapter.saveDatabase(nextDb);
    const queued = await enqueueChangesForSync(prevDb, nextDb, adapter, {
      enabled: true,
      agencyId: AGENCY_ID,
      now: '2026-12-01T07:00:00.000Z',
    });
    expect(queued).toBe(2);

    const engine = createSyncEngine({
      repository: adapter,
      transport,
      agencyId: AGENCY_ID,
      userRole: 'owner',
    });
    const res = await engine.syncNow();
    expect(res.status).toBe('synced');
    expect(res.pushed).toBe(2);
    expect(transport.pushLog.map((p) => p.remoteTable)).toEqual([
      'employee_returns',
      'employee_supplies',
    ]);
    // Verify internal `_prevQuantity` hint was stripped before sending to transport
    expect('_prevQuantity' in transport.pushLog[1].row).toBe(false);

    // Case 3: Soft-delete of supply -> return MUST push before supply delete
    const delSupply = buildOutboxItem({
      table: 'employeeSupplies',
      recordId: 'es-2',
      operation: 'delete',
      payload: {
        id: 'es-2',
        date: '2026-12-02',
        employeeId: 'emp-1',
        publicationId: 'pub-1',
        quantity: 15,
      },
      now: '2026-12-02T06:00:00.000Z',
    });
    const delReturn = buildOutboxItem({
      table: 'employeeReturns',
      recordId: 'er-2',
      operation: 'delete',
      payload: {
        id: 'er-2',
        date: '2026-12-02',
        employeeId: 'emp-1',
        publicationId: 'pub-1',
        quantity: 3,
      },
      now: '2026-12-02T06:01:00.000Z',
    });
    expect(orderOutboxForPush([delSupply, delReturn]).map((x) => x.table)).toEqual([
      'employeeReturns',
      'employeeSupplies',
    ]);
    adapter.close();
  });

  it('retries financial inserts idempotently without creating duplicate payments or cash entries', async () => {
    const adapter = await setupAdapter();
    const transport = new InMemorySyncTransport();
    const payment = makePayment({ id: 'pay-idem-1', amountPaise: 75000 });
    const cashEntry = {
      id: 'cb-idem-1',
      date: '2026-12-01',
      type: 'income' as const,
      headId: 'head-1',
      description: 'Counter collection',
      amountPaise: 75000,
      linkedPaymentId: 'pay-idem-1',
      isDemoSample: false,
      createdAt: '2026-12-01T08:00:00.000Z',
      updatedAt: '2026-12-01T08:00:00.000Z',
      version: 1,
      deletedAt: null,
      syncStatus: 'pending' as const,
    };

    const payItem = buildOutboxItem({
      table: 'payments',
      recordId: payment.id,
      operation: 'upsert',
      payload: payment as unknown as Record<string, unknown>,
      clientMutationId: 'mut-pay-fixed',
    });
    const cbItem = buildOutboxItem({
      table: 'cashEntries',
      recordId: cashEntry.id,
      operation: 'upsert',
      payload: cashEntry as unknown as Record<string, unknown>,
      clientMutationId: 'mut-cb-fixed',
    });
    await adapter.enqueueOutboxItems([payItem, cbItem]);

    // Simulate server committing BOTH rows, then dropping the HTTP response (status 0)
    let dropFirstAttempt = true;
    transport.onUpsert = (remoteTable, row, opts) => {
      if (dropFirstAttempt) {
        transport.seedRow(remoteTable, { ...row, client_mutation_id: opts.clientMutationId });
        return { ok: false, status: 0, message: 'Network connection reset' };
      }
      return undefined;
    };

    const nowMs = Date.parse('2026-12-01T10:00:00.000Z');
    const engine = createSyncEngine({
      repository: adapter,
      transport,
      agencyId: AGENCY_ID,
      userRole: 'owner',
      now: () => new Date(nowMs),
    });

    const first = await engine.syncNow();
    expect(first.status).toBe('error');
    expect(first.retrying).toBe(2);
    const afterFail = await adapter.listOutboxItems('pending');
    expect(afterFail).toHaveLength(2);
    expect(afterFail[0].retryCount).toBe(1);
    expect(afterFail[0].nextRetryAt).toBe(new Date(nowMs + 5_000).toISOString());

    // Advance past backoff; retry sends identical clientMutationId -> deduped as success
    dropFirstAttempt = false;
    const secondEngine = createSyncEngine({
      repository: adapter,
      transport,
      agencyId: AGENCY_ID,
      userRole: 'owner',
      now: () => new Date(nowMs + 6_000),
    });
    const second = await secondEngine.syncNow();
    expect(second.status).toBe('synced');
    expect(second.deduped).toBe(2);
    expect(await adapter.listOutboxItems()).toHaveLength(0);
    expect(transport.tables.get('payments')?.size).toBe(1);
    expect(transport.tables.get('cash_entries')?.size).toBe(1);
    adapter.close();
  });

  it('merges disjoint master field edits (phone vs area) and flags overlapping edits as conflict', async () => {
    const adapter = await setupAdapter();
    const transport = new InMemorySyncTransport();

    const baseParty = makeParty({ id: 'cust-merge', phone: '1111111111', area: 'Old Area', version: 1 });
    const db = createEmptyDatabase();
    db.parties = [{ ...baseParty, phone: '2222222222' }]; // Device A changed phone
    await adapter.saveDatabase(db);

    // Remote (Device B) already bumped to version 2 by editing area only
    transport.seedRow(
      'parties',
      toRemoteRow('parties', { ...baseParty, area: 'New Area', version: 2 }, AGENCY_ID)
    );

    const mergeItem = buildOutboxItem({
      table: 'parties',
      recordId: 'cust-merge',
      operation: 'upsert',
      payload: { ...baseParty, phone: '2222222222' } as unknown as Record<string, unknown>,
      changedFields: ['phone'],
      baseVersion: 1,
    });
    mergeItem.baseSnapshot = baseParty as unknown as Record<string, unknown>;
    await adapter.enqueueOutboxItems([mergeItem]);

    const engine = createSyncEngine({
      repository: adapter,
      transport,
      agencyId: AGENCY_ID,
      userRole: 'owner',
    });
    const res1 = await engine.syncNow();
    expect(res1.status).toBe('synced');
    expect(res1.pushed).toBe(1);
    const serverMerged = transport.tables.get('parties')?.get('cust-merge');
    expect(serverMerged?.phone).toBe('2222222222');
    expect(serverMerged?.area).toBe('New Area');

    const loaded = await adapter.loadDatabaseResult();
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      const localParty = loaded.db.parties.find((p) => p.id === 'cust-merge');
      expect(localParty?.phone).toBe('2222222222');
      expect(localParty?.area).toBe('New Area');
    }

    // Now simulate overlapping conflict on `phone`
    const conflictBase = makeParty({ id: 'cust-conflict', phone: '111', area: 'East', version: 1 });
    transport.seedRow(
      'parties',
      toRemoteRow('parties', { ...conflictBase, phone: '999', version: 2 }, AGENCY_ID)
    );
    const conflictItem = buildOutboxItem({
      table: 'parties',
      recordId: 'cust-conflict',
      operation: 'upsert',
      payload: { ...conflictBase, phone: '222' } as unknown as Record<string, unknown>,
      changedFields: ['phone'],
      baseVersion: 1,
    });
    conflictItem.baseSnapshot = conflictBase as unknown as Record<string, unknown>;
    await adapter.enqueueOutboxItems([conflictItem]);

    const res2 = await engine.syncNow();
    expect(res2.status).toBe('conflict');
    expect(res2.conflicts).toBe(1);
    const conflicts = await adapter.listOutboxItems('conflict');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].lastError).toContain('phone');
    expect(conflicts[0].serverSnapshot?.phone).toBe('999');
    expect(transport.tables.get('parties')?.get('cust-conflict')?.phone).toBe('999');
    adapter.close();
  });

  it('flags optimistic-lock version mismatches on financial edits and soft-deletes without overwriting', async () => {
    const adapter = await setupAdapter();
    const transport = new InMemorySyncTransport();

    const remotePay = makePayment({ id: 'pay-lock', amountPaise: 90000, version: 3 });
    transport.seedRow('payments', toRemoteRow('payments', remotePay as unknown as Record<string, unknown>, AGENCY_ID));

    const editItem = buildOutboxItem({
      table: 'payments',
      recordId: 'pay-lock',
      operation: 'upsert',
      payload: makePayment({ id: 'pay-lock', amountPaise: 60000, version: 1 }) as unknown as Record<string, unknown>,
      changedFields: ['amountPaise'],
      baseVersion: 1,
    });
    const deleteItem = buildOutboxItem({
      table: 'cashEntries',
      recordId: 'cb-lock',
      operation: 'delete',
      payload: {
        id: 'cb-lock',
        date: '2026-12-01',
        type: 'expense',
        headId: 'h-1',
        description: 'Tea',
        amountPaise: 5000,
        createdAt: '2026-12-01T08:00:00Z',
        version: 1,
      },
      baseVersion: 1,
    });
    transport.seedRow(
      'cash_entries',
      toRemoteRow(
        'cashEntries',
        {
          id: 'cb-lock',
          date: '2026-12-01',
          type: 'expense',
          headId: 'h-1',
          description: 'Tea edited remotely',
          amountPaise: 7000,
          createdAt: '2026-12-01T08:00:00Z',
          version: 2,
        },
        AGENCY_ID
      )
    );

    await adapter.enqueueOutboxItems([editItem, deleteItem]);
    const engine = createSyncEngine({
      repository: adapter,
      transport,
      agencyId: AGENCY_ID,
      userRole: 'owner',
    });
    const res = await engine.syncNow();
    expect(res.status).toBe('conflict');
    expect(res.conflicts).toBe(2);

    const conflictItems = await adapter.listOutboxItems('conflict');
    expect(conflictItems).toHaveLength(2);
    expect(conflictItems.find((i) => i.recordId === 'pay-lock')?.serverSnapshot?.amountPaise).toBe(90000);
    expect(conflictItems.find((i) => i.recordId === 'cb-lock')?.serverSnapshot?.amountPaise).toBe(7000);
    // Remote values remained untouched
    expect(transport.tables.get('payments')?.get('pay-lock')?.amount_paise).toBe(90000);
    expect(transport.tables.get('cash_entries')?.get('cb-lock')?.deleted_at).toBeNull();
    adapter.close();
  });

  it('marks CHECK / trigger violations (23514) as conflict without blocking remaining outbox items', async () => {
    const adapter = await setupAdapter();
    const transport = new InMemorySyncTransport();

    const badPurchase = buildOutboxItem({
      table: 'purchases',
      recordId: 'pur-bad',
      operation: 'upsert',
      payload: makePurchase({ id: 'pur-bad', quantity: 50, suppliedOverride: 45, balanceOverride: 10 }) as unknown as Record<string, unknown>,
    });
    const goodPayment = buildOutboxItem({
      table: 'payments',
      recordId: 'pay-good',
      operation: 'upsert',
      payload: makePayment({ id: 'pay-good' }) as unknown as Record<string, unknown>,
    });
    await adapter.enqueueOutboxItems([badPurchase, goodPayment]);

    transport.onUpsert = (remoteTable) => {
      if (remoteTable === 'purchases') {
        return {
          ok: false,
          status: 400,
          code: '23514',
          message: 'new row violates check constraint "chk_purchases_tally_override"',
        };
      }
      return undefined;
    };

    const engine = createSyncEngine({
      repository: adapter,
      transport,
      agencyId: AGENCY_ID,
      userRole: 'owner',
    });
    const res = await engine.syncNow();
    expect(res.status).toBe('conflict');
    expect(res.conflicts).toBe(1);
    expect(res.pushed).toBe(1);

    const conflicts = await adapter.listOutboxItems('conflict');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].recordId).toBe('pur-bad');
    expect(conflicts[0].lastError).toContain('chk_purchases_tally_override');
    expect(transport.tables.get('payments')?.has('pay-good')).toBe(true);
    adapter.close();
  });

  it('paginates 2,050 customers across 3 delta pages, persists cursor, applies tombstones, and protects unsynced edits', async () => {
    const adapter = await setupAdapter();
    const transport = new InMemorySyncTransport();

    // Seed local DB with 2 special rows: one pending edit, one clean row to be tombstoned
    const localDb = createEmptyDatabase();
    localDb.parties = [
      makeParty({ id: 'cust-0001', nameEn: 'Local Unsynced Edit', phone: '9000000001' }),
      makeParty({ id: 'cust-0002', nameEn: 'Will Be Deleted Remotely' }),
    ];
    await adapter.saveDatabase(localDb);
    await adapter.enqueueOutboxItems([
      buildOutboxItem({
        table: 'parties',
        recordId: 'cust-0001',
        operation: 'upsert',
        payload: localDb.parties[0] as unknown as Record<string, unknown>,
      }),
    ]);

    // Make push of cust-0001 transiently fail so it stays 'pending' during pull!
    transport.onUpsert = (_t, row) => {
      if (row.id === 'cust-0001') {
        return { ok: false, status: 503, message: 'Service temporarily unavailable' };
      }
      return undefined;
    };

    // Seed 2,050 remote rows: cust-0001 overwritten remotely, cust-0002 tombstoned remotely
    for (let i = 1; i <= 2050; i++) {
      const id = `cust-${String(i).padStart(4, '0')}`;
      const p = makeParty({
        id,
        nameEn: i === 1 ? 'Stale Remote Name' : `Customer ${i}`,
        area: `Area ${(i % 10) + 1}`,
        sortOrder: i,
        deletedAt: i === 2 ? '2026-12-01T12:00:00.000Z' : null,
      });
      transport.seedRow('parties', toRemoteRow('parties', p as unknown as Record<string, unknown>, AGENCY_ID));
    }

    const engine = createSyncEngine({
      repository: adapter,
      transport,
      agencyId: AGENCY_ID,
      userRole: 'owner',
      pageSize: 1000,
    });
    const res = await engine.syncNow();
    expect(res.retrying).toBe(1);
    expect(res.status).toBe('error'); // retrying cust-0001

    const partyPulls = transport.pullLog.filter((p) => p.remoteTable === 'parties');
    expect(partyPulls).toHaveLength(3); // 1000 + 1000 + 50
    expect(partyPulls[0].cursor.lastPulledAt).toBeNull();
    expect(partyPulls[1].cursor.lastPulledId).toBe('cust-1000');
    expect(partyPulls[2].cursor.lastPulledId).toBe('cust-2000');

    const cursor = await adapter.getSyncCursor('parties');
    expect(cursor?.lastPulledId).toBe('cust-2050');

    const after = await adapter.loadDatabaseResult();
    expect(after.ok).toBe(true);
    if (after.ok) {
      // cust-0001 protected from stale remote overwrite; cust-0002 removed by tombstone -> 2,049 total
      expect(after.db.parties).toHaveLength(2049);
      expect(after.db.parties.find((p) => p.id === 'cust-0001')?.nameEn).toBe('Local Unsynced Edit');
      expect(after.db.parties.some((p) => p.id === 'cust-0002')).toBe(false);
    }

    // Subsequent pull starts right after cust-2050 and downloads 0 rows
    const prevPullCount = transport.pullLog.filter((p) => p.remoteTable === 'parties').length;
    await engine.syncNow();
    const partyPullsAfter = transport.pullLog.filter((p) => p.remoteTable === 'parties');
    expect(partyPullsAfter).toHaveLength(prevPullCount + 1);
    expect(partyPullsAfter[partyPullsAfter.length - 1].cursor.lastPulledId).toBe('cust-2050');
    adapter.close();
  });

  it('scopes Staff sync to directory RPC + agency header, skips Owner-only tables, and marks 403 as non-retryable forbidden', async () => {
    const adapter = await setupAdapter();
    const transport = new InMemorySyncTransport();

    const db = createEmptyDatabase();
    db.employees = [
      {
        id: 'emp-1',
        name: 'Old Name',
        phone: '9999999999',
        role: 'delivery',
        area: 'Old Route',
        salaryType: 'monthly',
        salaryPaise: 900000,
        joiningDate: '2026-01-01',
        active: true,
      },
    ];
    await adapter.saveDatabase(db);

    transport.staffDirectory = [
      { id: 'emp-1', name: 'Murugan', role: 'delivery', area: 'East Zone', is_active: true },
      { id: 'emp-2', name: 'Karthik', role: 'collection', area: 'Market', is_active: true },
    ];
    transport.agencyHeader = {
      id: AGENCY_ID,
      name: 'Sri Murugan News Agency',
      owner_name: 'Owner Name',
      phone: '9444000000',
      address: 'Main Road, Madurai',
    };

    const engine = createSyncEngine({
      repository: adapter,
      transport,
      agencyId: AGENCY_ID,
      userRole: 'staff',
    });
    const res = await engine.syncNow();
    expect(res.status).toBe('synced');
    expect(res.forbidden).toBe(0);
    expect(transport.staffDirectoryCalls).toBe(1);
    expect(transport.agencyHeaderCalls).toBe(1);

    const pulledTables = transport.pullLog.map((p) => p.remoteTable);
    expect(pulledTables).not.toContain('employees');
    expect(pulledTables).not.toContain('settings');
    expect(pulledTables).not.toContain('attendance');
    expect(pulledTables).not.toContain('salary_advances');
    expect(pulledTables).not.toContain('audit_logs');

    const loaded = await adapter.loadDatabaseResult();
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.db.employees).toHaveLength(2);
      expect(loaded.db.employees.find((e) => e.id === 'emp-1')?.name).toBe('Murugan');
      expect(loaded.db.employees.find((e) => e.id === 'emp-1')?.area).toBe('East Zone');
      expect(loaded.db.employees.find((e) => e.id === 'emp-1')?.phone).toBe('9999999999');
      expect(loaded.db.settings.agencyNameEn).toBe('Sri Murugan News Agency');
    }

    // Staff attempting forbidden rate edit gets 403 -> marked 'forbidden' and NEVER retried
    await adapter.enqueueOutboxItems([
      buildOutboxItem({
        table: 'rateRules',
        recordId: 'rr-1',
        operation: 'upsert',
        payload: {
          id: 'rr-1',
          publicationId: 'pub-1',
          effectiveFrom: '2026-12-01',
          weekday: null,
          purchaseRatePaise: 500,
          ratePaise: 800,
          isConfirmed: true,
        },
      }),
    ]);
    transport.onUpsert = () => ({
      ok: false,
      status: 403,
      code: '42501',
      message: 'new row violates row-level security policy for table "rate_rules"',
    });

    const forbiddenRes = await engine.syncNow();
    expect(forbiddenRes.status).toBe('conflict');
    expect(forbiddenRes.forbidden).toBe(1);
    const forbiddenItems = await adapter.listOutboxItems('forbidden');
    expect(forbiddenItems).toHaveLength(1);

    const pushesBefore = transport.pushLog.length;
    await engine.syncNow({ ignoreBackoff: true });
    expect(transport.pushLog.length).toBe(pushesBefore); // no infinite retry loop!
    adapter.close();
  });

  it('stays completely idle when unconfigured or offline and skips enqueue when disabled', async () => {
    const adapter = await setupAdapter();
    expect(isCloudSyncConfigured()).toBe(false);
    expect(getSupabaseClient()).toBeNull();

    const transport = new InMemorySyncTransport();
    const upsertSpy = vi.spyOn(transport, 'upsertRow');
    const pullSpy = vi.spyOn(transport, 'pullDelta');

    const unconfiguredEngine = createSyncEngine({
      repository: adapter,
      transport: null,
      agencyId: null,
      userRole: 'owner',
    });
    expect((await unconfiguredEngine.syncNow()).status).toBe('idle');

    const offlineEngine = createSyncEngine({
      repository: adapter,
      transport,
      agencyId: AGENCY_ID,
      userRole: 'owner',
      isOnline: () => false,
    });
    expect((await offlineEngine.syncNow()).status).toBe('offline');
    expect(upsertSpy).not.toHaveBeenCalled();
    expect(pullSpy).not.toHaveBeenCalled();

    const prev = createEmptyDatabase();
    const next = { ...prev, parties: [makeParty()] };
    const queued = await enqueueChangesForSync(prev, next, adapter, { enabled: false });
    expect(queued).toBe(0);
    expect(await adapter.listOutboxItems()).toHaveLength(0);
    adapter.close();
  });

  it('round-trips all synced tables + settings + auditLogs through snake_case mappers faithfully', () => {
    const samples: Record<string, Record<string, unknown>> = {
      publications: makePublication() as unknown as Record<string, unknown>,
      rateRules: {
        id: 'rr-1',
        publicationId: 'pub-1',
        effectiveFrom: '2026-12-01',
        weekday: 0,
        label: 'Sunday',
        purchaseRatePaise: 625,
        ratePaise: 950,
        isConfirmed: true,
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 2,
      },
      employees: {
        id: 'emp-1',
        name: 'Suresh',
        phone: '9876500001',
        role: 'delivery',
        area: 'West',
        salaryType: 'monthly',
        salaryPaise: 1200000,
        joiningDate: '2026-06-01',
        active: true,
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      employeeSupplies: {
        id: 'es-1',
        date: '2026-12-01',
        employeeId: 'emp-1',
        publicationId: 'pub-1',
        quantity: 42,
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      employeeReturns: {
        id: 'er-1',
        date: '2026-12-01',
        employeeId: 'emp-1',
        publicationId: 'pub-1',
        quantity: 3,
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      employeeSalesLogs: {
        id: 'esales-1',
        date: '2026-12-01',
        employeeId: 'emp-1',
        publicationId: 'pub-1',
        actualSalesPaise: 32000,
        note: 'Morning cash',
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      attendance: {
        id: 'att-1',
        date: '2026-12-01',
        employeeId: 'emp-1',
        status: 'present',
        note: 'On time',
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      salaryAdvances: {
        id: 'adv-1',
        date: '2026-12-01',
        employeeId: 'emp-1',
        amountPaise: 250000,
        note: 'Festival advance',
        createdAt: '2026-12-01T07:00:00Z',
        updatedAt: '2026-12-01T07:00:00Z',
        deletedAt: null,
        version: 1,
      },
      extras: {
        id: 'ext-1',
        name: 'Delivery fee',
        amountPaise: 5000,
        type: 'income',
        target: 'bill',
        frequency: 'monthly',
        date: '2026-12-31',
        partyId: 'party-1',
        active: true,
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      parties: makeParty({ assignedEmployeeId: 'emp-1', billingType: 'weekly' }) as unknown as Record<string, unknown>,
      commissionParties: {
        id: 'cp-1',
        name: 'Main Bus Stand Stall',
        phone: '9876543211',
        location: 'Bus Stand',
        commissionBps: 1000,
        openingBalancePaise: 15000,
        openingBalanceDate: '2026-12-01',
        defaultQty: { 'pub-1': 50 },
        active: true,
        notes: 'Bulk buyer',
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      partySupplies: {
        id: 'ps-1',
        date: '2026-12-01',
        partyId: 'cp-1',
        publicationId: 'pub-1',
        quantity: 50,
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      partyPayments: {
        id: 'ppay-1',
        date: '2026-12-01',
        partyId: 'cp-1',
        amountPaise: 40000,
        mode: 'upi',
        note: 'Bulk settlement',
        createdAt: '2026-12-01T09:00:00Z',
        updatedAt: '2026-12-01T09:00:00Z',
        deletedAt: null,
        version: 1,
      },
      returnLogs: {
        id: 'rlog-1',
        date: '2026-12-01',
        sourceType: 'party',
        sourceId: 'cp-1',
        publicationId: 'pub-1',
        quantity: 4,
        notes: 'Wet copies',
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      monthlyBills: {
        id: 'mbill-2026-12-party-1',
        monthISO: '2026-12',
        customerId: 'party-1',
        customerName: 'Raju Home',
        location: 'Thirunagar',
        billingType: 'monthly',
        assignedEmployeeId: 'emp-1',
        assignedEmployeeName: 'Rudramoorthy',
        daysInMonth: 31,
        items: [
          {
            publicationId: 'pub-1',
            publicationName: 'Dinathanthi',
            dailyQty: 1,
            daysInMonth: 31,
            unitRatePaise: 800,
            lineTotalPaise: 24800,
          },
        ],
        paperCostPaise: 800,
        paperTotalPaise: 24800,
        serviceChargePaise: 2000,
        currentMonthChargePaise: 26800,
        previousUnpaidCarryOverPaise: 10000,
        rolledOverFromBillId: 'mbill-2026-11-party-1',
        rolledOverFromMonth: '2026-11',
        totalAmountDuePaise: 36800,
        paidAmountPaise: 0,
        balanceDuePaise: 36800,
        status: 'PENDING',
        generatedAt: '2026-12-01T06:00:00Z',
        updatedAt: '2026-12-01T06:00:00Z',
        deletedAt: null,
        version: 1,
      },
      skippedDeliveries: {
        id: 'sk-1',
        date: '2026-12-05',
        partyId: 'party-1',
        publicationId: 'pub-1',
        note: 'Holiday',
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      purchases: makePurchase() as unknown as Record<string, unknown>,
      supplies: {
        id: 'sup-1',
        date: '2026-12-01',
        partyId: 'party-1',
        publicationId: 'pub-1',
        quantity: 2,
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      returns: {
        id: 'ret-1',
        date: '2026-12-01',
        partyId: 'party-1',
        publicationId: 'pub-1',
        quantity: 1,
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      payments: makePayment() as unknown as Record<string, unknown>,
      cashHeads: {
        id: 'head-1',
        nameTa: 'Bank Deposit',
        nameEn: 'Bank Deposit',
        category: 'bank',
        defaultType: 'expense',
        active: true,
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      cashEntries: {
        id: 'cb-1',
        date: '2026-12-01',
        type: 'expense',
        headId: 'head-1',
        description: 'SBI Deposit',
        amountPaise: 300000,
        linkedPaymentId: 'pay-1',
        isDemoSample: false,
        createdAt: '2026-12-01T09:00:00Z',
        updatedAt: '2026-12-01T09:00:00Z',
        deletedAt: null,
        version: 3,
      },
    };

    for (const table of SYNCABLE_COLLECTION_TABLES) {
      const sample = samples[table];
      const remote = toRemoteRow(table, sample, AGENCY_ID, `mut-${table}`);
      expect(remote.agency_id).toBe(AGENCY_ID);
      expect(remote.client_mutation_id).toBe(`mut-${table}`);
      expect(toRemoteTableName(table)).toMatch(/^[a-z_]+$/);

      const roundTripped = fromRemoteRow(table, remote);
      expect(roundTripped.id).toBe(sample.id);
      expect(roundTripped.agencyId).toBe(AGENCY_ID);
      expect(roundTripped.version).toBe(sample.version);
      expect(roundTripped.deletedAt).toBeNull();
      expect(roundTripped.syncStatus).toBe('synced');
      expect(roundTripped.clientMutationId).toBe(`mut-${table}`);
      if ('amountPaise' in sample) expect(roundTripped.amountPaise).toBe(sample.amountPaise);
      if ('purchaseRatePaise' in sample) expect(roundTripped.purchaseRatePaise).toBe(625);
      if ('ratePaise' in sample) expect(roundTripped.ratePaise).toBe(950);
    }

    // Specific field checks for key tables
    const partyRemote = toRemoteRow('parties', samples.parties, AGENCY_ID);
    expect(partyRemote.opening_balance_paise).toBe(12000);
    expect(partyRemote.assigned_employee_id).toBe('emp-1');

    const purchaseRemote = toRemoteRow('purchases', samples.purchases, AGENCY_ID);
    expect(purchaseRemote.supplied_override).toBe(70);
    expect(purchaseRemote.balance_override).toBe(5);

    const settingsRemote = toRemoteRow(
      'settings',
      createEmptyDatabase().settings as unknown as Record<string, unknown>,
      AGENCY_ID
    );
    expect(settingsRemote.id).toBe(AGENCY_ID);
    expect(settingsRemote.cash_book_opening_balance_paise).toBe(0);
    expect(fromRemoteRow('settings', settingsRemote).printerMode).toBe('a4');

    const auditRemote = toRemoteRow(
      'auditLogs',
      {
        id: 'aud-1',
        timestamp: '2026-12-01T10:00:00Z',
        screen: 'payments',
        action: 'create',
        entityType: 'payment',
        entityId: 'pay-1',
        summary: 'Recorded ₹500',
        actor: 'Owner',
        before: null,
        after: '{"amountPaise":50000}',
      },
      AGENCY_ID
    );
    expect(auditRemote.before_state).toBeNull();
    expect(auditRemote.after_state).toBe('{"amountPaise":50000}');
    expect(fromRemoteRow('auditLogs', auditRemote).entityId).toBe('pay-1');
  });
});
