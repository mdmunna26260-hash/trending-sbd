// Transactional E2E: order create (with free gift), product create, gift settings change + revert.
// Everything is tagged E2E-* and cleaned up at the end (or on --keep).
const crypto = require("crypto");
const BASE = "http://localhost:3000";
const SECRET = process.env.SESSION_SECRET || "local-e2e-test-secret-0123456789abcdef-xyz";
const { Client } = require("/home/user/trending-sbd/node_modules/pg");
const DBURL = require("fs").readFileSync("/tmp/dburl.txt", "utf8").trim();

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const adminToken = (() => {
  const p = { id: 1, email: "Sinzo.bd@gmail.com", name: "Super Admin", role: "SUPER_ADMIN", sv: 0, kind: "admin", exp: Date.now() + 86400000 };
  const b = b64(p);
  return b + "." + crypto.createHmac("sha256", SECRET).update(b).digest("base64url");
})();
const CK = `sz_session=${adminToken}`;

let pass = 0, fail = 0, created = { orders: [], products: [], promo: null };
const rec = (ok, name, detail) => {
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "✅" : "❌"} ${name}${detail ? " — " + detail : ""}`);
};

async function api(path, { method = "GET", json, admin = false } = {}) {
  const headers = {};
  if (admin) headers.cookie = CK;
  if (json) headers["content-type"] = "application/json";
  const r = await fetch(BASE + path, { method, headers, body: json ? JSON.stringify(json) : undefined });
  const text = await r.text();
  let body = null; try { body = JSON.parse(text); } catch {}
  return { status: r.status, body, text };
}

(async () => {
  const db = new Client({ connectionString: DBURL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  const q = (s, a) => db.query(s, a);

  // ═══════ 1. ORDER CREATE — plain COD order ═══════
  console.log("\n── 1. Order create (COD, no gift) ──");
  const before = (await q(`select count(*)::int n from "Order"`)).rows[0].n;
  const o1 = await api("/api/checkout", {
    method: "POST",
    json: {
      name: "E2E Test Customer", phone: "01611223344", address: "House 12, Road 5, Dhanmondi, Dhaka 1205",
      area: "INSIDE_DHAKA", paymentMethod: "COD", email: "e2e@example.com",
      items: [{ productId: 1, variantId: 1, qty: 2 }],
    },
  });
  rec(o1.status === 200 && o1.body?.ok, "POST /api/checkout → order created", `HTTP ${o1.status} ${JSON.stringify(o1.body).slice(0, 160)}`);
  const orderCode = o1.body?.code;
  if (orderCode) {
    const row = (await q(`select id,code,name,phone,area,status,total,subtotal,"deliveryFee","paymentMethod",channel from "Order" where code=$1`, [orderCode])).rows[0];
    rec(!!row, "order persisted in Neon", row ? `${row.code} ৳${row.total} ${row.status} channel=${row.channel}` : "not found");
    // pricing check: 2 × 1890 = 3780 + delivery
    rec(!!row && Number(row.subtotal) === 3780, "subtotal = 2 × 1890", row ? `৳${row.subtotal}` : "-");
    rec(!!row && Number(row.total) === 3780 + Number(row.deliveryFee), "total = subtotal + deliveryFee", row ? `৳${row.total} (fee ৳${row.deliveryFee})` : "-");
    const items = (await q(`select title,qty,price,"isGift" from "OrderItem" where "orderId"=$1`, [row.id])).rows;
    rec(items.length === 1 && items[0].qty === 2, "order items persisted", JSON.stringify(items));
    created.orders.push(row.id);
  }
  rec((await q(`select count(*)::int n from "Order"`)).rows[0].n === before + 1, "order count +1", ``);

  // ═══════ 2. ORDER CREATE — with earned free gift (qty 3 → tier-3 shirt) ═══════
  console.log("\n── 2. Order create with FREE GIFT (qty 3 → tier-3 shirt) ──");
  const act = await api("/api/promotions/active");
  const promo = act.body?.promotion;
  const giftVariant = promo?.giftPools?.find((p) => p.key === "shirts")?.candidates?.find((c) => c.selectable && c.stockQty > 0);
  rec(!!giftVariant, "gift candidate available in shirt pool", giftVariant ? `${giftVariant.productName} / ${giftVariant.variantLabel} (stock ${giftVariant.stockQty})` : "none");

  if (promo && giftVariant) {
    const o2 = await api("/api/checkout", {
      method: "POST",
      json: {
        name: "E2E Gift Customer", phone: "01812345678", address: "Flat 4B, Gulshan 2, Dhaka 1212",
        area: "INSIDE_DHAKA", paymentMethod: "COD",
        items: [
          { productId: 1, variantId: 1, qty: 3 },
          { productId: Number(giftVariant.productId), variantId: Number(giftVariant.variantId), qty: 1, isGift: true, giftPromotionId: promo.id, giftTierIndex: 1, giftSlotKey: "shirt", giftValue: giftVariant.priceMinor / 100 },
        ],
      },
    });
    rec(o2.status === 200 && o2.body?.ok, "checkout with gift line accepted", `HTTP ${o2.status} ${JSON.stringify(o2.body).slice(0, 140)}`);
    if (o2.body?.code) {
      const ro = (await q(`select id,code,subtotal,total from "Order" where code=$1`, [o2.body.code])).rows[0];
      created.orders.push(ro.id);
      const its = (await q(`select title,qty,price,"isGift","giftTierIndex","giftSlotKey" from "OrderItem" where "orderId"=$1 order by "isGift"`, [ro.id])).rows;
      const gift = its.find((i) => i.isGift);
      rec(!!gift, "gift item stored with isGift=true", gift ? `${gift.title} price=৳${gift.price} tier=${gift.giftTierIndex} slot=${gift.giftSlotKey}` : JSON.stringify(its));
      rec(!!gift && Number(gift.price) === 0, "gift priced at ৳0 (never charged)", gift ? `৳${gift.price}` : "-");
      rec(Number(ro.subtotal) === 3 * 1890, "subtotal counts paid units only (3 × 1890)", `৳${ro.subtotal}`);
      const usage = (await q(`select "promotionId","tierIndex","giftCount","giftValueMinor" from "PromotionUsage" where "orderId"=$1`, [ro.id])).rows[0];
      rec(!!usage, "PromotionUsage row written", usage ? JSON.stringify(usage) : "missing");
    }

    // ═══════ 3. TAMPER TEST — claim a gift the cart did not earn ═══════
    console.log("\n── 3. Security: tampered gift claim must be dropped ──");
    const o3 = await api("/api/checkout", {
      method: "POST",
      json: {
        name: "E2E Tamper Customer", phone: "01912345678", address: "Sector 7, Uttara, Dhaka 1230",
        area: "INSIDE_DHAKA", paymentMethod: "COD",
        items: [
          { productId: 1, variantId: 1, qty: 1 }, // only 1 paid item → earns nothing
          { productId: Number(giftVariant.productId), variantId: Number(giftVariant.variantId), qty: 1, isGift: true, giftPromotionId: promo.id, giftTierIndex: 1, giftSlotKey: "shirt" },
        ],
      },
    });
    if (o3.body?.code) {
      const ro3 = (await q(`select id from "Order" where code=$1`, [o3.body.code])).rows[0];
      created.orders.push(ro3.id);
      const its3 = (await q(`select "isGift" from "OrderItem" where "orderId"=$1`, [ro3.id])).rows;
      rec(!its3.some((i) => i.isGift), "unearned gift line silently dropped", `items=${its3.length}, gifts=${its3.filter((i) => i.isGift).length}`);
    } else {
      rec(o3.status === 400, "unearned gift rejected", `HTTP ${o3.status} ${o3.body?.error || ""}`);
    }

    // ═══════ 4. GIFT SETTINGS CHANGE + revert ═══════
    console.log("\n── 4. Free-gift settings change (admin) ──");
    const draftRes = await api(`/api/admin/promotions/${promo.id}`, { admin: true });
    const draft = draftRes.body?.draft;
    rec(draftRes.status === 200 && !!draft, "GET promotion draft", `HTTP ${draftRes.status}`);
    if (draft) {
      const modified = JSON.parse(JSON.stringify(draft));
      modified.name = modified.name; // unchanged
      // change a harmless tunable: maxGiftsPerOrder 2 and description
      const prevMax = modified.maxGiftsPerOrder;
      const prevDesc = modified.description;
      modified.maxGiftsPerOrder = 2;
      modified.description = (prevDesc || "") + " [E2E]";
      const put = await api(`/api/admin/promotions/${promo.id}`, { method: "PUT", admin: true, json: { draft: modified } });
      rec(put.status === 200 && put.body?.ok, "PUT promotion draft (maxGiftsPerOrder=2)", `HTTP ${put.status} ${JSON.stringify(put.body).slice(0, 120)}`);
      const dbRow = (await q(`select "maxGiftsPerOrder",description from "Promotion" where id=$1`, [promo.id])).rows[0];
      rec(Number(dbRow.maxGiftsPerOrder) === 2, "change persisted in Neon", `maxGiftsPerOrder=${dbRow.maxGiftsPerOrder}`);

      // revert immediately
      modified.maxGiftsPerOrder = prevMax;
      modified.description = prevDesc;
      const rev = await api(`/api/admin/promotions/${promo.id}`, { method: "PUT", admin: true, json: { draft: modified } });
      const after = (await q(`select "maxGiftsPerOrder",description from "Promotion" where id=$1`, [promo.id])).rows[0];
      rec(rev.status === 200 && after.maxGiftsPerOrder === prevMax && after.description === prevDesc,
        "settings reverted to original", `maxGiftsPerOrder=${after.maxGiftsPerOrder}`);

      // validation: empty name must be rejected
      const bad = JSON.parse(JSON.stringify(draft)); bad.name = "";
      const badRes = await api(`/api/admin/promotions/${promo.id}`, { method: "PUT", admin: true, json: { draft: bad } });
      rec(badRes.status === 400, "invalid draft (empty name) rejected", `HTTP ${badRes.status} ${badRes.body?.error || ""}`);
    }
  }

  // ═══════ 5. PRODUCT CREATE ═══════
  console.log("\n── 5. Product create (admin) ──");
  const pname = "E2E Test Product " + Date.now().toString(36);
  const pc = await api("/api/admin/products", {
    method: "POST", admin: true,
    json: {
      title: pname, price: 1250, comparePrice: 1500, stock: 10, status: "ACTIVE",
      shortDesc: "E2E automated test product", categoryId: 1,
      images: ["/uploads/seed/p-shirt.jpg"],
      variants: [{ size: "M", color: "Black", stock: 5 }, { size: "L", color: "Black", stock: 5 }],
    },
  });
  rec(pc.status === 200 && pc.body?.ok, "POST /api/admin/products → created", `HTTP ${pc.status} ${JSON.stringify(pc.body?.product?.id || pc.body).slice(0, 120)}`);
  const newId = pc.body?.product?.id;
  if (newId) {
    created.products.push(newId);
    const row = (await q(`select id,title,slug,price,status from "Product" where id=$1`, [newId])).rows[0];
    rec(!!row, "product persisted in Neon", row ? `#${row.id} ${row.slug} ৳${row.price}` : "missing");
    const vars = (await q(`select size,stock from "ProductVariant" where "productId"=$1 order by size`, [newId])).rows;
    rec(vars.length === 2, "variants persisted", JSON.stringify(vars));
    // appears in admin list
    const list = await api("/api/admin/products?q=E2E", { admin: true });
    rec((list.body?.products || []).some((p) => p.id === newId), "new product visible in admin product search", ``);
    // storefront PDP renders
    const pdp = await api(`/products/${row.slug}`);
    rec(pdp.status === 200 && pdp.text.includes(pname.slice(0, 12)), "storefront PDP renders new product", `HTTP ${pdp.status}`);
    // update price
    const upd = await api(`/api/admin/products/${newId}`, { method: "PUT", admin: true, json: { price: 1350 } });
    const after = (await q(`select price from "Product" where id=$1`, [newId])).rows[0];
    rec(Number(after.price) === 1350, "PATCH price → 1350 persisted", `HTTP ${upd.status} price=৳${after.price}`);
    // duplicate
    const dup = await api(`/api/admin/products/${newId}/duplicate`, { method: "POST", admin: true });
    rec(dup.status === 200, "POST duplicate product", `HTTP ${dup.status}`);
    if (dup.body?.product?.id || dup.body?.id) {
      const dupId = dup.body.product?.id || dup.body.id;
      created.products.push(dupId);
    }
  }

  // ═══════ 6. ORDER LIFECYCLE (admin status change) ═══════
  console.log("\n── 6. Order lifecycle (admin) ──");
  if (created.orders.length) {
    const oid = created.orders[0];
    for (const st of ["CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED"]) {
      const r = await api(`/api/admin/orders/${oid}`, { method: "PUT", admin: true, json: { status: st } });
      const cur = (await q(`select status from "Order" where id=$1`, [oid])).rows[0];
      rec(r.status === 200 && cur.status === st, `status → ${st}`, `HTTP ${r.status} db=${cur.status}`);
    }
    const detail = await api(`/admin/orders/${oid}`, { admin: true });
    rec(detail.status === 200 && !/__next_error__/.test(detail.text), "admin order detail page renders", `HTTP ${detail.status}`);
  }

  // ═══════ 7. DASHBOARD after data ═══════
  console.log("\n── 7. Admin dashboard reflects data ──");
  const dash = await api("/admin/dashboard", { admin: true });
  rec(dash.status === 200 && !/__next_error__/.test(dash.text), "dashboard renders with orders present", `HTTP ${dash.status}, ${dash.text.length}b`);
  const analytics = await api("/api/admin/export?type=orders", { admin: true });
  rec(analytics.status === 200, "CSV export (orders)", `HTTP ${analytics.status}, ${analytics.text.length}b`);

  // ═══════ CLEANUP ═══════
  console.log("\n── Cleanup ──");
  if (!process.argv.includes("--keep")) {
    for (const id of created.orders) {
      await q(`delete from "PromotionUsage" where "orderId"=$1`, [id]).catch(() => {});
      await q(`delete from "OrderItem" where "orderId"=$1`, [id]).catch(() => {});
      await q(`delete from "Payment" where "orderId"=$1`, [id]).catch(() => {});
      await q(`delete from "Order" where id=$1`, [id]).catch(() => {});
    }
    for (const id of created.products) {
      await q(`delete from "PromotionGiftProduct" where "productId"=$1`, [id]).catch(() => {});
      await q(`delete from "ProductImage" where "productId"=$1`, [id]).catch(() => {});
      await q(`delete from "ProductVariant" where "productId"=$1`, [id]).catch(() => {});
      await q(`delete from "CollectionProduct" where "productId"=$1`, [id]).catch(() => {});
      await q(`delete from "OrderItem" where "productId"=$1 and "orderId" not in (select id from "Order")`, [id]).catch(() => {});
      await q(`delete from "Product" where id=$1`, [id]).catch(() => {});
    }
    await q(`update "Promotion" set "usedOrders"=(select count(*) from "PromotionUsage" where "promotionId"=$1) where id=$1`, [promo?.id]).catch(() => {});
    await q(`delete from "AuditLog" where action like 'PRODUCT_%' and detail like '%E2E%'`).catch(() => {});
    await q(`delete from "Customer" where phone in ('01611223344','01812345678','01912345678') and id not in (select coalesce("customerId",0) from "Order")`).catch(() => {});
    console.log("  cleaned up test orders/products");
  } else console.log("  --keep: left test data in place");

  console.log(`\n════ RESULT: ${pass} passed, ${fail} failed ════`);
  await db.end();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("CRASH:", e); process.exit(1); });
