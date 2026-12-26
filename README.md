# Newspaper Ledger (Offline Agency Product — Schema v3)

A complete offline-first React 19 + TypeScript + Vite + Tailwind 4 product any newspaper agency can start from completely empty.

## Highlights
- **Offline Login & Roles (Web Crypto PBKDF2-SHA256):** First run shows **Create your agency** with a one-time recovery code. Owner has full access; Staff can only use Daily Entry, Billing (read-only rates), and Cash Book. No past-day lock — Login is the only gate.
- **Zero Pre-Loaded Data:** Brand-new agencies start with zero newspapers, rates, employees, parties, extras, or records.
- **5-Step Setup Wizard:** Newspapers (optional clickable suggestions), Rates (purchase + selling rate, effective date, optional weekday override), Employees, Customers / Parties (assigned employee, default quantities, opening balance), and Extras (bill or cashbook, one-time or monthly). Everything stays editable later under **Setup**.
- **Daily Operations:** Fixed top date selector (default today), Purchase (editable Received, Rate, Supplied, Balance with `edited` flag + Reset), Supply Sheet (inline Return rows clamped `<= Supplied` + net copies + autocomplete), Stock, Supply Bill (`+ Add` quick bill creator, Extras, inline payments, A4 & 80mm thermal print), Cash Book (scheduled Extras strip + CRUD).
- **Employees & Payroll:** Staff list, daily Present/Absent attendance, salary advances, and monthly salary sheet (`salary − advances`, optional absence deduction toggle).
- **12 Reports:** Daily Supply Sheet, Purchase vs Supply, Party Statement, Monthly Bill, Outstanding List, Publication Sales, Cash Book, **Employee Collection**, **Attendance**, **Salary Sheet**, **Extras Summary**, and **Profit Report** (`sales − purchases − salaries − expenses + extra income`), with A4/80mm print and Excel/CSV export.
- **Data Safety:** Schema v3 migration preserves existing records without loss (existing agencies only create the Owner login and skip the wizard), confirm-before-delete with Undo, full audit log with username, and JSON backup/restore with reminders.

## Commands
```bash
npm install
npm run dev      # Local dev server
npm test         # Run 20 Vitest tests (auth, dated rates, salary, profit, migration, backup)
npm run build    # Type-check & build production bundle
npm run preview  # Preview production build
```

## Docker Compose
```bash
docker compose up --build -d
```
Open `http://localhost:8080`.
