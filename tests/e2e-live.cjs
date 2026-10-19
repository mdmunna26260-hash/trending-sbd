// E2E test harness for trending-sbd against the live Neon DB (local next start)
const crypto = require("crypto");
const fs = require("fs");

const BASE = process.env.BASE || "http://localhost:3000";
const SECRET = process.env.SESSION_SECRET || "local-e2e-test-secret-0123456789abcdef-xyz";

function sign(b64) {
  return crypto.createHmac("sha256", SECRET).update(b64).digest("base64url");
}
function mintAdminToken() {
  const payload = {
    id: 1,
    email: "Sinzo.bd@gmail.com",
    name: "Super Admin",
    role: "SUPER_ADMIN",
    sv: 0,
    kind: "admin",
    exp: Date.now() + 86400000,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return body + "." + sign(body);
}
const ADMIN_TOKEN = mintAdminToken();
const ADMIN_COOKIE = `sz_session=${ADMIN_TOKEN}`;

let pass = 0, fail = 0, warns = [];
const results = [];

function rec(ok, name, detail) {
  if (ok) { pass++; console.log(`  ✅ ${name}${detail ? " — " + detail : ""}`); }
  else { fail++; console.log(`  ❌ ${name}${detail ? " — " + detail : ""}`); }
  results.push({ ok, name, detail });
}

async function req(path, opts = {}) {
  const t0 = Date.now();
  const headers = { ...(opts.headers || {}) };
  if (opts.admin) headers.cookie = ADMIN_COOKIE;
  if (opts.json) headers["content-type"] = "application/json";
  const res = await fetch(BASE + path, {
    method: opts.method || "GET",
    headers,
    body: opts.json ? JSON.stringify(opts.json) : undefined,
    redirect: "manual",
  });
  let text = "";
  try { text = await res.text(); } catch {}
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, text, json, ms: Date.now() - t0, headers: res.headers };
}

