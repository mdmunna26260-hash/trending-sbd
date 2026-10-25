"use client";
import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { safeTrackingUrl } from "@/lib/recovery-client";

/* ============ Client-side tracking service (Meta Pixel + GA4 + GTM + server CAPI) ============ */
export function getCfg(): any {
  try { return JSON.parse(document.getElementById("sz-cfg")?.textContent || "{}"); } catch { return {}; }
}
function genEventId(): string {
  return "ev_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
}
/** Generate a purchase event id up-front: browser pixel + server CAPI share it (dedup). */
export function newEventId(): string {
  return genEventId();
}

/* ---- Advanced matching cache ----
   The customer phone is cached in localStorage the moment we know it
   (login / checkout prefill / order-success) and then:
   1. fbq('init', pixel, { ph, external_id, country }) → Meta advanced matching
   2. forwarded to /api/track/event → CAPI ph + external_id (same persona) */
export function getTrackingPhone(): string {
  try { return localStorage.getItem("sz_user_phone") || ""; } catch { return ""; }
}
export function setTrackingPhone(phone: string) {
  const p = String(phone || "").replace(/[^0-9]/g, "");
  if (!/^01[3-9]\d{8}$/.test(p)) return;
  try { localStorage.setItem("sz_user_phone", p); } catch {}
  enhancePixelMatch(p);
}
/* Re-init the pixel with advanced matching data (safe to call any time —
   Meta merges it; the NEXT events get the enriched match keys). */
