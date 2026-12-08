import "server-only";
import crypto from "node:crypto";

/**
 * Signed tokens for customer "manage booking" links and the staff session.
 * APP_SECRET must be a long random string in production.
 */
function secret(): string {
  const s = process.env.APP_SECRET;
  if (s && s.length >= 16) return s;
  if (process.env.VERCEL) throw new Error("APP_SECRET must be set (16+ characters)");
  return "dev-only-secret-change-me";
}

const mac = (value: string) => crypto.createHmac("sha256", secret()).update(value).digest("base64url");

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Token that lets the holder view, reschedule or cancel one booking. */
export const bookingToken = (bookingId: string) => mac(`booking:${bookingId}`).slice(0, 32);
export const checkBookingToken = (bookingId: string, token: string) => safeEqual(bookingToken(bookingId), token);

/* ---------- staff session ---------- */

export const ADMIN_COOKIE = "odw_admin";
const SESSION_DAYS = 14;

export const adminConfigured = () => Boolean(process.env.ADMIN_PASSWORD);

export function checkAdminPassword(password: string): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return false;
  return safeEqual(mac(`pw:${password}`), mac(`pw:${expected}`));
}

export function createAdminSession(): { value: string; maxAge: number } {
  const exp = Date.now() + SESSION_DAYS * 86400_000;
  return { value: `${exp}.${mac(`admin:${exp}`)}`, maxAge: SESSION_DAYS * 86400 };
}

export function checkAdminSession(value: string | undefined): boolean {
  if (!value || !adminConfigured()) return false;
  const [exp, sig] = value.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return safeEqual(mac(`admin:${exp}`), sig);
}
