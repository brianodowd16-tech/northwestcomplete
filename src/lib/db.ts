import "server-only";

/**
 * Database access. Production uses Postgres (DATABASE_URL: Neon, Supabase,
 * Vercel Postgres, RDS…). Locally and in tests it falls back to PGlite, the
 * same Postgres engine compiled to WebAssembly, so the SQL is identical.
 */

export type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;
export type Db = { query: Query; tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T> };

const SCHEMA = `
create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,
  phone text not null default '',
  town text not null default '',
  stage text not null default 'new',
  score int not null default 30,
  priority text not null default 'normal',
  source text not null default 'website',
  project text not null default '',
  consultation text not null default '',
  message text not null default '',
  value_cents int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists leads_stage on leads (stage, updated_at desc);

create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  type text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'confirmed',
  name text not null,
  email text not null,
  phone text not null default '',
  address text not null default '',
  notes text not null default '',
  reminder_sent_at timestamptz,
  followup_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bookings_upcoming on bookings (starts_at) where status = 'confirmed';
create index if not exists bookings_lead on bookings (lead_id);

create table if not exists events (
  id bigserial primary key,
  lead_id uuid not null references leads(id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null,
  detail text not null default '',
  actor text not null default 'system'
);
create index if not exists events_lead on events (lead_id, at desc);
`;

export const dbConfigured = () => Boolean(process.env.DATABASE_URL) || !process.env.VERCEL;

let ready: Promise<Db> | null = null;

async function connect(): Promise<Db> {
  if (process.env.DATABASE_URL) {
    const { default: postgres } = await import("postgres");
    const sql = postgres(process.env.DATABASE_URL, { max: 5, prepare: false, idle_timeout: 20, onnotice: () => {} });
    const query: Query = async (text, params = []) => (await sql.unsafe(text, params as never[])) as never;
    const db: Db = {
      query,
      tx: (fn) => sql.begin((t) => fn(async (text, params = []) => (await t.unsafe(text, params as never[])) as never)) as never,
    };
    await sql.unsafe(SCHEMA);
    return db;
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set");
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR || "./.data/pglite";
  if (!dir.startsWith("memory://")) (await import("node:fs")).mkdirSync(dir, { recursive: true });
  const pg = new PGlite(dir);
  await pg.exec(SCHEMA);
  // Close cleanly on shutdown so the on-disk dev database isn't left half-written.
  if (!dir.startsWith("memory://")) {
    const close = () => pg.close().finally(() => process.exit(0));
    process.once("SIGTERM", close);
    process.once("SIGINT", close);
  }
  // Dev only: flush to disk after every write, so stopping the dev server
  // (which exits without waiting for us) can never leave a half-written database.
  const persistent = !dir.startsWith("memory://");
  const flush = async () => {
    if (persistent) await pg.exec("checkpoint");
  };
  const query: Query = async (text, params = []) => {
    const rows = (await pg.query(text, params as never[])).rows as never;
    if (/^\s*(insert|update|delete)/i.test(text)) await flush();
    return rows;
  };
  return {
    query,
    tx: async (fn) => {
      const out = await pg.transaction((t) => fn(async (text, params = []) => (await t.query(text, params as never[])).rows as never));
      await flush();
      return out;
    },
  };
}

export function getDb(): Promise<Db> {
  if (!ready) {
    ready = connect().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

/** Test hook: start from a fresh database. */
export function resetDbForTests() {
  ready = null;
}
