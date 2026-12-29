import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { SyncTransport, TransportError } from './syncEngine';

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey: string | null = null;

export interface SupabaseEnvConfig {
  url: string;
  key: string;
}

/**
 * Read optional Supabase configuration from Vite environment variables.
 * Prefers modern `VITE_SUPABASE_PUBLISHABLE_KEY`, falling back to legacy `VITE_SUPABASE_ANON_KEY`.
 * Returns `null` when unconfigured so the app stays 100% offline-only.
 */
export function getSupabaseConfig(): SupabaseEnvConfig | null {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
    const url = env.VITE_SUPABASE_URL?.trim() ?? '';
    const key =
      env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
      env.VITE_SUPABASE_ANON_KEY?.trim() ||
      '';
    if (!url || !key) return null;
    return { url, key };
  } catch {
    return null;
  }
}

export function isCloudSyncConfigured(): boolean {
  return getSupabaseConfig() !== null;
}

/** Lazily create the Supabase JS client. Returns `null` (zero network calls) when unset. */
export function getSupabaseClient(): SupabaseClient | null {
  const config = getSupabaseConfig();
  if (!config) return null;
  const configKey = `${config.url}|${config.key}`;
  if (cachedClient && cachedConfigKey === configKey) return cachedClient;

  cachedClient = createClient(config.url, config.key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  cachedConfigKey = configKey;
  return cachedClient;
}

function mapSupabaseError(err: { message?: string; code?: string; status?: number } | null): TransportError {
  const message = err?.message ?? 'Unknown Supabase error.';
  const code = err?.code;
  const status =
    typeof err?.status === 'number'
      ? err.status
      : code === '42501'
      ? 403
      : code === '23505'
      ? 409
      : code === '23514'
      ? 400
      : 0;
  return {
    ok: false,
    status,
    code,
    message,
    duplicateMutation:
      code === '23505' && /client_mutation_id|idempotency/i.test(message),
  };
}

/** Concrete `SyncTransport` backed by Supabase PostgREST & RPC (wired in Phase 9D). */
export function createSupabaseSyncTransport(
  client: SupabaseClient,
  agencyId: string
): SyncTransport {
  return {
    async fetchRow(remoteTable, id) {
      const { data, error } = await client
        .from(remoteTable)
        .select('*')
        .eq('agency_id', agencyId)
        .eq('id', id)
        .maybeSingle();
      if (error) return mapSupabaseError(error);
      return { ok: true, row: (data as Record<string, unknown> | null) ?? null };
    },

    async upsertRow(remoteTable, row, opts) {
      // Financial edits / soft-deletes use optimistic locking on `version`
      if (opts.isFinancialEdit) {
        const { data, error } = await client
          .from(remoteTable)
          .update(row)
          .eq('agency_id', agencyId)
          .eq('id', String(row.id))
          .eq('version', opts.baseVersion)
          .select()
          .maybeSingle();
        if (error) return mapSupabaseError(error);
        if (!data) {
          const cur = await client
            .from(remoteTable)
            .select('*')
            .eq('agency_id', agencyId)
            .eq('id', String(row.id))
            .maybeSingle();
          return {
            ok: false,
            status: 409,
            message: 'Financial record was updated on another device (version mismatch).',
            versionMismatch: true,
            serverRow: (cur.data as Record<string, unknown> | null) ?? null,
          };
        }
        return { ok: true, row: data as Record<string, unknown> };
      }

      // Financial inserts rely on server unique `(agency_id, client_mutation_id)` for idempotency
      if (opts.isFinancialInsert) {
        const { data, error } = await client.from(remoteTable).insert(row).select().single();
        if (error) return mapSupabaseError(error);
        return { ok: true, row: data as Record<string, unknown> };
      }

      const { data, error } = await client
        .from(remoteTable)
        .upsert(row, { onConflict: 'id' })
        .select()
        .single();
      if (error) return mapSupabaseError(error);
      return { ok: true, row: data as Record<string, unknown> };
    },

    async pullDelta(remoteTable, cursor, limit) {
      let query = client
        .from(remoteTable)
        .select('*')
        .eq('agency_id', agencyId)
        .order('server_updated_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(limit);

      if (cursor.lastPulledAt && cursor.lastPulledId) {
        query = query.or(
          `server_updated_at.gt.${cursor.lastPulledAt},and(server_updated_at.eq.${cursor.lastPulledAt},id.gt.${cursor.lastPulledId})`
        );
      } else if (cursor.lastPulledAt) {
        query = query.gt('server_updated_at', cursor.lastPulledAt);
      }

      const { data, error } = await query;
      if (error) return mapSupabaseError(error);
      return {
        ok: true,
        rows: (data ?? []) as Array<Record<string, unknown> & { id: string; server_updated_at: string }>,
      };
    },

    async fetchStaffEmployeeDirectory() {
      const { data, error } = await client.rpc('list_staff_employee_directory');
      if (error) return mapSupabaseError(error);
      return {
        ok: true,
        rows: (data ?? []) as Array<{
          id: string;
          name: string;
          role: string;
          area: string;
          is_active: boolean;
        }>,
      };
    },

    async fetchAgencyHeader() {
      const { data, error } = await client
        .from('agencies')
        .select('id, name, owner_name, phone, address')
        .eq('id', agencyId)
        .maybeSingle();
      if (error) return mapSupabaseError(error);
      return {
        ok: true,
        row: (data as {
          id: string;
          name: string;
          owner_name: string;
          phone: string;
          address: string;
        } | null) ?? null,
      };
    },
  };
}