(async () => {
  const mode = process.argv[2] || "all";
  console.log("\n=== BASE:", BASE, "| mode:", mode, "===\n");

  // ---------- 1. Public storefront pages ----------
  if (mode === "all" || mode === "pages") {
    console.log("── Storefront pages ──");
    const pages = ["/", "/products", "/cart", "/checkout", "/track", "/returns", "/combo", "/admin/login"];
    for (const p of pages) {
      const r = await req(p);
      const looksLikeError = /Application error|This page could not be found|500 Internal/.test(r.text);
      rec(r.status === 200 && !looksLikeError, `GET ${p}`, `HTTP ${r.status}, ${r.text.length}b, ${r.ms}ms`);
    }
    const slugRes = await req("/products/definitely-not-a-real-slug-xyz");
    rec(slugRes.status === 404 || /not found/i.test(slugRes.text), "GET /products/[bad-slug] → clean not-found (no crash)",
      `HTTP ${slugRes.status}`);
  }

  // ---------- 2. Admin pages (authenticated) ----------
  if (mode === "all" || mode === "pages") {
    console.log("\n── Admin pages (session minted) ──");
    const adminPages = [
      "/admin/dashboard", "/admin/products", "/admin/orders", "/admin/promotions",
      "/admin/settings", "/admin/customers", "/admin/coupons", "/admin/analytics",
      "/admin/catalog", "/admin/stock", "/admin/loyalty", "/admin/payments",
      "/admin/reviews", "/admin/campaigns", "/admin/tracking", "/admin/audit", "/admin/users",
    ];
    for (const p of adminPages) {
      const r = await req(p, { admin: true });
      const bad = /__next_error__|Application error: a server-side exception|An error occurred in the Server Components/.test(r.text);
      // /admin/loyalty + /admin/campaigns are behind FEATURES flags → 307 by design
      const byDesign = r.status === 307 && /\/admin\/(loyalty|campaigns)/.test(p);
      rec((r.status === 200 && !bad) || byDesign, `GET ${p}`,
        `HTTP ${r.status}${byDesign ? " (hidden by feature flag — expected)" : ""}, ${r.text.length}b, ${r.ms}ms`);
    }
    const noAuth = await req("/admin/dashboard");
    rec(noAuth.status === 200 && /login|Sign in|password/i.test(noAuth.text) || [307, 308, 302].includes(noAuth.status),
      "GET /admin/dashboard without session → redirected to login", `HTTP ${noAuth.status}`);
  }

  // ---------- 3. Admin APIs ----------
  if (mode === "all" || mode === "api") {
    console.log("\n── Admin APIs ──");
    const apis = [
      "/api/admin/whoami", "/api/admin/products", "/api/admin/orders", "/api/admin/settings",
      "/api/admin/promotions", "/api/admin/categories", 
      "/api/admin/coupons", "/api/admin/stock", "/api/admin/logs", "/api/admin/notifications",
    ];
    const out = {};
    for (const p of apis) {
      const r = await req(p, { admin: true });
      out[p] = r;
      rec(r.status === 200 && !r.json?.error, `GET ${p}`, `HTTP ${r.status}${r.json?.error ? " err=" + r.json.error : ""}, ${r.ms}ms`);
    }
    const unauth = await req("/api/admin/products");
    rec(unauth.status === 401, "GET /api/admin/products without session → 401", `HTTP ${unauth.status}`);
  }

  // ---------- 4. Free gift engine ----------
  if (mode === "all" || mode === "gift") {
    console.log("\n── Free-gift engine ──");
    const act = await req("/api/promotions/active");
    const promo = act.json?.promotion;
    rec(act.status === 200 && !!promo, "GET /api/promotions/active returns live promotion",
      promo ? `${promo.name} (${promo.status}, ${promo.type})` : JSON.stringify(act.json).slice(0, 120));
    if (!promo) { summary(); return; }
    global.PROMO = promo;

    const tiers = promo.tiers || [];
    rec(tiers.length > 0, "promotion has tiers", tiers.map(t => `${t.key}:qty>=${t.requiredQuantity}`).join(", "));

    async function evalCart(qty, selections = {}) {
      return req("/api/promotions/evaluate", {
        method: "POST", json: {
          lines: [{ key: "1:0", productId: 1, variantId: 1, slug: "oversized-linen-shirt", title: "Oversized Linen Shirt", price: 1890, qty, stock: 24 }],
          selections,
        },
      });
    }

    // qty 2 → no gift
    const e2 = await evalCart(2);
    const g2 = (e2.json?.grantedGifts || []).length;
    rec(e2.status === 200 && g2 === 0, "qty=2 → no gift granted", `granted=${g2}`);

    // qty 3 → tier-3 gift
    const e3 = await evalCart(3);
    const g3 = e3.json?.grantedGifts || [];
    rec(e3.status === 200 && g3.length >= 1, "qty=3 → tier-3 gift granted", `granted=${g3.length} ${JSON.stringify(g3.slice(0,2))}`);

    // qty 4 → tier-4 gift
    const e4 = await evalCart(4);
    const g4 = e4.json?.grantedGifts || [];
    rec(e4.status === 200 && g4.length >= 1, "qty=4 → tier-4 gift granted", `granted=${g4.length}`);

    // qty 6 → both denim + shirt
    const e6 = await evalCart(6);
    const g6 = e6.json?.grantedGifts || [];
    rec(e6.status === 200 && g6.length >= 2, "qty=6 → 2-slot gift (denim + shirt)", `granted=${g6.length}`);

    // oversize guard
    const big = await req("/api/promotions/evaluate", {
      method: "POST",
      json: { lines: Array.from({ length: 200 }, (_, i) => ({ key: String(i), productId: 1, price: 100, qty: 1, stock: 10 })) },
    });
    rec(big.status === 400, "evaluate: 200-line payload rejected (DoS guard)", `HTTP ${big.status}`);

    global.GIFTS = { e3: g3, e4: g4, e6: g6 };
  }

  summary();

  function summary() {
    console.log(`\n════ RESULT: ${pass} passed, ${fail} failed ════`);
    fs.writeFileSync("/tmp/e2e-result.json", JSON.stringify({ pass, fail, results }, null, 2));
  }
})().catch((e) => { console.error("HARNESS CRASH:", e); process.exit(1); });
