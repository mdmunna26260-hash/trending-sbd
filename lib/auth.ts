import crypto from "crypto";
import { headers } from "next/headers";
import { db } from "./db";

import { ALLOW_URL_TOKEN, SESSION_SECRET, encodeSessionPayload, decodeSessionPayload, cookieToken } from "./session-token";
import { FEATURES } from "./features";

const IS_PROD = process.env.NODE_ENV === "production";

export type SessionUser = { id: number; email: string; name: string; role: string; exp: number; sv?: number };

export const ROLE_PERMS: Record<string, string[]> = {
  SUPER_ADMIN: ["*"],
  ADMIN: ["products", "orders", "customers", "coupons", "reviews", "marketing", "tracking", "settings", "users", "audit", "categories", "collections", "promotions"],
  ORDER_MANAGER: ["orders", "customers"],
  PRODUCT_MANAGER: ["products", "categories", "collections", "inventory"],
  MARKETING: ["coupons", "marketing", "tracking", "promotions"],
  SUPPORT: ["orders", "customers", "reviews"],
};
export function can(user: SessionUser | null, perm: string): boolean {
  if (!user) return false;
  const perms = ROLE_PERMS[user.role] || [];
  return perms.includes("*") || perms.includes(perm);
}

export function createToken(u: Omit<SessionUser, "exp">): string {
  return encodeSessionPayload({ ...u, kind: "admin", exp: Date.now() + 1000 * 60 * 60 * 24 * 7 });
}
export function verifyToken(token?: string | null): SessionUser | null {
  const user = decodeSessionPayload(token);
  if (!user || (user.kind !== undefined && user.kind !== "admin") || user.p !== undefined) return null;
  if (!Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.email !== "string" || typeof user.name !== "string") return null;
  if (typeof user.role !== "string" || !Object.prototype.hasOwnProperty.call(ROLE_PERMS, user.role)) return null;
  if (user.sv !== undefined && (!Number.isSafeInteger(user.sv) || user.sv < 0)) return null;
  return user as SessionUser;
}

/* Always re-read the account, including for legacy tokens and URL/Bearer
   fallbacks. A disabled/deleted/downgraded user must not keep the role embedded
   in a seven-day-old token. Legacy tokens belong to session version zero. */
export async function verifySessionToken(token?: string | null): Promise<SessionUser | null> {
  const user = verifyToken(token);
  if (!user) return null;
  const current = await db.user.findUnique({
    where: { id: user.id },
    select: { email: true, name: true, role: true, sessionVersion: true, active: true },
  }).catch(() => null);
  if (!current?.active || current.sessionVersion !== (user.sv ?? 0)) return null;
  if (!Object.prototype.hasOwnProperty.call(ROLE_PERMS, current.role)) return null;
  return { ...user, email: current.email, name: current.name, role: current.role, sv: current.sessionVersion };
}
export async function getSessionUser(req?: Request): Promise<SessionUser | null> {
  if (req) return verifySessionToken(cookieToken(req, ["sz_session", "sz_session_fb"]));
  const { cookies } = await import("next/headers");
  const jar = await cookies();
  const c = jar.get("sz_session") || jar.get("sz_session_fb");
  return verifySessionToken(c?.value);
}

/* ---- second step of admin login (TOTP) ---------------------------------------
   The password step hands back a short-lived, HMAC-signed ticket instead of a session;
   nothing is logged in until the 6-digit code checks out. Same secret as the session,
   so a forged ticket cannot outlive its window or name a different account. */
export function sessionTicket(userId: number, sv: number, minutes = 5): string {
  return encodeSessionPayload({ id: userId, sv, p: "2fa", nonce: crypto.randomBytes(12).toString("hex"), exp: Date.now() + minutes * 60_000 });
}
export function verifySessionTicket(ticket?: string | null): { id: number; sv: number } | null {
  const p = decodeSessionPayload(ticket);
  if (!p || p.p !== "2fa" || !Number.isSafeInteger(p.id) || p.id <= 0 || !Number.isSafeInteger(p.sv) || p.sv < 0) return null;
  return { id: p.id, sv: p.sv };
}
/* True when the current request reached us over TLS. Reads next/headers lazily so this
   module stays importable outside a request scope (scripts, tests, build collection). */
function isHttpsRequest(): boolean {
  try {
    const hs = headers();
    const proto = (hs.get("x-forwarded-proto") || "").split(",")[0].trim().toLowerCase();
    if (proto) return proto === "https";
    return false;
  } catch {
    return false;
  }
}

export function sessionCookie(token: string) {
  /* `secure` follows the transport, not NODE_ENV. A production container served over
     plain HTTP (an IP / sslip.io box before TLS is set up) silently drops a Secure
     cookie, so sign-in "succeeds" and every later request is anonymous — the admin
     panel just bounces back to the login form. Requests that arrived over HTTPS (or via
     a proxy that set X-Forwarded-Proto) still get the Secure flag, so this does not
     weaken the HTTPS deployment. */
  const secure = IS_PROD ? isHttpsRequest() : false;
  return { name: "sz_session", value: token, httpOnly: true, sameSite: "lax" as const, secure, path: "/", maxAge: 60 * 60 * 24 * 7 };
}
export async function logAudit(email: string, action: string, detail?: string, ip?: string) {
  try { await db.auditLog.create({ data: { userEmail: email, action, detail: detail ? detail.slice(0, 2000) : undefined, ip } }); } catch {}
}
/* ---- in-memory rate limiter -------------------------------------------------
   Two properties matter and both were missing:

   1) BOUNDED. Keys are built from request data (IP, phone, email), so an attacker can
      mint unlimited distinct keys. Every one allocated a Map entry that was never
      removed — stale timestamps were only filtered when the SAME key was hit again — so
      a slow flood of unique keys grew the heap until the 896M container limit
      OOM-killed the shop. Entries are now capped, expired keys are swept, and keys are
      length-limited.

   2) FAILURE-AWARE. The login/reset limiters used rateLimit() as a pre-check, which
      consumed the bucket on EVERY attempt including successful ones. That both locked
      legitimate admins out after 8 normal logins and let anyone lock any known email
      out with 8 junk POSTs (an account-lockout DoS). Use rateLimitPeek() to test the
      lock and rateLimitHit() only when the credential actually failed.

   Single-process by design (one app container). If the app is ever scaled horizontally
   these counters become per-instance and must move to Redis/Postgres. */
