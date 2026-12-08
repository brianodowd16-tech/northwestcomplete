CREATE TABLE bookings (
  id TEXT PRIMARY KEY, ref TEXT UNIQUE, token TEXT, status TEXT,
  experience TEXT, focus TEXT, start_date TEXT, end_date TEXT, slot TEXT, nights INTEGER, guests INTEGER, addons TEXT,
  name TEXT, email TEXT, phone TEXT, cert TEXT, notes TEXT,
  total INTEGER, paid INTEGER DEFAULT 0, deposit INTEGER, promo TEXT, discount INTEGER DEFAULT 0,
  lead_id TEXT, hold_expires INTEGER, refund_due INTEGER DEFAULT 0, reschedules INTEGER DEFAULT 0,
  flags TEXT DEFAULT '{}', created_at INTEGER, updated_at INTEGER
);
CREATE INDEX bookings_status ON bookings(status, start_date);
CREATE TABLE slots (booking_id TEXT, date TEXT, slot TEXT);
CREATE INDEX slots_date ON slots(date, slot);
CREATE TABLE payments (order_id TEXT PRIMARY KEY, booking_id TEXT, kind TEXT, amount INTEGER, status TEXT, provider_ref TEXT, created_at INTEGER);
CREATE TABLE leads (
  id TEXT PRIMARY KEY, email TEXT UNIQUE, name TEXT, phone TEXT, state TEXT, stage TEXT, source TEXT, message TEXT,
  value INTEGER DEFAULT 0, promo_code TEXT, promo_expires INTEGER, flags TEXT DEFAULT '{}', booking_ref TEXT,
  created_at INTEGER, updated_at INTEGER
);
CREATE TABLE blackouts (date TEXT, slot TEXT, reason TEXT);
CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, type TEXT, ref TEXT, data TEXT);
