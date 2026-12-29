-- ============================================================================
-- Phase 9B: Newspaper Ledger — Supabase PostgreSQL Schema (Schema v5 parity)
-- Run with Supabase CLI (`supabase db push`) or in the Supabase SQL Editor.
-- All money columns are BIGINT integer paise (₹1 = 100 paise).
-- All percentages are INTEGER basis points (10% = 1000 bps).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Private internal schema (NOT exposed by PostgREST) for RLS/trigger helpers
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;

-- ----------------------------------------------------------------------------
-- Trigger helpers (server-managed timestamps, version increments, invariants)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.apply_sync_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.server_updated_at := clock_timestamp();
    NEW.updated_at := COALESCE(NEW.updated_at, clock_timestamp());
    NEW.version := COALESCE(NEW.version, 1);
    RETURN NEW;
  END IF;

  -- Prevent tampering with immutable identity/tenancy keys
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Primary key id cannot be changed' USING ERRCODE = '22023';
  END IF;
  IF NEW.agency_id IS DISTINCT FROM OLD.agency_id THEN
    RAISE EXCEPTION 'agency_id cannot be changed' USING ERRCODE = '42501';
  END IF;

  NEW.server_updated_at := clock_timestamp();
  NEW.updated_at := COALESCE(NEW.updated_at, clock_timestamp());
  NEW.version := OLD.version + 1;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- Core tenancy & user profiles
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agencies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) > 0),
  owner_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

