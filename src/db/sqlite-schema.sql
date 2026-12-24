-- Reference SQLite Schema (001_initial.sql)
-- Matches the browser repository tables 1:1 for optional Electron + better-sqlite3 packaging.
-- All currency stored as INTEGER paise (₹1 = 100 paise); percentages as INTEGER basis points (10% = 1000 bps).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS publications (
  id TEXT PRIMARY KEY,
  name_ta TEXT NOT NULL,
  name_en TEXT NOT NULL,
  short_name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  rate_confirmed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rate_rules (
  id TEXT PRIMARY KEY,
  publication_id TEXT NOT NULL REFERENCES publications(id),
  effective_from TEXT NOT NULL, -- YYYY-MM-DD
  weekday INTEGER,              -- NULL = default, 0..6 = Sun..Sat override
  label TEXT,
  rate_paise INTEGER NOT NULL,
  is_confirmed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS parties (
  id TEXT PRIMARY KEY,
  name_ta TEXT NOT NULL,
  name_en TEXT NOT NULL,
  phone TEXT DEFAULT '',
  area TEXT DEFAULT '',
  is_home INTEGER NOT NULL DEFAULT 0,
  is_individual_house INTEGER NOT NULL DEFAULT 0,
  commission_bps INTEGER NOT NULL DEFAULT 0,
  publication_commission_json TEXT NOT NULL DEFAULT '{}',
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  opening_balance_date TEXT NOT NULL,
  default_qty_json TEXT NOT NULL DEFAULT '{}',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  publication_id TEXT NOT NULL REFERENCES publications(id),
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  note TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(date, publication_id)
);

CREATE TABLE IF NOT EXISTS supplies (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  party_id TEXT NOT NULL REFERENCES parties(id),
  publication_id TEXT NOT NULL REFERENCES publications(id),
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  updated_at TEXT NOT NULL,
  UNIQUE(date, party_id, publication_id)
);

CREATE TABLE IF NOT EXISTS returns (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  party_id TEXT NOT NULL REFERENCES parties(id),
  publication_id TEXT NOT NULL REFERENCES publications(id),
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  updated_at TEXT NOT NULL,
  UNIQUE(date, party_id, publication_id)
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  party_id TEXT NOT NULL REFERENCES parties(id),
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  mode TEXT NOT NULL CHECK (mode IN ('cash', 'upi', 'bank', 'cheque')),
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cash_heads (
  id TEXT PRIMARY KEY,
  name_ta TEXT NOT NULL,
  name_en TEXT NOT NULL,
  category TEXT NOT NULL,
  default_type TEXT NOT NULL CHECK (default_type IN ('income', 'expense')),
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS cash_entries (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  head_id TEXT NOT NULL REFERENCES cash_heads(id),
  description TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  screen TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);