export function enhancePixelMatch(phone?: string) {
  try {
    const p = phone || getTrackingPhone();
    if (!p) return;
    const pixel = getCfg()?.integrations?.metaPixelId;
    const w = window as any;
    if (!pixel || !w.fbq) return;
    w.fbq("init", pixel, { ph: p, external_id: p, country: "bd" });
  } catch {}
}
function getCookie(n: string): string | undefined {
  const m = document.cookie.match(new RegExp("(?:^|; )" + n + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : undefined;
}
function getFbc(): string | undefined {
  const params = new URLSearchParams(location.search);
  const fbclid = params.get("fbclid");
  if (fbclid && !getCookie("sz_fbc")) {
    const fbc = `fb.1.${Date.now()}.${fbclid}`;
    document.cookie = `sz_fbc=${fbc};path=/;max-age=${60 * 60 * 24 * 90}`;
    return fbc;
  }
  return getCookie("sz_fbc") || undefined;
}
export function captureAttribution(): any {
  try {
    const p = new URLSearchParams(location.search);
    const attr: any = {};
    for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid"]) {
      if (p.get(k)) attr[k] = p.get(k);
    }
    if (document.referrer) attr.referrer = document.referrer;
    if (Object.keys(attr).length) {
      sessionStorage.setItem("sz_attr", JSON.stringify(attr));
      return attr;
    }
    return JSON.parse(sessionStorage.getItem("sz_attr") || "{}");
  } catch { return {}; }
}
/* Load fbevents.js and init the pixel WITHOUT firing an event.
   Nothing called this on a page load before: the pixel only initialised inside
   trackEvent(), so a visitor who never added to cart / searched / checked out never
   loaded it at all. Meta saw a handful of events instead of the whole visit, and the
   PageView that the shop DID record went only to /api/track/event — which does not
   forward PageView to CAPI either. Net effect: the pixel existed in the code and did
   nothing on the live site. */
export function ensurePixel(): boolean {
  if (typeof window === "undefined") return false;
  const pixel = getCfg()?.integrations?.metaPixelId;
  if (!pixel) return false;
  try {
    const w = window as any;
    w.fbq = w.fbq || function (...a: any[]) { (w.fbq.queue = w.fbq.queue || []).push(a); };
    /* The DOM element — not a mutable flag — is what makes this idempotent. Two effects
       can call ensurePixel() in the same tick (the global pageview tracker plus that
       page's own tracker on /checkout) and `w.fbq.loaded` was still false for both, so
       the pixel got two init() calls and every event was counted twice. */
    if (!document.getElementById("meta-pixel")) {
      const s = document.createElement("script"); s.id = "meta-pixel"; s.async = true; s.src = "https://connect.facebook.net/en_US/fbevents.js";
      document.head.appendChild(s);
      const cachedPhone = getTrackingPhone();
      // advanced matching: known customer → richer event match quality
      if (cachedPhone) w.fbq("init", pixel, { ph: cachedPhone, external_id: cachedPhone, country: "bd" });
      else w.fbq("init", pixel);
      w.fbq.loaded = true;
    }
    return true;
  } catch { return false; }
}

/* Standard PageView. Fired once per client-side route change by components/pageview.tsx
   (it owns the 30-min per-path dedup). Goes to the browser pixel AND, via
   /api/track/event, to the shop's own analytics; Meta-side it is the event that makes
   the pixel report traffic at all. */
export function trackPageView(path?: string, extra?: Record<string, any>): string {
  try { ensurePixel(); } catch {}
  const p = path || (typeof location !== "undefined" ? location.pathname + location.search : undefined);
  return trackEvent("PageView", { ...(p ? { path: p } : {}), ...(extra || {}) });
}

export function trackEvent(name: string, data?: Record<string, any>, opts?: { eventId?: string }): string {
  const eventId = opts?.eventId || genEventId();
  const cfg = getCfg();
  const pixel = cfg?.integrations?.metaPixelId;
  const ga4 = cfg?.integrations?.ga4Id;
  const value = data?.value;
  const currency = data?.currency || "BDT";
  try {
    // Meta Pixel (browser) — ensurePixel() loads + inits only once per page
    const w = window as any;
    if (pixel && ensurePixel()) {
      const std = ["PageView", "ViewContent", "Search", "AddToCart", "InitiateCheckout", "AddPaymentInfo", "Purchase", "Lead", "CompleteRegistration"];
      const metaName = std.includes(name) ? name : "Custom" + name.replace(/\s/g, "");
      w.fbq("track", metaName, data || {}, { eventID: eventId });
    }
    // GA4
    if (ga4) {
      w.dataLayer = w.dataLayer || [];
      if (!w.gtag) { w.gtag = function (...a: any[]) { w.dataLayer.push(a); }; }
      if (!document.getElementById("ga4-script")) {
        const s = document.createElement("script"); s.id = "ga4-script"; s.async = true;
        s.src = `https://www.googletagmanager.com/gtag/js?id=${ga4}`; document.head.appendChild(s);
        w.dataLayer.push(["js", new Date()]);
        w.dataLayer.push(["config", ga4]);
      }
      const gaMap: Record<string, string> = { ViewContent: "view_item", AddToCart: "add_to_cart", InitiateCheckout: "begin_checkout", Purchase: "purchase", Search: "search" };
      w.gtag("event", gaMap[name] || name.toLowerCase(), { currency, value, items: data?.contents, event_id: eventId });
    }
    // GTM dataLayer
    w.dataLayer = w.dataLayer || [];
    w.dataLayer.push({ event: name, ecommerce: data, event_id: eventId });
  } catch {}
  // Server log + CAPI forward (dedup via same eventId)
  try {
    fetch("/api/track/event", {
      method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
      body: JSON.stringify({ name, eventId, url: safeTrackingUrl(location.href), data, fbp: getCookie("_fbp"), fbc: getFbc(), phone: getTrackingPhone() || undefined }),
    }).catch(() => {});
  } catch {}
  return eventId;
}

/* ============ Cart (localStorage, guest-friendly) ============ */
export type CartLine = {
  key: string; productId: number; variantId?: number; slug: string; title: string; image?: string;
  price: number; qty: number; size?: string; color?: string; stock: number; sizes?: string[]; preorder?: boolean;
  /* ---- free-gift lines (promotion engine) ----
     key is `gift:<promotionId>:<tierIndex>:<slotKey>`; price is always 0 and the
     server re-derives all of it at checkout — these fields are display state. */
  isGift?: boolean; promotionId?: string; tierIndex?: number; slotKey?: string;
  /** Market price of a gift (display only — the line itself is always free). */
  giftValue?: number;
};
const CART_KEY = "sz_cart_v1";

/* Memory-first cart store: module-level state survives client-side navigation
   (React providers remount per page), localStorage is used as a persistent
   backup when the browser allows it (blocked in some embedded previews). */
let memoryCart: CartLine[] | null = null;
function loadCart(): CartLine[] {
  if (memoryCart) return memoryCart;
  try {
    const parsed = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
    // corrupted / non-array storage (old schema, manual edit, quota glitch) → safe reset
    memoryCart = Array.isArray(parsed) ? parsed.filter((l) => l && typeof l === "object" && l.productId) : [];
  } catch { memoryCart = []; }
  return memoryCart!;
}
function saveCart(c: CartLine[]) {
  memoryCart = c;
  try { localStorage.setItem(CART_KEY, JSON.stringify(c)); } catch {}
}

type CartCtx = { lines: CartLine[]; count: number; subtotal: number; ready: boolean; add: (l: Omit<CartLine, "key">, qty?: number) => void; setQty: (key: string, qty: number) => void; updateLine: (key: string, patch: Partial<CartLine>) => void; remove: (key: string) => void; clear: () => void; replace: (lines: CartLine[]) => void; /** promotion gifts — key is supplied by the engine, never merged */ addGiftLine: (line: CartLine) => void; removeKeys: (keys: string[]) => void; };
const EMPTY_CTX: CartCtx = { lines: [], count: 0, subtotal: 0, ready: false, add: () => {}, setQty: () => {}, updateLine: () => {}, remove: () => {}, clear: () => {}, replace: () => {}, addGiftLine: () => {}, removeKeys: () => {} };
const Ctx = createContext<CartCtx>(EMPTY_CTX);
export function useCart() { return useContext(Ctx); }

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => { setLines(loadCart()); setReady(true);
    const h = () => setLines(loadCart());
    window.addEventListener("sz_cart_changed", h); return () => window.removeEventListener("sz_cart_changed", h);
  }, []);
  const commit = useCallback((c: CartLine[]) => {
    const stored = c.map((l) => ({ ...l }));
    memoryCart = stored;
    try { localStorage.setItem(CART_KEY, JSON.stringify(stored)); } catch {}
    // brand-new objects for React → guaranteed re-render on every qty/size change
    setLines(stored.map((l) => ({ ...l })));
    window.dispatchEvent(new Event("sz_cart_changed"));
  }, []);
  const add: CartCtx["add"] = (l, qty = 1) => {
    const c = [...loadCart()];
    const key = `${l.productId}:${l.variantId || 0}`;
    const ex = c.find((x) => x.key === key);
    const maxStock = l.stock ?? 99;
    if (ex) ex.qty = Math.min(ex.qty + qty, maxStock); else c.push({ ...l, key, qty: Math.min(qty, maxStock) });
    commit(c);
    trackEvent("AddToCart", { value: l.price * qty, currency: "BDT", content_ids: [String(l.productId)], content_type: "product", contents: [{ id: String(l.productId), quantity: qty, item_price: l.price }] });
  };
  const setQty: CartCtx["setQty"] = (key, qty) => {
    commit(loadCart().map((l) => l.key === key
      ? { ...l, qty: Math.max(1, Math.min(qty, l.stock || 99)) }
      : l));
  };
  const updateLine: CartCtx["updateLine"] = (key, patch) => {
    commit(loadCart().map((l) => {
      if (l.key !== key) return l;
      const merged = { ...l, ...patch };
      if (patch.variantId != null) merged.key = `${merged.productId}:${patch.variantId}`; // size change → new identity
      merged.qty = Math.max(1, Math.min(merged.qty || 1, merged.stock || 99));
      return merged;
    }));
  };
  const remove: CartCtx["remove"] = (key) => commit(loadCart().filter((x) => x.key !== key));
  const clear = () => commit([]);
  const replace = (items: CartLine[]) => commit(items.map(l => ({ ...l, key: `${l.productId}:${l.variantId || 0}` })));
  /* A gift is one row per (tier, slot): the engine owns the key, so this never
     merges with a paid line and re-picking a different size replaces the row. */
  const addGiftLine: CartCtx["addGiftLine"] = (line) => {
    const c = loadCart().filter((x) => x.key !== line.key);
    c.push({ ...line, qty: 1 });
    commit(c);
  };
  const removeKeys: CartCtx["removeKeys"] = (keys) => {
    if (!keys.length) return;
    const drop = new Set(keys);
    commit(loadCart().filter((x) => !drop.has(x.key)));
  };
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const subtotal = lines.reduce((s, l) => s + (l.isGift ? 0 : l.qty * l.price), 0);
  return <Ctx.Provider value={{ lines, count, subtotal, ready, add, setQty, updateLine, remove, clear, replace, addGiftLine, removeKeys }}>{children}</Ctx.Provider>;
}

/* ============ Toast ============ */
export function toast(msg: string) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg;
  document.body.appendChild(t);
  /* `.out` class dei transition-er jonno — age animation chilo, exit chilo na,
     tai toast hatath uye jeto (CSS e @starting-style + `.out` dekhun). */
  setTimeout(() => t.classList.add("out"), 2150);
  setTimeout(() => t.remove(), 2600);
}