DROP TRIGGER IF EXISTS trg_agencies_touch ON public.agencies;
CREATE TRIGGER trg_agencies_touch
  BEFORE UPDATE ON public.agencies
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('owner', 'staff')),
  agent_name text NOT NULL CHECK (char_length(btrim(agent_name)) > 0),
  username text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_profiles_agency_id ON public.profiles (agency_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_agency_username
  ON public.profiles (agency_id, lower(btrim(username)))
  WHERE btrim(username) <> '';

DROP TRIGGER IF EXISTS trg_profiles_touch ON public.profiles;
CREATE TRIGGER trg_profiles_touch
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

-- ----------------------------------------------------------------------------
-- Agency settings (1 row per agency; Owner-only R/W)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.settings (
  id text PRIMARY KEY, -- matches agency_id::text for uniform sync model
  agency_id uuid NOT NULL UNIQUE REFERENCES public.agencies(id) ON DELETE CASCADE,
  agency_name_ta text NOT NULL DEFAULT '',
  agency_name_en text NOT NULL DEFAULT '',
  owner_name text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  platform_target text NOT NULL DEFAULT 'web_pwa'
    CHECK (platform_target IN ('web_pwa', 'windows_desktop', 'android')),
  billing_cycle text NOT NULL DEFAULT 'monthly'
    CHECK (billing_cycle IN ('daily', 'weekly', 'monthly')),
  return_mode text NOT NULL DEFAULT 'credit_and_restock'
    CHECK (return_mode IN ('credit_and_restock', 'credit_only', 'restock_only')),
  return_credit_basis text NOT NULL DEFAULT 'net_after_commission'
    CHECK (return_credit_basis IN ('net_after_commission', 'gross_rate')),
  commission_scope text NOT NULL DEFAULT 'per_party'
    CHECK (commission_scope IN ('per_party', 'per_party_publication')),
  include_home_in_stock boolean NOT NULL DEFAULT true,
  bill_individual_house_customers boolean NOT NULL DEFAULT false,
  deduct_absence_from_salary boolean NOT NULL DEFAULT false,
  backup_reminder_days integer NOT NULL DEFAULT 7 CHECK (backup_reminder_days BETWEEN 1 AND 90),
  printer_mode text NOT NULL DEFAULT 'a4' CHECK (printer_mode IN ('a4', 'thermal80')),
  cash_book_opening_balance_paise bigint NOT NULL DEFAULT 0,
  cash_book_second_page_confirmed boolean NOT NULL DEFAULT true,
  sunday_rate_confirmed boolean NOT NULL DEFAULT true,
  users_count integer NOT NULL DEFAULT 1 CHECK (users_count >= 1),
  pcs_count integer NOT NULL DEFAULT 1 CHECK (pcs_count >= 1),
  text_scale text NOT NULL DEFAULT 'normal' CHECK (text_scale IN ('normal', 'large', 'xlarge')),
  auto_backup_enabled boolean NOT NULL DEFAULT true,
  last_auto_backup_date date,
  last_manual_backup_date timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_settings_delta
  ON public.settings (agency_id, server_updated_at, id);

DROP TRIGGER IF EXISTS trg_settings_sync ON public.settings;
CREATE TRIGGER trg_settings_sync
  BEFORE INSERT OR UPDATE ON public.settings
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 1. publications (Newspapers)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.publications (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  name_ta text NOT NULL DEFAULT '',
  name_en text NOT NULL DEFAULT '',
  short_name text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  rate_confirmed boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text,
  CHECK (char_length(btrim(name_en)) > 0 OR char_length(btrim(name_ta)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_publications_delta
  ON public.publications (agency_id, server_updated_at, id);

DROP TRIGGER IF EXISTS trg_publications_sync ON public.publications;
CREATE TRIGGER trg_publications_sync
  BEFORE INSERT OR UPDATE ON public.publications
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 2. rate_rules (Dated buying & selling rates, optional weekday override)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rate_rules (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  publication_id text NOT NULL REFERENCES public.publications(id) ON DELETE CASCADE,
  effective_from date NOT NULL,
  weekday smallint CHECK (weekday IS NULL OR weekday BETWEEN 0 AND 6),
  label text,
  purchase_rate_paise bigint NOT NULL DEFAULT 0 CHECK (purchase_rate_paise >= 0),
  rate_paise bigint NOT NULL DEFAULT 0 CHECK (rate_paise >= 0),
  is_confirmed boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_rate_rules_delta
  ON public.rate_rules (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_rate_rules_natural
  ON public.rate_rules (agency_id, publication_id, effective_from, COALESCE(weekday, -1))
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_rate_rules_sync ON public.rate_rules;
CREATE TRIGGER trg_rate_rules_sync
  BEFORE INSERT OR UPDATE ON public.rate_rules
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 3. employees (Owner-only direct access; Staff reads safe directory RPC)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employees (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) > 0),
  phone text NOT NULL DEFAULT '',
  role text NOT NULL CHECK (role IN ('delivery', 'collection', 'office')),
  area text NOT NULL DEFAULT '',
  salary_type text NOT NULL CHECK (salary_type IN ('monthly', 'daily')),
  salary_paise bigint NOT NULL DEFAULT 0 CHECK (salary_paise >= 0),
  joining_date date NOT NULL,
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_employees_delta
  ON public.employees (agency_id, server_updated_at, id);

DROP TRIGGER IF EXISTS trg_employees_sync ON public.employees;
CREATE TRIGGER trg_employees_sync
  BEFORE INSERT OR UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 4. employee_supplies (Phase 4 Employee Supply Sheet)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_supplies (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  employee_id text NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  publication_id text NOT NULL REFERENCES public.publications(id) ON DELETE RESTRICT,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_employee_supplies_delta
  ON public.employee_supplies (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_supplies_natural
  ON public.employee_supplies (agency_id, date, employee_id, publication_id)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_employee_supplies_sync ON public.employee_supplies;
CREATE TRIGGER trg_employee_supplies_sync
  BEFORE INSERT OR UPDATE ON public.employee_supplies
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 5. employee_returns (Phase 4 Employee Supply Sheet returns)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_returns (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  employee_id text NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  publication_id text NOT NULL REFERENCES public.publications(id) ON DELETE RESTRICT,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_employee_returns_delta
  ON public.employee_returns (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_returns_natural
  ON public.employee_returns (agency_id, date, employee_id, publication_id)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_employee_returns_sync ON public.employee_returns;
CREATE TRIGGER trg_employee_returns_sync
  BEFORE INSERT OR UPDATE ON public.employee_returns
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- Cross-table integrity: employee_returns.quantity <= employee_supplies.quantity
CREATE OR REPLACE FUNCTION private.check_employee_return_lte_supply()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_supplied integer;
BEGIN
  IF NEW.deleted_at IS NOT NULL OR NEW.quantity = 0 THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(es.quantity, 0)
    INTO v_supplied
    FROM public.employee_supplies es
   WHERE es.agency_id = NEW.agency_id
     AND es.date = NEW.date
     AND es.employee_id = NEW.employee_id
     AND es.publication_id = NEW.publication_id
     AND es.deleted_at IS NULL
   LIMIT 1;

  IF NEW.quantity > COALESCE(v_supplied, 0) THEN
    RAISE EXCEPTION 'Return (%) cannot exceed Supplied (%) for employee % / publication % on %',
      NEW.quantity, COALESCE(v_supplied, 0), NEW.employee_id, NEW.publication_id, NEW.date
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_employee_return ON public.employee_returns;
CREATE TRIGGER trg_check_employee_return
  BEFORE INSERT OR UPDATE ON public.employee_returns
  FOR EACH ROW EXECUTE FUNCTION private.check_employee_return_lte_supply();

-- Reverse guard: disallow lowering/soft-deleting employee_supplies below active return qty
CREATE OR REPLACE FUNCTION private.check_employee_supply_gte_return()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_returned integer;
  v_effective_supply integer;
BEGIN
  v_effective_supply := CASE WHEN NEW.deleted_at IS NOT NULL THEN 0 ELSE NEW.quantity END;

  SELECT COALESCE(er.quantity, 0)
    INTO v_returned
    FROM public.employee_returns er
   WHERE er.agency_id = NEW.agency_id
     AND er.date = NEW.date
     AND er.employee_id = NEW.employee_id
     AND er.publication_id = NEW.publication_id
     AND er.deleted_at IS NULL
   LIMIT 1;

  IF COALESCE(v_returned, 0) > v_effective_supply THEN
    RAISE EXCEPTION 'Supplied (%) cannot be less than Return (%) for employee % / publication % on %',
      v_effective_supply, COALESCE(v_returned, 0), NEW.employee_id, NEW.publication_id, NEW.date
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_employee_supply ON public.employee_supplies;
CREATE TRIGGER trg_check_employee_supply
  BEFORE UPDATE ON public.employee_supplies
  FOR EACH ROW EXECUTE FUNCTION private.check_employee_supply_gte_return();

-- ----------------------------------------------------------------------------
-- 6. attendance (Owner-only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  employee_id text NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('present', 'absent')),
  note text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_attendance_delta
  ON public.attendance (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_natural
  ON public.attendance (agency_id, date, employee_id)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_attendance_sync ON public.attendance;
CREATE TRIGGER trg_attendance_sync
  BEFORE INSERT OR UPDATE ON public.attendance
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 7. salary_advances (Owner-only; idempotency key on client_mutation_id)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.salary_advances (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  employee_id text NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  note text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_salary_advances_delta
  ON public.salary_advances (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_salary_advances_idempotency
  ON public.salary_advances (agency_id, client_mutation_id)
  WHERE client_mutation_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_salary_advances_sync ON public.salary_advances;
CREATE TRIGGER trg_salary_advances_sync
  BEFORE INSERT OR UPDATE ON public.salary_advances
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 8. parties (Customers — Owner R/W/Soft-Delete; Staff R/Insert/Update only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.parties (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  name_ta text NOT NULL DEFAULT '',
  name_en text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  area text NOT NULL DEFAULT '',
  assigned_employee_id text REFERENCES public.employees(id) ON DELETE SET NULL,
  is_home boolean NOT NULL DEFAULT false,
  is_individual_house boolean NOT NULL DEFAULT true,
  commission_bps integer NOT NULL DEFAULT 0 CHECK (commission_bps BETWEEN 0 AND 10000),
  publication_commission_bps jsonb NOT NULL DEFAULT '{}'::jsonb,
  opening_balance_paise bigint NOT NULL DEFAULT 0,
  opening_balance_date date NOT NULL,
  default_qty jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  is_demo_sample boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text,
  CHECK (char_length(btrim(name_en)) > 0 OR char_length(btrim(name_ta)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_parties_delta
  ON public.parties (agency_id, server_updated_at, id);
CREATE INDEX IF NOT EXISTS idx_parties_agency_area
  ON public.parties (agency_id, lower(btrim(area)))
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_parties_sync ON public.parties;
CREATE TRIGGER trg_parties_sync
  BEFORE INSERT OR UPDATE ON public.parties
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 9. extras (One-time & monthly charges/expenses; idempotent)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.extras (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) > 0),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  type text NOT NULL CHECK (type IN ('income', 'expense')),
  target text NOT NULL CHECK (target IN ('bill', 'cashbook')),
  frequency text NOT NULL CHECK (frequency IN ('one_time', 'monthly')),
  date date NOT NULL,
  party_id text REFERENCES public.parties(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_extras_delta
  ON public.extras (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_extras_idempotency
  ON public.extras (agency_id, client_mutation_id)
  WHERE client_mutation_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_extras_sync ON public.extras;
CREATE TRIGGER trg_extras_sync
  BEFORE INSERT OR UPDATE ON public.extras
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 10. skipped_deliveries (Both customer×day and customer×paper×day skips)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.skipped_deliveries (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  party_id text NOT NULL REFERENCES public.parties(id) ON DELETE CASCADE,
  publication_id text REFERENCES public.publications(id) ON DELETE CASCADE,
  note text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_skipped_deliveries_delta
  ON public.skipped_deliveries (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_skipped_deliveries_natural
  ON public.skipped_deliveries (agency_id, date, party_id, COALESCE(publication_id, ''))
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_skipped_deliveries_sync ON public.skipped_deliveries;
CREATE TRIGGER trg_skipped_deliveries_sync
  BEFORE INSERT OR UPDATE ON public.skipped_deliveries
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 11. purchases (Phase 3 tally: Received = Supplied + Sales + Balance)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchases (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  publication_id text NOT NULL REFERENCES public.publications(id) ON DELETE RESTRICT,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  supplied_override integer CHECK (supplied_override IS NULL OR supplied_override >= 0),
  balance_override integer CHECK (balance_override IS NULL OR balance_override >= 0),
  note text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text,
  CONSTRAINT chk_purchases_tally_override CHECK (
    CASE
      WHEN supplied_override IS NOT NULL
        THEN (supplied_override + COALESCE(balance_override, 0)) <= quantity
      ELSE COALESCE(balance_override, 0) <= quantity
    END
  )
);

CREATE INDEX IF NOT EXISTS idx_purchases_delta
  ON public.purchases (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_purchases_natural
  ON public.purchases (agency_id, date, publication_id)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_purchases_sync ON public.purchases;
CREATE TRIGGER trg_purchases_sync
  BEFORE INSERT OR UPDATE ON public.purchases
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 12 & 13. Legacy customer supplies & returns (preserved for historical bills)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.supplies (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  party_id text NOT NULL REFERENCES public.parties(id) ON DELETE RESTRICT,
  publication_id text NOT NULL REFERENCES public.publications(id) ON DELETE RESTRICT,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_supplies_delta
  ON public.supplies (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_supplies_natural
  ON public.supplies (agency_id, date, party_id, publication_id)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_supplies_sync ON public.supplies;
CREATE TRIGGER trg_supplies_sync
  BEFORE INSERT OR UPDATE ON public.supplies
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

CREATE TABLE IF NOT EXISTS public.returns (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  party_id text NOT NULL REFERENCES public.parties(id) ON DELETE RESTRICT,
  publication_id text NOT NULL REFERENCES public.publications(id) ON DELETE RESTRICT,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_returns_delta
  ON public.returns (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_returns_natural
  ON public.returns (agency_id, date, party_id, publication_id)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_returns_sync ON public.returns;
CREATE TRIGGER trg_returns_sync
  BEFORE INSERT OR UPDATE ON public.returns
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 14. payments (Customer collections; idempotency prevents duplicate retries)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  party_id text NOT NULL REFERENCES public.parties(id) ON DELETE RESTRICT,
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

CREATE INDEX IF NOT EXISTS idx_payments_delta
  ON public.payments (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_idempotency
  ON public.payments (agency_id, client_mutation_id)
  WHERE client_mutation_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_payments_sync ON public.payments;
CREATE TRIGGER trg_payments_sync
  BEFORE INSERT OR UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 15. cash_heads
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cash_heads (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  name_ta text NOT NULL DEFAULT '',
  name_en text NOT NULL DEFAULT '',
  category text NOT NULL CHECK (
    category IN ('bank', 'hand_loan', 'person', 'place', 'collection', 'expense', 'other')
  ),
  default_type text NOT NULL CHECK (default_type IN ('income', 'expense')),
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text,
  CHECK (char_length(btrim(name_en)) > 0 OR char_length(btrim(name_ta)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_cash_heads_delta
  ON public.cash_heads (agency_id, server_updated_at, id);

DROP TRIGGER IF EXISTS trg_cash_heads_sync ON public.cash_heads;
CREATE TRIGGER trg_cash_heads_sync
  BEFORE INSERT OR UPDATE ON public.cash_heads
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 16. cash_entries (Idempotency prevents double-counting on network retry)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cash_entries (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  date date NOT NULL,
  type text NOT NULL CHECK (type IN ('income', 'expense')),
  head_id text NOT NULL REFERENCES public.cash_heads(id) ON DELETE RESTRICT,
  description text NOT NULL DEFAULT '',
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  linked_payment_id text REFERENCES public.payments(id) ON DELETE SET NULL,
  is_demo_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_mutation_id text
);

CREATE INDEX IF NOT EXISTS idx_cash_entries_delta
  ON public.cash_entries (agency_id, server_updated_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cash_entries_idempotency
  ON public.cash_entries (agency_id, client_mutation_id)
  WHERE client_mutation_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_cash_entries_sync ON public.cash_entries;
CREATE TRIGGER trg_cash_entries_sync
  BEFORE INSERT OR UPDATE ON public.cash_entries
  FOR EACH ROW EXECUTE FUNCTION private.apply_sync_columns();

-- ----------------------------------------------------------------------------
-- 17. audit_logs (Append-only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id text PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor text NOT NULL DEFAULT '',
  timestamp timestamptz NOT NULL DEFAULT clock_timestamp(),
  screen text NOT NULL,
  action text NOT NULL CHECK (
    action IN ('create', 'update', 'delete', 'unlock', 'backup', 'restore', 'settings', 'login', 'logout')
  ),
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  summary text NOT NULL,
  before_state text,
  after_state text,
  server_updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_delta
  ON public.audit_logs (agency_id, server_updated_at, id);

-- ----------------------------------------------------------------------------
-- Atomic Owner Sign-Up RPC (never trusts client-supplied agency_id or role)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_agency_and_owner(
  p_agency_name text,
  p_owner_name text,
  p_phone text DEFAULT '',
  p_address text DEFAULT '',
  p_username text DEFAULT ''
)
RETURNS TABLE (agency_id uuid, profile_id uuid, role text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_agency_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF char_length(btrim(COALESCE(p_agency_name, ''))) = 0 THEN
    RAISE EXCEPTION 'Agency name is required' USING ERRCODE = '22023';
  END IF;

  IF char_length(btrim(COALESCE(p_owner_name, ''))) = 0 THEN
    RAISE EXCEPTION 'Owner name is required' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_uid) THEN
    RAISE EXCEPTION 'Profile already exists for this user' USING ERRCODE = '23505';
  END IF;

  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = v_uid;

  INSERT INTO public.agencies (name, owner_name, phone, address)
  VALUES (btrim(p_agency_name), btrim(p_owner_name), btrim(COALESCE(p_phone, '')), btrim(COALESCE(p_address, '')))
  RETURNING id INTO v_agency_id;

  INSERT INTO public.settings (
    id, agency_id, agency_name_ta, agency_name_en, owner_name, phone, address
  ) VALUES (
    v_agency_id::text, v_agency_id, btrim(p_agency_name), btrim(p_agency_name),
    btrim(p_owner_name), btrim(COALESCE(p_phone, '')), btrim(COALESCE(p_address, ''))
  );

  INSERT INTO public.profiles (
    id, agency_id, role, agent_name, username, email, phone, address, is_active
  ) VALUES (
    v_uid, v_agency_id, 'owner', btrim(p_owner_name),
    lower(btrim(COALESCE(p_username, ''))),
    COALESCE(v_email, ''),
    btrim(COALESCE(p_phone, '')),
    btrim(COALESCE(p_address, '')),
    true
  );

  -- Mirror tenancy/role into server-only app_metadata (never user_metadata)
  UPDATE auth.users
     SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) ||
       jsonb_build_object('agency_id', v_agency_id::text, 'role', 'owner')
   WHERE id = v_uid;

  RETURN QUERY SELECT v_agency_id, v_uid, 'owner'::text;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_agency_and_owner(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_agency_and_owner(text, text, text, text, text) TO authenticated;
