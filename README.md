# நாளிதழ் முகமை கணக்கு | Offline Newspaper Agency Billing & Inventory

A fully structured, offline-first **React + TypeScript + Vite + Tailwind CSS** web application (PWA-ready) built from the Tamil Nadu handwritten newspaper agency ledger specification.

## Key Features
- **Tamil-first UI with English toggle** (`தமிழ் | EN`, shortcut `Alt+L`), bundled locally with **Noto Sans Tamil** (`@fontsource/noto-sans-tamil`), **zero CDN or internet dependencies**.
- **Large text toggle** (`A / A+ / A++`) and **keyboard-only data entry** (Supply grid supports `↑ ↓ ← →`, `Enter`, `Tab`, `Esc`).
- **Exact integer paise arithmetic** (`₹1 = 100 paise`) and basis-point commission math (`10% = 1000 bps`) — zero floating-point drift.
- **10 complete screens:**
  1. Dashboard (`முகப்பு`)
  2. Purchase / Paper Received (`வரவு`)
  3. Supply Sheet Ledger Grid (`வழங்கல் பட்டியல்`)
  4. Returns & Home / Own Distribution (`திருப்பம் & வீட்டில்`)
  5. Stock Reconciliation (`இருப்பு`)
  6. Party Bills & Payments (`பில் & வசூல்`) — A4 & 80mm thermal receipt preview/print
  7. Cash Book (`ரொக்கப் புத்தகம்`)
  8. Reports (`அறிக்கைகள்`) — all 7 reports with A4/80mm print, `.xlsx` Excel & UTF-8 CSV export
  9. Masters & Rates (`பதிப்புகள் & விலைகள்`) — Publications, Rate history + weekday overrides, Parties/Lines + per-pub commission & default quantities
  10. Settings, Security & Backup (`அமைப்புகள் & பாதுகாப்பு`) — Every `[CONFIRM]` item configurable, local PIN (`1234` demo default), past-day lock, USB JSON backup/restore, auto daily snapshots, audit log, Tamil user guide
- **Clean empty starting ledger** (zero pre-filled parties, bills, purchases, supplies, payments, or cash entries); the 01-12-2026 acceptance fixture lives strictly inside `src/domain/__tests__/ledger-fixture.ts` for automated Vitest checks.

## Commands
```bash
npm install
npm run dev      # Start local dev server
npm test         # Run Vitest calculation & acceptance tests
npm run build    # Type-check & build production bundle
npm run preview  # Preview production build
```

## Docker Compose
Build, run the Vitest acceptance tests inside the builder image, and serve the production bundle on `http://localhost:8080`:

```bash
docker compose up --build -d
docker compose logs -f
docker compose down
```

Note: Data is stored offline in each browser's `localStorage` (with one-click JSON USB backup/restore inside **Settings → Backup & Restore**).

## Architecture Note (Website/PWA → Optional Windows `.exe`)
Storage access is isolated behind `src/db/repository.ts` (`LedgerRepository`) with numbered migrations in `src/db/storage.ts`. A matching SQLite reference schema (`src/db/sqlite-schema.sql`) is included so the app can later be wrapped in Electron + `better-sqlite3` without rewriting UI screens or domain calculations.
