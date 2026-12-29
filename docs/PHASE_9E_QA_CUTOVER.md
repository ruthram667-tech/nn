# Phase 9E — Live Multi-Device QA & Cutover Checklist

Practical step-by-step guide for connecting a live **Supabase** project, verifying security/RLS, multi-device sync, conflict handling, offline resilience, theme/print output, and rollback safety.

> **Security Reminder:** Never put a `service_role` or `sb_secret_*` key inside `.env.local`, `VITE_*` variables, or frontend source code. Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` belong in the client build.

---

## 1. Pre-Cutover Safety (Before Touching Supabase)

- [ ] Open the existing offline app as **Owner** → **Setup & Backup → Backup**.
- [ ] Click **Download Backup (JSON)** and save a dated copy outside the browser (e.g., `pre-cutover-YYYY-MM-DD.json` in a folder/USB drive).
- [ ] Record baseline figures from the current **Dashboard (6 cards)**, **Purchase**, **Supply Sheet**, and a sample **Customer Monthly Bill** (copy counts and exact ₹/paise totals).
- [ ] Keep the JSON backup untouched until live Supabase reconciliation passes 100%.

**Pass:** Fresh JSON file opens cleanly in a text editor (valid JSON, `"schemaVersion": 5`) and baseline totals are recorded.

---

## 2. One-Time Supabase Project Setup

- [ ] **Create project** in Supabase Dashboard (Free Tier is fine to start). Copy **Project URL** and **Publishable key** (`sb_publishable_...`).
- [ ] **Run Schema Migration:** SQL Editor → paste and execute [001_schema.sql](../supabase/migrations/001_schema.sql).
  - *Pass:* Zero SQL errors; tables (`agencies`, `profiles`, `settings`, `publications`, `rate_rules`, `employees`, `employee_supplies`, `employee_returns`, `attendance`, `salary_advances`, `parties`, `extras`, `skipped_deliveries`, `purchases`, `supplies`, `returns`, `payments`, `cash_heads`, `cash_entries`, `audit_logs`) and `create_agency_and_owner` RPC exist.
- [ ] **Run RLS Migration:** SQL Editor → paste and execute [002_rls.sql](../supabase/migrations/002_rls.sql).
  - *Pass:* Zero SQL errors; RLS enabled on every table in `public`.
- [ ] **Run RLS Verification Script:** SQL Editor → paste and execute [rls_verification.sql](../supabase/tests/rls_verification.sql) (transactional — rolls back automatically).
  - *Pass:* All allow/deny assertions succeed (anon blocked, Staff blocked from customer delete/soft-delete and `rate_rules` edits, cross-agency isolation enforced).
- [ ] **Configure Auth:** Dashboard → Authentication → URL Configuration:
  - Set **Site URL** to your production origin (e.g., `https://your-app.example.com`).
  - Add **Redirect URLs** for password recovery (including `http://localhost:5173` if testing locally).
  - Email templates: keep default confirmation/reset link, and add `{{ .Token }}` to the Recovery template if you want 6-digit email OTP resets.
  - Configure custom SMTP if sending more than Supabase Free Tier's built-in email rate limit.
- [ ] **Deploy Edge Function `create-staff-user`:**
  ```bash
  supabase login
  supabase link --project-ref <your-project-ref>
  supabase secrets set SUPABASE_PUBLISHABLE_KEY=<sb_publishable_...> SUPABASE_SECRET_KEY=<sb_secret_...>
  supabase functions deploy create-staff-user --no-verify-jwt
  ```
  *(`--no-verify-jwt` is safe here because `index.ts` explicitly verifies the Bearer JWT via `auth.getUser()` and checks `profiles.role = 'owner'` server-side.)*
- [ ] **Configure Frontend Env (`.env.local` or host env vars):**
  ```env
  VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
  VITE_SUPABASE_PUBLISHABLE_KEY=<sb_publishable_...>
  ```
- [ ] Run `npm test && npm run build` and deploy the built `dist/` bundle.
  - *Pass:* Auth screen now shows the **Cloud Account (Sync)** / **Offline-Only Mode** toggle and no secret keys appear anywhere in `dist/`.

---

## 3. Live Functional & Multi-Device Reconciliation Tests

