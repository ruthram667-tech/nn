-- ============================================================================
-- Phase 9B: RLS Verification Script (run inside a transaction & ROLLBACK!)
-- Tests anon, owner, staff (Phase 7 matrix), and cross-agency isolation.
-- ============================================================================

BEGIN;

-- Seed two isolated agencies with Owner + Staff each
INSERT INTO auth.users (id, email)
VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'owner-a@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'staff-a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@example.test')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.agencies (id, name) VALUES
  ('10000000-0000-0000-0000-000000000001', 'Agency A'),
  ('20000000-0000-0000-0000-000000000002', 'Agency B');

INSERT INTO public.profiles (id, agency_id, role, agent_name, is_active) VALUES
  ('00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000001', 'owner', 'Owner A', true),
  ('00000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-000000000001', 'staff', 'Staff A', true),
  ('00000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000002', 'owner', 'Owner B', true);

INSERT INTO public.publications (id, agency_id, name_en, name_ta) VALUES
  ('pub-a1', '10000000-0000-0000-0000-000000000001', 'Dinakaran', 'Dinakaran'),
  ('pub-b1', '20000000-0000-0000-0000-000000000002', 'Other Paper', 'Other Paper');

INSERT INTO public.employees (id, agency_id, name, phone, role, salary_type, salary_paise, joining_date) VALUES
  ('emp-a1', '10000000-0000-0000-0000-000000000001', 'Ravi', '9999999999', 'delivery', 'monthly', 900000, '2026-12-01');

INSERT INTO public.parties (id, agency_id, name_en, name_ta, opening_balance_date) VALUES
  ('cust-a1', '10000000-0000-0000-0000-000000000001', 'Customer A', 'Customer A', '2026-12-01'),
  ('cust-b1', '20000000-0000-0000-0000-000000000002', 'Customer B', 'Customer B', '2026-12-01');

-- 1) ANON must be denied everything
SET LOCAL ROLE anon;
DO $$
BEGIN
  PERFORM 1 FROM public.parties;
  RAISE EXCEPTION 'FAIL: anon could read public.parties';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS: anon denied SELECT on parties';
END $$;

-- 2) OWNER A: sees own data only, NOT Agency B
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

DO $$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.parties;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: Owner A expected 1 party, saw %', v_count;
  END IF;
  INSERT INTO public.rate_rules (id, agency_id, publication_id, effective_from, purchase_rate_paise, rate_paise)
  VALUES ('rr-a1', '10000000-0000-0000-0000-000000000001', 'pub-a1', '2026-12-01', 600, 800);
  RAISE NOTICE 'PASS: Owner A isolated & can create rate rule';
END $$;

-- 3) STAFF A: allowed read on publications/parties & directory RPC; BLOCKED on rate edit, employee salary, settings, audit read, customer soft-delete & hard delete
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);

DO $$
DECLARE
  v_count integer;
  v_dir_count integer;
BEGIN
  -- Can read Agency A customer, NOT Agency B
  SELECT count(*) INTO v_count FROM public.parties;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL: Staff A expected 1 party, saw %', v_count; END IF;

  -- Can edit customer non-delete fields
  UPDATE public.parties SET area = 'Main Street' WHERE id = 'cust-a1';

  -- Cannot read raw employees table (salary/phone protected)
  SELECT count(*) INTO v_count FROM public.employees;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: Staff A read raw employees table (%)', v_count; END IF;

  -- Can read safe directory RPC (id, name, role, area, is_active only)
  SELECT count(*) INTO v_dir_count FROM public.list_staff_employee_directory();
  IF v_dir_count <> 1 THEN RAISE EXCEPTION 'FAIL: Staff A expected 1 directory entry, got %', v_dir_count; END IF;

  -- Cannot read settings or audit_logs
  SELECT count(*) INTO v_count FROM public.settings;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: Staff A read settings (%)', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.audit_logs;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: Staff A read audit_logs (%)', v_count; END IF;

  -- Cannot insert/edit rate_rules
  BEGIN
    INSERT INTO public.rate_rules (id, agency_id, publication_id, effective_from, purchase_rate_paise, rate_paise)
    VALUES ('rr-staff', '10000000-0000-0000-0000-000000000001', 'pub-a1', '2026-12-02', 600, 900);
    RAISE EXCEPTION 'FAIL: Staff A inserted rate_rules';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: Staff A blocked from inserting rate_rules';
  END;

  -- Cannot soft-delete a customer (deleted_at IS NOT NULL rejected by WITH CHECK)
  BEGIN
    UPDATE public.parties SET deleted_at = clock_timestamp() WHERE id = 'cust-a1';
    RAISE EXCEPTION 'FAIL: Staff A soft-deleted customer';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: Staff A blocked from soft-deleting customer';
  END;

  -- Cannot hard-delete a customer
  BEGIN
    DELETE FROM public.parties WHERE id = 'cust-a1';
    RAISE EXCEPTION 'FAIL: Staff A hard-deleted customer';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: Staff A blocked from hard-deleting customer';
  END;
END $$;

-- 4) Cross-table employee return <= supply check & Purchase override check
DO $$
BEGIN
  INSERT INTO public.employee_supplies (id, agency_id, date, employee_id, publication_id, quantity)
  VALUES ('es-1', '10000000-0000-0000-0000-000000000001', '2026-12-01', 'emp-a1', 'pub-a1', 10);

  BEGIN
    INSERT INTO public.employee_returns (id, agency_id, date, employee_id, publication_id, quantity)
    VALUES ('er-bad', '10000000-0000-0000-0000-000000000001', '2026-12-01', 'emp-a1', 'pub-a1', 12);
    RAISE EXCEPTION 'FAIL: Return > Supplied allowed';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS: Return > Supplied blocked by trigger';
  END;

  BEGIN
    INSERT INTO public.purchases (id, agency_id, date, publication_id, quantity, supplied_override, balance_override)
    VALUES ('pur-bad', '10000000-0000-0000-0000-000000000001', '2026-12-01', 'pub-a1', 80, 70, 15);
    RAISE EXCEPTION 'FAIL: Supplied + Balance > Received allowed';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS: Purchases tally CHECK blocked invalid override';
  END;
END $$;

ROLLBACK;
