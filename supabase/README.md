# Supabase Setup (Optional Online Sync — Phase 9B)

The Newspaper Ledger app works **100% offline-only** with IndexedDB when Supabase environment variables are not set. Follow these steps when you are ready to enable multi-device cloud sync on Supabase Free Tier (`$0/mo` to start; consider Pro `$25/mo` in production for daily backups and no 7-day inactivity pause).

## 1. Create Project & Apply Migrations
1. Create a new project in the [Supabase Dashboard](https://supabase.com/dashboard).
2. Run the SQL migrations in order (either via **SQL Editor** or Supabase CLI):
   - [001_schema.sql](migrations/001_schema.sql)
   - [002_rls.sql](migrations/002_rls.sql)
3. *(Optional)* Verify Row Level Security and constraints inside a rolled-back transaction:
   - Run [rls_verification.sql](tests/rls_verification.sql) in the SQL Editor and confirm `PASS:` notices with no errors.

Using Supabase CLI (if installed):
```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

## 2. Configure Edge Function Secrets & Deploy `create-staff-user`
Set secrets using Supabase CLI or Dashboard → **Edge Functions → Secrets** (supports both modern `sb_publishable_*`/`sb_secret_*` keys and legacy env names):
```bash
supabase secrets set SUPABASE_PUBLISHABLE_KEY=<your-publishable-key>
supabase secrets set SUPABASE_SECRET_KEY=<your-secret-key>
supabase functions deploy create-staff-user
```
*(Legacy `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` are also automatically supported by the function during transition.)*

## 3. Configure Email Reset (Forgot Password)
In **Authentication → Email Templates & SMTP Settings**:
- Configure a custom SMTP provider (e.g., Resend, Brevo, or Postmark) so Forgot Password links/OTPs deliver reliably outside Supabase's default rate-limited sender.
- Add your production app URL and local dev URL (`http://localhost:5173`) to **Authentication → URL Configuration → Redirect URLs**.

## 4. Frontend Environment Variables (`.env`) — Phase 9D
When Phase 9D wires up cloud sync, add **only** the public URL and **publishable** key to `.env.local`:
```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-sb_publishable-or-anon-key>
```

> **Security Warning:** **NEVER** put a `service_role` key or `sb_secret_*` key in `VITE_*` variables or anywhere in frontend code. Secret keys bypass Row Level Security completely and must live strictly in Supabase Edge Function secrets.