### A. Owner Sign Up & Local Data Upload
- [ ] On **Device 1** (holding your pre-cutover offline data), open **Cloud Account (Sync) → Sign Up** and fill Agent Name, Agency Name, Address, Phone, Email, Password.
- [ ] *(If Confirm Email is ON)* Confirm email via inbox link:
  - Same browser: Sign In auto-runs `create_agency_and_owner(...)` cleanly.
  - Different browser / cleared storage: Sign In opens **Complete Agency Setup** form so the user is never stuck without a `profiles` row.
- [ ] Verify the **Agency Isolation Guard** appears (never silently merges). Click **Download JSON Backup**, then **Upload Existing Local Data to My New Cloud Agency**.
- [ ] Wait for Header Pill: `Syncing (N)` → `Synced`.
- [ ] **Reconcile:** Compare record counts (`parties`, `publications`, `purchases`, `employeeSupplies`, `payments`, `cashEntries`), opening balances, and all **6 Dashboard cards** against your Section 1 baseline.
- *Pass:* Exact match to the rupee/paise; zero duplicate entries in Supabase Table Editor.

### B. Second Device Initial Pull & 2,000+ Customer Performance
- [ ] Open a fresh **Incognito / Device 2** browser and Sign In with the same Owner account.
- [ ] Confirm initial paginated pull downloads all records (if testing 2,000+ customers, check Network tab for `limit=1000` chunked calls) with zero duplicates.
- [ ] Inspect IndexedDB `sync_outbox` on Device 2 after pull completes.
- *Pass:* `sync_outbox` is **empty** (zero pull-to-outbox echo loop); Dashboard totals match Device 1.

### C. Staff Account Creation & Server-Side RLS Enforcement
- [ ] On Device 1 (Owner) → **Setup & Backup → Cloud Sync → Create Cloud Staff Account** → create a Staff user.
- [ ] On Device 2, sign in as that **Staff** user.
- [ ] Verify UI hides `Employees`, `Reports`, `Setup Wizard`, `Backup & Users`, newspaper/rate edit buttons, and Customer Delete.
- [ ] Open **Supply Sheet** as Staff → verify employee names load via `list_staff_employee_directory()` without exposing phone numbers, salaries, or advances in Network responses.
- [ ] Probe via browser DevTools (`fetch` or Supabase JS with the Staff session token):
  - `DELETE` or `UPDATE parties SET deleted_at = now()` → **Expected:** `403` / `42501`.
  - `INSERT` / `UPDATE` on `rate_rules` → **Expected:** `403` / `42501`.
  - `SELECT` on `settings`, `audit_logs`, `attendance`, `salary_advances` → **Expected:** denied / empty rows per RLS.
- *Pass:* Staff header sync pill reaches **`Synced`** (no false `Sync Error` loops).

### D. Offline / Online Resilience & Idempotency
- [ ] On Device 1, open DevTools → Network → **Offline**.
- [ ] Record: 1 Payment, 1 Cash Entry, 1 Purchase tally update, 1 Employee Supply + Return change (including lowering Supply `10 → 5` while lowering Return `8 → 4`), and 1 Customer skipped delivery day.
- [ ] **Reload the page while still Offline.**
  - *Pass:* Cached session keeps user signed in with the **exact same role and agencyId**; all new edits remain intact locally; header pill shows `Offline`.
- [ ] Re-enable network (Online).
  - *Pass:* Pill transitions `Offline → Syncing (N) → Synced`; Billing & Cash Book entries push first; `employee_returns` pushes before `employee_supplies` decrease (zero `23514` error); no duplicate payment or cash entry appears on Device 2 or in Supabase.

### E. Conflict Scenarios (4 Cases)
1. **Disjoint Master Edits (`phone` vs `area`):** Edit a customer's `phone` offline on Device 1 and the same customer's `area` on Device 2 (online). Reconnect Device 1.
   - *Pass:* Both new `phone` and new `area` survive on both devices after sync.
2. **Overlapping Master Edit (`area` vs `area`):** Edit the same customer's `area` to two different values offline on Device 1 and online on Device 2. Reconnect Device 1.
   - *Pass:* Pill turns amber **`Conflicts (1)`**; clicking opens readable diff (`Local Value` vs `Server Value`). Test both **Keep Server** and **Retry with My Value** (on a second test conflict) — both resolve cleanly.
