const globalAny: any = global;

let _prisma: any = (globalAny as any).__prisma;
if (!_prisma) {
  try {
    // Attempt the real PrismaClient (needs `prisma generate` + engine). Development
    // previews may use mock data if it is unavailable; production fails closed below.
    const { PrismaClient } = require("@prisma/client");
    _prisma = new PrismaClient({
      log: process.env.NODE_ENV === "production" ? ["error"] : ["warn", "error"],
    });
    // test that it actually initialized (the placeholder throws on new)
    if (!_prisma.setting) throw new Error("Prisma client not initialized");
  } catch {
    /* Fail closed in production. A mock database would make checkout appear to
       succeed while discarding real orders and could expose demo admin access. */
    if (process.env.NODE_ENV === "production") {
      console.error("[db] CRITICAL: PrismaClient failed to initialize in production; refusing to start without the real database.");
      throw new Error("[db] Production database client initialization failed; refusing to use the mock database.");
    }
    console.warn("[db] PrismaClient unavailable; applying the development-only mock database fallback.");
    const { mockDb } = require("./db.mock");
    _prisma = mockDb;
  }
  if (process.env.NODE_ENV !== "production") (globalAny as any).__prisma = _prisma;
}
/* ------------------------------------------------------------------ transactions
   Prisma interactive transactions expire 5 s after they start, by default. This app
   talks to a remote managed Postgres (Neon, ap-southeast-1), where every statement is
   a network round-trip: saving a free-gift promotion rewrites pools, tiers, slots and
   six link tables — roughly 25 sequential statements — and the admin got a bare 500
   (`P2028: Transaction already closed ... 5164 ms passed`) whenever the round-trips
   added up. Checkout, stock edits and the abandoned-cart recovery flows run similar
   multi-statement transactions and were one slow packet away from the same failure.

   Rather than hand-tuning `{ timeout }` at a dozen call sites (and forgetting the next
   one), the client is wrapped once: interactive transactions get a 30 s window and a
   10 s wait for a pooled connection. An explicit per-call value still wins, so the
   already-tuned callers keep their behaviour. */
const TX_DEFAULTS = { timeout: 30_000, maxWait: 10_000 } as const;

function withTransactionDefaults(client: any): any {
  if (!client || typeof client.$transaction !== "function" || client.__txDefaultsApplied) return client;
  const original = client.$transaction.bind(client);
  const wrapped = (arg: any, opts?: any) => {
    // Array form (`$transaction([p1, p2])`) is a batch, not an interactive transaction:
    // it takes no timeout option, so it is passed through untouched.
    if (typeof arg !== "function") return original(arg);
    return original(arg, { ...TX_DEFAULTS, ...(opts || {}) });
  };
  try {
    Object.defineProperty(client, "$transaction", { value: wrapped, configurable: true, writable: true });
    Object.defineProperty(client, "__txDefaultsApplied", { value: true, configurable: true });
  } catch {
    // Non-configurable mock — returning the client unchanged is still correct.
  }
  return client;
}

export const db: any = withTransactionDefaults(_prisma);
