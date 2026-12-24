# Newspaper Ledger (Offline React + TypeScript + Vite)

An offline-first Newspaper Agency billing and inventory web application with integer-paise arithmetic, spreadsheet-style keyboard entry, A4 and 80mm thermal printing, Excel/CSV export, JSON USB backup/restore, and full audit logging.

## Key Features
- **English-only UI** with bundled **Noto Sans Tamil** fallback font so user-typed Tamil names render cleanly offline.
- **No PIN or day-lock friction** — every date is editable and automatically recalculates later dates' opening and closing balances; all edits are recorded in the audit log.
- **Design system:** Left sidebar on desktop, bottom tab bar on mobile, sticky top date selector (`< DD-MM-YYYY >`), live `Saved` indicator, deep-blue accent, green for money in, red for dues, `16px+` base text, right-aligned tabular numbers, confirm-before-delete with **Undo**.
- **Screens:**
  1. **Dashboard** — strictly 6 read-only cards (`Total Revenue`, `Total Resources`, `Opening Balance`, `Current Collection`, `Closing Balance`, `Total`).
  2. **Purchase** — `Received`, editable `Rate`, editable `Supplied`, editable `Balance` (defaults to `Received − Supplied`, marked `edited` with `Reset`).
  3. **Supply Sheet** — no pre-filled party names; `+ Add name` with autocomplete, rename/delete; stacked `Supplied` and `Return` rows per party with net copies and `returns ≤ supplied` clamping.
  4. **Stock** — live reconciliation, Excel export, A4 print.
  5. **Supply Bill** — customer bills, A4 and 80mm thermal receipt preview/print, `+ Add` quick bill creator, inline payments.
  6. **Cash Book** — dated income/expense entries, editable opening cash, customizable heads.
  7. **Reports** — 7 printable/exportable reports.
  8. **Masters** — full CRUD for Newspapers, Rates (effective date & weekday override), and Parties.
  9. **Backup** — JSON backup/restore, local snapshots, duplicate cleanup, clear all data, audit log, user guide.

## Commands
```bash
npm install
npm run dev      # Start local dev server
npm test         # Run Vitest unit & migration tests
npm run build    # Type-check & build production bundle
npm run preview  # Preview production build
```

## Docker Compose
```bash
docker compose up --build -d
```
Then open `http://localhost:8080`.
