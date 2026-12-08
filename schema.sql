CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  access_key TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'lead',   -- lead, reserved, deposit_paid, paid_in_full, completed, lost
  name TEXT, email TEXT, phone TEXT, country TEXT, notes TEXT, admin_notes TEXT,
  event_date TEXT, package_id TEXT, guests INTEGER, addons TEXT,
  total INTEGER DEFAULT 0, deposit INTEGER DEFAULT 0, paid INTEGER DEFAULT 0,
  hold_until INTEGER, source TEXT,
  followups TEXT DEFAULT '{}',
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_date ON bookings(event_date, stage);
CREATE INDEX IF NOT EXISTS idx_email ON bookings(email);
CREATE TABLE IF NOT EXISTS payments (
  order_id TEXT PRIMARY KEY, booking_id TEXT NOT NULL, kind TEXT, amount INTEGER,
  status TEXT, raw TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, booking_id TEXT, type TEXT, detail TEXT, created_at INTEGER NOT NULL
);
