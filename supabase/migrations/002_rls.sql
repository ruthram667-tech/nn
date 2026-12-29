-- ============================================================================
-- Phase 9B: Newspaper Ledger — Row Level Security & Least-Privilege Grants
-- Enforces strict agency_id isolation and the exact Phase 7 Staff matrix.
-- Tenancy/role are read strictly from public.profiles (never user_metadata).
-- ============================================================================

-- Allow authenticated sessions to invoke private helper predicates from RLS policies
-- (private schema is NOT exposed in PostgREST api schemas).
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.current_agency_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.agency_id
    FROM public.profiles p
   WHERE p.id = auth.uid()
     AND p.is_active = true
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.role
    FROM public.profiles p
   WHERE p.id = auth.uid()
     AND p.is_active = true
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.is_active_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.role = 'owner'
       AND p.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION private.is_active_member()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.is_active = true
  );
$$;

REVOKE EXECUTE ON FUNCTION private.current_agency_id() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION private.current_role() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION private.is_active_owner() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION private.is_active_member() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.current_agency_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_role() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_active_owner() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_active_member() TO authenticated;

-- ----------------------------------------------------------------------------
-- Safe minimal employee directory RPC for Staff (NO phone/salary/advances leaked)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_staff_employee_directory()
RETURNS TABLE (id text, name text, role text, area text, is_active boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_agency_id uuid := private.current_agency_id();
BEGIN
  IF v_agency_id IS NULL THEN
    RAISE EXCEPTION 'Active agency profile required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT e.id, e.name, e.role, e.area, e.active
      FROM public.employees e
     WHERE e.agency_id = v_agency_id
       AND e.deleted_at IS NULL
     ORDER BY e.active DESC, e.name ASC, e.id ASC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.list_staff_employee_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_staff_employee_directory() TO authenticated;

-- ----------------------------------------------------------------------------
-- Lock down ALL privileges first, then grant exact minimum per table
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.agencies FROM anon, authenticated;
REVOKE ALL ON TABLE public.profiles FROM anon, authenticated;
REVOKE ALL ON TABLE public.settings FROM anon, authenticated;
REVOKE ALL ON TABLE public.publications FROM anon, authenticated;
REVOKE ALL ON TABLE public.rate_rules FROM anon, authenticated;
REVOKE ALL ON TABLE public.employees FROM anon, authenticated;
REVOKE ALL ON TABLE public.employee_supplies FROM anon, authenticated;
REVOKE ALL ON TABLE public.employee_returns FROM anon, authenticated;
REVOKE ALL ON TABLE public.attendance FROM anon, authenticated;
REVOKE ALL ON TABLE public.salary_advances FROM anon, authenticated;
REVOKE ALL ON TABLE public.parties FROM anon, authenticated;
REVOKE ALL ON TABLE public.extras FROM anon, authenticated;
REVOKE ALL ON TABLE public.skipped_deliveries FROM anon, authenticated;
REVOKE ALL ON TABLE public.purchases FROM anon, authenticated;
REVOKE ALL ON TABLE public.supplies FROM anon, authenticated;
REVOKE ALL ON TABLE public.returns FROM anon, authenticated;
REVOKE ALL ON TABLE public.payments FROM anon, authenticated;
REVOKE ALL ON TABLE public.cash_heads FROM anon, authenticated;
REVOKE ALL ON TABLE public.cash_entries FROM anon, authenticated;
REVOKE ALL ON TABLE public.audit_logs FROM anon, authenticated;

-- Enable RLS on EVERY exposed table
ALTER TABLE public.agencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_supplies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salary_advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skipped_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Soft-delete model: no hard DELETE granted to clients on synced ledger tables.
GRANT SELECT, UPDATE ON TABLE public.agencies TO authenticated;
GRANT SELECT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.settings TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.publications TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.rate_rules TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.employees TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.employee_supplies TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.employee_returns TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.attendance TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.salary_advances TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.parties TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.extras TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.skipped_deliveries TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.purchases TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.supplies TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.returns TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.payments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.cash_heads TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.cash_entries TO authenticated;
GRANT SELECT, INSERT ON TABLE public.audit_logs TO authenticated;

-- ============================================================================
-- agencies (Owner R/W own agency; Staff read own agency header only)
-- ============================================================================
DROP POLICY IF EXISTS agencies_select_member ON public.agencies;
CREATE POLICY agencies_select_member ON public.agencies
  FOR SELECT TO authenticated
  USING (id = (select private.current_agency_id()));

DROP POLICY IF EXISTS agencies_update_owner ON public.agencies;
CREATE POLICY agencies_update_owner ON public.agencies
  FOR UPDATE TO authenticated
  USING (id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (id = (select private.current_agency_id()) AND (select private.is_active_owner()));

-- ============================================================================
-- profiles (Owner R/W own agency; Staff read own profile only, NO writes)
-- Note: Staff creation happens solely via create-staff-user Edge Function.
-- ============================================================================
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT TO authenticated
  USING (
    (id = (select auth.uid()) AND is_active = true)
    OR (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  );

DROP POLICY IF EXISTS profiles_update_owner ON public.profiles;
CREATE POLICY profiles_update_owner ON public.profiles
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

-- ============================================================================
-- settings (Owner full R/W; Staff blocked)
-- ============================================================================
DROP POLICY IF EXISTS settings_select_owner ON public.settings;
CREATE POLICY settings_select_owner ON public.settings
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS settings_insert_owner ON public.settings;
CREATE POLICY settings_insert_owner ON public.settings
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS settings_update_owner ON public.settings;
CREATE POLICY settings_update_owner ON public.settings
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

-- ============================================================================
-- publications, rate_rules, extras (Owner full R/W; Staff read-only)
-- ============================================================================
DROP POLICY IF EXISTS publications_select_member ON public.publications;
CREATE POLICY publications_select_member ON public.publications
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS publications_insert_owner ON public.publications;
CREATE POLICY publications_insert_owner ON public.publications
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS publications_update_owner ON public.publications;
CREATE POLICY publications_update_owner ON public.publications
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS rate_rules_select_member ON public.rate_rules;
CREATE POLICY rate_rules_select_member ON public.rate_rules
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS rate_rules_insert_owner ON public.rate_rules;
CREATE POLICY rate_rules_insert_owner ON public.rate_rules
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS rate_rules_update_owner ON public.rate_rules;
CREATE POLICY rate_rules_update_owner ON public.rate_rules
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS extras_select_member ON public.extras;
CREATE POLICY extras_select_member ON public.extras
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS extras_insert_owner ON public.extras;
CREATE POLICY extras_insert_owner ON public.extras
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS extras_update_owner ON public.extras;
CREATE POLICY extras_update_owner ON public.extras
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

-- ============================================================================
-- employees, attendance, salary_advances (Owner ONLY; Staff uses safe RPC)
-- ============================================================================
DROP POLICY IF EXISTS employees_owner_select ON public.employees;
CREATE POLICY employees_owner_select ON public.employees
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS employees_owner_insert ON public.employees;
CREATE POLICY employees_owner_insert ON public.employees
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS employees_owner_update ON public.employees;
CREATE POLICY employees_owner_update ON public.employees
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS attendance_owner_select ON public.attendance;
CREATE POLICY attendance_owner_select ON public.attendance
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS attendance_owner_insert ON public.attendance;
CREATE POLICY attendance_owner_insert ON public.attendance
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS attendance_owner_update ON public.attendance;
CREATE POLICY attendance_owner_update ON public.attendance
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS salary_advances_owner_select ON public.salary_advances;
CREATE POLICY salary_advances_owner_select ON public.salary_advances
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS salary_advances_owner_insert ON public.salary_advances;
CREATE POLICY salary_advances_owner_insert ON public.salary_advances
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS salary_advances_owner_update ON public.salary_advances;
CREATE POLICY salary_advances_owner_update ON public.salary_advances
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

-- ============================================================================
-- parties (Customers: Owner R/Insert/Update/Soft-Delete; Staff NO delete/soft-delete!)
-- ============================================================================
DROP POLICY IF EXISTS parties_select_member ON public.parties;
CREATE POLICY parties_select_member ON public.parties
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS parties_insert_member ON public.parties;
CREATE POLICY parties_insert_member ON public.parties
  FOR INSERT TO authenticated
  WITH CHECK (
    agency_id = (select private.current_agency_id())
    AND (
      (select private.is_active_owner())
      OR ((select private.current_role()) = 'staff' AND deleted_at IS NULL)
    )
  );

DROP POLICY IF EXISTS parties_update_owner ON public.parties;
CREATE POLICY parties_update_owner ON public.parties
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS parties_update_staff_no_soft_delete ON public.parties;
CREATE POLICY parties_update_staff_no_soft_delete ON public.parties
  FOR UPDATE TO authenticated
  USING (
    agency_id = (select private.current_agency_id())
    AND (select private.current_role()) = 'staff'
    AND deleted_at IS NULL
  )
  WITH CHECK (
    agency_id = (select private.current_agency_id())
    AND (select private.current_role()) = 'staff'
    AND deleted_at IS NULL
  );

-- ============================================================================
-- Operational & financial tables: Owner + Staff R/Insert/Update (no hard DELETE)
-- ============================================================================
-- purchases
DROP POLICY IF EXISTS purchases_select_member ON public.purchases;
CREATE POLICY purchases_select_member ON public.purchases
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS purchases_insert_member ON public.purchases;
CREATE POLICY purchases_insert_member ON public.purchases
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

DROP POLICY IF EXISTS purchases_update_member ON public.purchases;
CREATE POLICY purchases_update_member ON public.purchases
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

-- employee_supplies
DROP POLICY IF EXISTS employee_supplies_select_member ON public.employee_supplies;
CREATE POLICY employee_supplies_select_member ON public.employee_supplies
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS employee_supplies_insert_member ON public.employee_supplies;
CREATE POLICY employee_supplies_insert_member ON public.employee_supplies
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

DROP POLICY IF EXISTS employee_supplies_update_member ON public.employee_supplies;
CREATE POLICY employee_supplies_update_member ON public.employee_supplies
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

-- employee_returns
DROP POLICY IF EXISTS employee_returns_select_member ON public.employee_returns;
CREATE POLICY employee_returns_select_member ON public.employee_returns
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS employee_returns_insert_member ON public.employee_returns;
CREATE POLICY employee_returns_insert_member ON public.employee_returns
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

DROP POLICY IF EXISTS employee_returns_update_member ON public.employee_returns;
CREATE POLICY employee_returns_update_member ON public.employee_returns
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

-- skipped_deliveries
DROP POLICY IF EXISTS skipped_deliveries_select_member ON public.skipped_deliveries;
CREATE POLICY skipped_deliveries_select_member ON public.skipped_deliveries
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS skipped_deliveries_insert_member ON public.skipped_deliveries;
CREATE POLICY skipped_deliveries_insert_member ON public.skipped_deliveries
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

DROP POLICY IF EXISTS skipped_deliveries_update_member ON public.skipped_deliveries;
CREATE POLICY skipped_deliveries_update_member ON public.skipped_deliveries
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

-- payments
DROP POLICY IF EXISTS payments_select_member ON public.payments;
CREATE POLICY payments_select_member ON public.payments
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS payments_insert_member ON public.payments;
CREATE POLICY payments_insert_member ON public.payments
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

DROP POLICY IF EXISTS payments_update_member ON public.payments;
CREATE POLICY payments_update_member ON public.payments
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

-- cash_heads
DROP POLICY IF EXISTS cash_heads_select_member ON public.cash_heads;
CREATE POLICY cash_heads_select_member ON public.cash_heads
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS cash_heads_insert_member ON public.cash_heads;
CREATE POLICY cash_heads_insert_member ON public.cash_heads
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

DROP POLICY IF EXISTS cash_heads_update_member ON public.cash_heads;
CREATE POLICY cash_heads_update_member ON public.cash_heads
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

-- cash_entries
DROP POLICY IF EXISTS cash_entries_select_member ON public.cash_entries;
CREATE POLICY cash_entries_select_member ON public.cash_entries
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS cash_entries_insert_member ON public.cash_entries;
CREATE POLICY cash_entries_insert_member ON public.cash_entries
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

DROP POLICY IF EXISTS cash_entries_update_member ON public.cash_entries;
CREATE POLICY cash_entries_update_member ON public.cash_entries
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_member()));

-- legacy supplies & returns (Owner-only write; members can read historical balances)
DROP POLICY IF EXISTS supplies_select_member ON public.supplies;
CREATE POLICY supplies_select_member ON public.supplies
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS supplies_insert_owner ON public.supplies;
CREATE POLICY supplies_insert_owner ON public.supplies
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS supplies_update_owner ON public.supplies;
CREATE POLICY supplies_update_owner ON public.supplies
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS returns_select_member ON public.returns;
CREATE POLICY returns_select_member ON public.returns
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()));

DROP POLICY IF EXISTS returns_insert_owner ON public.returns;
CREATE POLICY returns_insert_owner ON public.returns
  FOR INSERT TO authenticated
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS returns_update_owner ON public.returns;
CREATE POLICY returns_update_owner ON public.returns
  FOR UPDATE TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()))
  WITH CHECK (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

-- ============================================================================
-- audit_logs (Owner read own agency + insert; Staff insert own only, read none)
-- ============================================================================
DROP POLICY IF EXISTS audit_logs_select_owner ON public.audit_logs;
CREATE POLICY audit_logs_select_owner ON public.audit_logs
  FOR SELECT TO authenticated
  USING (agency_id = (select private.current_agency_id()) AND (select private.is_active_owner()));

DROP POLICY IF EXISTS audit_logs_insert_member ON public.audit_logs;
CREATE POLICY audit_logs_insert_member ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    agency_id = (select private.current_agency_id())
    AND (actor_user_id IS NULL OR actor_user_id = (select auth.uid()))
  );