const buckets: Map<string, number[]> = (global as any).__rl || ((global as any).__rl = new Map());
const MAX_BUCKETS = 20_000;
const MAX_KEY_LEN = 190;
let lastSweep = 0;

function safeKey(key: string): string {
  const k = String(key || "");
  return k.length > MAX_KEY_LEN ? k.slice(0, MAX_KEY_LEN) : k;
}

/* Drop buckets whose whole window has elapsed — what stops the map accumulating dead
   keys forever. At most one sweep per 30s. */
function sweep(now: number): void {
  if (now - lastSweep < 30_000) return;
  lastSweep = now;
  for (const [k, arr] of buckets) {
    // A bucket's own window is unknown here, so use the newest entry: if nothing in it
    // is younger than an hour it cannot belong to any live limiter in this app.
    if (!arr.length || now - arr[arr.length - 1] > 3_600_000) buckets.delete(k);
  }
}

function pruneToFit(now: number): void {
  if (buckets.size < MAX_BUCKETS) return;
  sweep(now);
  if (buckets.size < MAX_BUCKETS) return;
  // Still over: evict the least recently active. Re-insertion on every hit keeps the
  // Map's iteration order close to recency.
  const excess = buckets.size - MAX_BUCKETS + 1;
  let removed = 0;
  for (const k of buckets.keys()) {
    if (removed >= excess) break;
    buckets.delete(k);
    removed++;
  }
}

function current(key: string, windowMs: number, now: number): number[] {
  const k = safeKey(key);
  const arr = (buckets.get(k) || []).filter((t) => now - t < windowMs);
  buckets.delete(k);
  buckets.set(k, arr);
  return arr;
}

/* Check AND consume. Use for volume limits where every request is the thing being
   limited (newsletter signups, uploads, tracking events, checkout posts). */
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  sweep(now);
  const arr = current(key, windowMs, now);
  if (arr.length >= max) return false;
  arr.push(now);
  pruneToFit(now);
  return true;
}

/* Check WITHOUT consuming. Pair with rateLimitHit() for credential limiters so that
   successful logins never count toward the lock. */
export function rateLimitPeek(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  sweep(now);
  return current(key, windowMs, now).length < max;
}

/** Record one failure against a peeked key. */
export function rateLimitHit(key: string, windowMs: number): void {
  const now = Date.now();
  current(key, windowMs, now).push(now);
  pruneToFit(now);
}

/* Clear an account's failure lock after a successful authentication, so a user who
   mistyped five times and then got it right starts from zero. */
export function rateLimitReset(key: string): void {
  buckets.delete(safeKey(key));
}

// ---- URL-token fallback (for browsers/previews that block cookies) ----
export function adminLanding(user: SessionUser): string {
  if (can(user, "orders")) return "/admin/dashboard";
  if (can(user, "products")) return "/admin/products";
  /* Engagement hidden thakle /admin/marketing-o hidden — MARKETING role er user ke tar porer
     allowed page e pathai, noile login → hidden page → ferot login loop hoto. */
  if (FEATURES.adminAbandonedCart && can(user, "marketing")) return "/admin/marketing";
  if (can(user, "coupons")) return "/admin/coupons";
  return "/admin/login";
}

export async function requireAdmin(sp?: { t?: string | string[] | undefined }, perm?: string | string[]): Promise<SessionUser> {
  let user = await getSessionUser();
  const t = Array.isArray(sp?.t) ? sp.t[0] : sp?.t;
  if (!user && ALLOW_URL_TOKEN) user = await verifySessionToken(t);
  const { redirect } = await import("next/navigation");
  if (!user) redirect("/admin/login");
  if (perm && !(Array.isArray(perm) ? perm : [perm]).some((p) => can(user, p))) {
    const query = new URLSearchParams({ denied: "1" });
    if (ALLOW_URL_TOKEN && t) query.set("t", t);
    redirect(adminLanding(user) + "?" + query);
  }
  return user;
}
export function tokenFromRequest(req?: Request): string | null {
  if (!req) return null;
  const auth = req.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) return auth.slice(7);
  if (!ALLOW_URL_TOKEN) return null; // never read the token from the query string in production
  return new URL(req.url).searchParams.get("t");
}

/* ---- Signed one-click unsubscribe (marketing emails) ----
   The link in a campaign email carries an HMAC of the address, signed with the same app secret
   as session tokens. Without it any visitor could unsubscribe any address by guessing it. */
export function unsubscribeToken(email: string): string {
  return crypto.createHmac("sha256", SESSION_SECRET).update(String(email || "").trim().toLowerCase()).digest("hex").slice(0, 32);
}
export function verifyUnsubscribe(email: string, k?: string | null): boolean {
  const want = unsubscribeToken(email);
  const got = String(k || "");
  if (got.length !== want.length) return false;
  const enc = new TextEncoder();
  try { return crypto.timingSafeEqual(enc.encode(got), enc.encode(want)); } catch { return false; }
}
