-- ============================================================================
-- Schema v6 Upgrade Migration: Parties (Bulk Commission), Standalone Returns,
-- Employee Daily Sales Comparison, Monthly Customer Billing, Free-Text Cash Book
-- ============================================================================

-- 1. Extend existing tables cleanly
ALTER TABLE public.parties
  ADD COLUMN IF NOT EXISTS billing_type text NOT NULL DEFAULT 'monthly'
  CHECK (billing_type IN ('monthly', 'weekly', 'daily'));

ALTER TABLE public.cash_entries
  ALTER COLUMN head_id DROP NOT NULL;

ALTER TABLE public.cash_entries
  DROP CONSTRAINT IF EXISTS cash_entries_head_id_fkey;

ALTER TABLE public.cash_entries
  ADD COLUMN IF NOT EXISTS head_name text,
  ADD COLUMN IF NOT EXISTS entry_source text NOT NULL DEFAULT 'manual'
    CHECK (entry_source IN ('manual', 'purchase_sales', 'payment'));

-- 2. Employee Sales Logs (Actual handed-over vs Expected fixed daily sales)
CREATE TABLE IF NOT EXISTS public.employee_sales_logs (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  employee_id text NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  publication_id text NOT NULL REFERENCES public.publications(id) ON DELETE RESTRICT,
  actual_sales_paise bigint NOT NULL DEFAULT 0 CHECK (actual_sales_paise >= 0),
  pending_amount_paise bigint CHECK (pending_amount_paise IS NULL OR pending_amount_paise >= 0),
  note text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_employee_sales_logs_delta
  ON public.employee_sales_logs (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_sales_logs_natural
  ON public.employee_sales_logs (agency_id, date, employee_id, publication_id)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_employee_sales_logs_sync ON public.employee_sales_logs;
CREATE TRIGGER trg_employee_sales_logs_sync
  BEFORE INSERT OR UPDATE ON public.employee_sales_logs
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- 3. Commission Parties (Bulk buyers/agents - strictly NO salary fields)
CREATE TABLE IF NOT EXISTS public.commission_parties (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) > 0),
  phone text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  commission_bps integer NOT NULL DEFAULT 0 CHECK (commission_bps >= 0 AND commission_bps <= 10000),
  opening_balance_paise bigint NOT NULL DEFAULT 0,
  opening_balance_date date NOT NULL DEFAULT CURRENT_DATE,
  default_qty jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean NOT NULL DEFAULT true,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_commission_parties_delta
  ON public.commission_parties (agency_id, server_updated_at, id);

DROP TRIGGER IF EXISTS trg_commission_parties_sync ON public.commission_parties;
CREATE TRIGGER trg_commission_parties_sync
  BEFORE INSERT OR UPDATE ON public.commission_parties
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- 4. Party Bulk Supplies
CREATE TABLE IF NOT EXISTS public.party_supplies (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  party_id text NOT NULL REFERENCES public.commission_parties(id) ON DELETE RESTRICT,
  publication_id text NOT NULL REFERENCES public.publications(id) ON DELETE RESTRICT,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_party_supplies_delta
  ON public.party_supplies (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_party_supplies_natural
  ON public.party_supplies (agency_id, date, party_id, publication_id)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_party_supplies_sync ON public.party_supplies;
CREATE TRIGGER trg_party_supplies_sync
  BEFORE INSERT OR UPDATE ON public.party_supplies
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- 5. Party Payments
CREATE TABLE IF NOT EXISTS public.party_payments (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  party_id text NOT NULL REFERENCES public.commission_parties(id) ON DELETE RESTRICT,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  mode text NOT NULL CHECK (mode IN ('cash', 'upi', 'bank', 'cheque')),
  note text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_party_payments_delta
  ON public.party_payments (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_party_payments_idempotency
  ON public.party_payments (agency_id, client_mutation_id)
  WHERE client_mutation_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_party_payments_sync ON public.party_payments;
CREATE TRIGGER trg_party_payments_sync
  BEFORE INSERT OR UPDATE ON public.party_payments
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- 6. Standalone Returns Log (Employee or Party)
CREATE TABLE IF NOT EXISTS public.return_logs (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('employee', 'party')),
  source_id text NOT NULL,
  publication_id text NOT NULL REFERENCES public.publications(id) ON DELETE RESTRICT,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  notes text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_return_logs_delta
  ON public.return_logs (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_return_logs_natural
  ON public.return_logs (agency_id, date, source_type, source_id, publication_id)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_return_logs_sync ON public.return_logs;
CREATE TRIGGER trg_return_logs_sync
  BEFORE INSERT OR UPDATE ON public.return_logs
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- 7. Monthly Customer Bills (Manual generation + editable service charge + unpaid rollover)
CREATE TABLE IF NOT EXISTS public.monthly_bills (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  month_iso text NOT NULL CHECK (month_iso ~ '^\d{4}-\d{2}$'),
  customer_id text NOT NULL REFERENCES public.parties(id) ON DELETE RESTRICT,
  customer_name text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  billing_type text NOT NULL DEFAULT 'monthly' CHECK (billing_type IN ('monthly', 'weekly', 'daily')),
  assigned_employee_id text REFERENCES public.employees(id) ON DELETE SET NULL,
  assigned_employee_name text,
  days_in_month integer NOT NULL CHECK (days_in_month >= 28 AND days_in_month <= 31),
  items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  paper_cost_paise bigint NOT NULL DEFAULT 0 CHECK (paper_cost_paise >= 0),
  paper_total_paise bigint NOT NULL DEFAULT 0 CHECK (paper_total_paise >= 0),
  service_charge_paise bigint NOT NULL DEFAULT 0 CHECK (service_charge_paise >= 0),
  current_month_charge_paise bigint NOT NULL DEFAULT 0 CHECK (current_month_charge_paise >= 0),
  previous_unpaid_carry_over_paise bigint NOT NULL DEFAULT 0,
  rolled_over_from_bill_id text,
  rolled_over_from_month text,
  total_amount_due_paise bigint NOT NULL DEFAULT 0,
  paid_amount_paise bigint NOT NULL DEFAULT 0 CHECK (paid_amount_paise >= 0),
  balance_due_paise bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'ROLLED_OVER')),
  paid_at timestamptz,
  collected_by_employee_id text REFERENCES public.employees(id) ON DELETE SET NULL,
  generated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_monthly_bills_delta
  ON public.monthly_bills (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_monthly_bills_natural
  ON public.monthly_bills (agency_id, month_iso, customer_id)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_monthly_bills_sync ON public.monthly_bills;
CREATE TRIGGER trg_monthly_bills_sync
  BEFORE INSERT OR UPDATE ON public.monthly_bills
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS monthly_bill_id text REFERENCES public.monthly_bills(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS collected_by_employee_id text REFERENCES public.employees(id) ON DELETE SET NULL;

-- 8. Row Level Security & Grants for all v6 tables
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'employee_sales_logs',
    'commission_parties',
    'party_supplies',
    'party_payments',
    'return_logs',
    'monthly_bills'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO authenticated', tbl);
  END LOOP;
END $$;

-- Active members can read/insert/update operational v6 tables (Staff cannot delete commission_parties)
CREATE POLICY employee_sales_logs_select_member ON public.employee_sales_logs
  FOR SELECT TO authenticated USING (agency_id = (select private.current_agency_id()));
CREATE POLICY employee_sales_logs_insert_member ON public.employee_sales_logs
  FOR INSERT TO authenticated WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));
CREATE POLICY employee_sales_logs_update_member ON public.employee_sales_logs
  FOR UPDATE TO authenticated USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

CREATE POLICY commission_parties_select_member ON public.commission_parties
  FOR SELECT TO authenticated USING (agency_id = (select private.current_agency_id()));
CREATE POLICY commission_parties_insert_member ON public.commission_parties
  FOR INSERT TO authenticated WITH CHECK (
    agency_id = (select private.current_agency_id())
    AND ((select private.is_active_owner()) OR ((select private.current_role()) = 'staff' AND deleted_at IS NULL))
  );
CREATE POLICY commission_parties_update_owner ON public.commission_parties
  FOR UPDATE TO authenticated USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));
CREATE POLICY commission_parties_update_staff_no_delete ON public.commission_parties
  FOR UPDATE TO authenticated USING (
    agency_id = (select private.current_agency_id()) AND (select private.current_role()) = 'staff' AND deleted_at IS NULL
  )
  WITH CHECK (
    agency_id = (select private.current_agency_id()) AND (select private.current_role()) = 'staff' AND deleted_at IS NULL
  );

CREATE POLICY party_supplies_select_member ON public.party_supplies
  FOR SELECT TO authenticated USING (agency_id = (select private.current_agency_id()));
CREATE POLICY party_supplies_insert_member ON public.party_supplies
  FOR INSERT TO authenticated WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));
CREATE POLICY party_supplies_update_member ON public.party_supplies
  FOR UPDATE TO authenticated USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

CREATE POLICY party_payments_select_member ON public.party_payments
  FOR SELECT TO authenticated USING (agency_id = (select private.current_agency_id()));
CREATE POLICY party_payments_insert_member ON public.party_payments
  FOR INSERT TO authenticated WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));
CREATE POLICY party_payments_update_member ON public.party_payments
  FOR UPDATE TO authenticated USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

CREATE POLICY return_logs_select_member ON public.return_logs
  FOR SELECT TO authenticated USING (agency_id = (select private.current_agency_id()));
CREATE POLICY return_logs_insert_member ON public.return_logs
  FOR INSERT TO authenticated WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));
CREATE POLICY return_logs_update_member ON public.return_logs
  FOR UPDATE TO authenticated USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

CREATE POLICY monthly_bills_select_member ON public.monthly_bills
  FOR SELECT TO authenticated USING (agency_id = (select private.current_agency_id()));
CREATE POLICY monthly_bills_insert_member ON public.monthly_bills
  FOR INSERT TO authenticated WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));
CREATE POLICY monthly_bills_update_member ON public.monthly_bills
  FOR UPDATE TO authenticated USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));