3. **Concurrent Financial Edit (Payment / Cash Entry):** Edit the same payment amount on Device 2 online, then edit the same payment offline on Device 1 and reconnect.
   - *Pass:* Optimistic lock flags a conflict with formatted `₹` values; Device 2's record is **never silently overwritten**.
4. **Trigger / Tally Violation (`23514`):** Simulate or force an invalid `employee_returns > employee_supplies` or `supplied_override + balance_override > received_qty` row alongside a valid queued payment.
   - *Pass:* Invalid row is isolated as `'conflict'` with **Retry with My Value** disabled; valid payment still syncs to `Synced`.

### F. Forgot Password (Link & OTP)
- [ ] Sign out → **Cloud Account (Sync) → Forgot** → send reset email.
- [ ] Test the inbox recovery link (opens **Set New Password** via `PASSWORD_RECOVERY` event) and/or 6-digit email OTP verification.
- [ ] Save new password and sign in with it.
- *Pass:* Old password fails; new password signs in cleanly.

### G. Sign Out & Cross-Agency Isolation Guard
- [ ] Go offline, make 1 local edit (pending outbox = 1), click **Sign Out**.
  - *Pass:* Confirmation warns about unsynced change(s) and states local data will NOT be erased; cancelling keeps session; confirming preserves IndexedDB outbox items until signing back in.
- [ ] Create/use a second test agency (**Agency B**) and attempt to sign into Agency B on a browser holding **Agency A's** data.
  - *Pass:* **Agency Isolation Guard** blocks silent merge and offers ONLY **Download JSON Backup**, **Replace Local View with Cloud Agency Data**, and **Cancel** (no "Upload Local Data" button).

### H. Service Worker, Dark Theme & Print Check
- [ ] Hard-refresh and inspect DevTools → Application → Service Workers.
  - *Pass:* Active worker serves cache **`tn-news-agency-v6`**.
- [ ] Inspect Application → Cache Storage.
  - *Pass:* **Zero** cached entries for `*.supabase.co`, `/auth/v1/`, `/rest/v1/`, `/functions/v1/`, `/realtime/v1/`, or `/storage/v1/`.
- [ ] Verify native date pickers, dropdowns, checkboxes, and scrollbars render dark (`color-scheme: dark`) with crisp Black & Silver contrast.
- [ ] Press **`Ctrl+P`** on each view:
  - A4 Monthly Bill
  - 80mm Thermal Receipt
  - Employee Supply Sheet
  - Any Report (e.g., `Profit Report` or `Publication Sales`)
  - *Pass:* Pure black text on white paper background with clean borders (no dark backgrounds printed).

---

## 4. Ongoing Free-Tier Operations

- **7-Day Inactivity Pause:** Supabase Free Tier pauses inactive projects after ~7 days without traffic. Opening the Supabase Dashboard → **Restore project** resumes it cleanly without data loss (local devices remain usable offline during a pause).
- **Automated Backups:** Supabase Free Tier does **not** include automated daily downloadable backups or PITR. Make it a habit for the **Owner** to click **Setup & Backup → Download Backup (JSON)** **weekly** (and always at month-end close).
- **Upgrade Trigger:** Consider Supabase Pro when daily active usage grows, automated daily backups/PITR are needed, or you want zero inactivity pauses.

---

## 5. Rollback to Offline-Only Mode

If anything goes wrong during live rollout:

1. **Do NOT clear browser IndexedDB** until a fresh JSON backup is downloaded from **Setup & Backup → Backup** (or via the `Save Failed` / emergency backup button).
2. Remove `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from your host/build environment (and `.env.local`).
3. Rebuild (`npm run build`) and redeploy.
   - *Result:* `isCloudSyncConfigured()` returns `false`, all Supabase network calls stop immediately, and the app runs 100% offline with local IndexedDB intact.
4. If local records were accidentally replaced, sign into Offline-Only mode → **Setup & Backup → Restore from JSON** using your saved `pre-cutover-YYYY-MM-DD.json`.
