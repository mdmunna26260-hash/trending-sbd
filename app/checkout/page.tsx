"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCart, trackEvent, trackPageView, toast, captureAttribution, newEventId, setTrackingPhone } from "@/components/store";
import { normalizeBDPhone, isValidBDPhone } from "@/lib/phone";
import { imgSrc, imgSrcSet } from "@/components/parts";
import { ComboOffer } from "@/components/combo-offer";
import { checkoutTotals, couponDiscount, nonNegativeAmount } from "@/lib/checkout-pricing";
import { getCaptureKey, nextCaptureRevision, clearCaptureKey, captureSignature, PENDING_RECOVERY_KEY } from "@/lib/recovery-client";
import { PURCHASE_TRACKING_ENABLED } from "@/lib/purchase-tracking";

declare global { interface Window { __SZ_SHIPPING?: any; __SZ_CHECKOUT?: any } }

export default function CheckoutPage() {
  const { lines, subtotal, clear, ready, setQty, remove, replace } = useCart();
  const router = useRouter();
  const cfg = useMemo(() => {
    try { return JSON.parse(document.getElementById("sz-cfg")?.textContent || "{}"); } catch { return {}; }
  }, []);
  const [recoveryPricing, setRecoveryPricing] = useState<any>(null);
  const [recoveryToken, setRecoveryToken] = useState<string | null>(null);
  const [recoveryStage, setRecoveryStage] = useState("idle");
  const [recoveryRequest, setRecoveryRequest] = useState(0);
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [recoveryWarnings, setRecoveryWarnings] = useState<string[]>([]);
  const [pendingRecovery, setPendingRecovery] = useState<any>(null);
  const recoveryActive = useRef(false);
  const orderInFlight = useRef(false);
  const currentLines = useRef(lines); currentLines.current = lines;
  const captureRequest = useRef<AbortController | null>(null);
  const purchaseEvent = useRef<string | null>(null);
  const [captureStatus, setCaptureStatus] = useState("");
  const shipCfg = recoveryPricing?.shipping || cfg?.shipping || {};
  const inside = nonNegativeAmount(shipCfg.insideDhaka, 80);
  const outside = nonNegativeAmount(shipCfg.outsideDhaka, 140);
  const checkoutCfg = recoveryPricing?.checkout || cfg?.checkout;
  const codEnabled = checkoutCfg?.codEnabled !== false;

  const [form, setForm] = useState({ name: "", phone: "", email: "", address: "", area: "INSIDE_DHAKA", notes: "" });
  const [coupon, setCoupon] = useState("");
  const [applied, setApplied] = useState<any>(null);
  const [errors, setErrors] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const [cbusy, setCBusy] = useState(false);
  const [payment, setPayment] = useState("COD");


  const discount = couponDiscount(subtotal, applied);
  const { deliveryFee: ship, total } = checkoutTotals({
    subtotal, discount, area: form.area, shipping: shipCfg, freeship: applied?.freeship,
  });

  /* InitiateCheckout was never sent before: Meta only saw AddToCart and then
     AddPaymentInfo, so the funnel read Add to cart -> Purchase with nothing in between
     and retargeting had no "started checkout" audience to build on. Declared here with
     the other hooks ON PURPOSE — the checkout page has early returns (loading / empty
     cart) further down, and a hook below one of those changes the hook count between
     renders (React error #310, blank page). The effect guards on readiness itself. */
  const beginCheckoutSent = useRef(false);
  useEffect(() => {
    if (beginCheckoutSent.current || !ready || !lines.length || !total) return;
    beginCheckoutSent.current = true;
    trackPageView("/checkout");
    trackEvent("InitiateCheckout", {
      value: total, currency: "BDT", num_items: lines.reduce((a, l) => a + l.qty, 0),
      content_type: "product",
      content_ids: lines.map((l) => String(l.productId)),
      contents: lines.map((l) => ({ id: String(l.productId), quantity: l.qty, item_price: l.price })),
    });
  }, [ready, lines, total]);

  useLayoutEffect(() => {
    const readLink = () => {
      const fragment = new URLSearchParams(location.hash.slice(1));
      let token = fragment.get("recover");
      if (token) {
        try { sessionStorage.setItem(PENDING_RECOVERY_KEY, token); } catch {}
        fragment.delete("recover");
        history.replaceState(history.state, "", location.pathname + location.search + (fragment.size ? "#" + fragment : ""));
      } else { try { token = sessionStorage.getItem(PENDING_RECOVERY_KEY); } catch {} }
      if (token) { recoveryActive.current = true; setRecoveryToken(token); setRecoveryStage("loading"); setRecoveryRequest(n => n + 1); }
    };
    readLink(); window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, []);
  const applyRecovery = (saved: any) => {
    clearCaptureKey();
    replace(saved.lines);
    setForm({ ...saved.contact, email: saved.contact.email || "", notes: saved.notes || "" });
    setCoupon(saved.couponCode || ""); setApplied(saved.applied || null);
    setRecoveryPricing(saved.pricing || null); setRecoveryWarnings(saved.warnings || []);
    setPendingRecovery(null); setRecoveryStage("restored");
    setRecoveryMessage("Your saved cart is restored. Please review the current prices and delivery details.");
  };
  useEffect(() => {
    if (!recoveryToken || !ready) return;
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch("/api/checkout/recover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: recoveryToken }), signal: controller.signal });
        const saved = await response.json();
        if (!response.ok) throw new Error(saved.error || "This recovery link could not be opened");
        if (!saved.lines.length) {
          setRecoveryStage("error"); setRecoveryMessage("The saved items are no longer available. Please browse our current products.");
          setRecoveryWarnings(saved.warnings || []); setRecoveryToken(null); recoveryActive.current = false; return;
        }
        const existing = currentLines.current;
        if (existing.length && captureSignature(existing) !== captureSignature(saved.lines)) {
          setPendingRecovery(saved); setRecoveryStage("choice"); setRecoveryMessage("You already have a different cart. Restore the saved cart or keep your current one?");
        } else applyRecovery(saved);
      } catch (e: any) {
        if (controller.signal.aborted) return;
        setRecoveryStage("error"); setRecoveryMessage(e.message || "Could not recover cart");
        setRecoveryToken(null); recoveryActive.current = false;
      } finally { if (!controller.signal.aborted) { try { sessionStorage.removeItem(PENDING_RECOVERY_KEY); } catch {} } }
    })();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recoveryToken, ready, recoveryRequest]);

  useEffect(() => {
    (async () => {
      try {
        const ct = new URLSearchParams(location.search).get("ct");
        const headers: HeadersInit = ct ? { Authorization: "Bearer " + ct } : {};
        const r = await fetch("/api/auth/me", { headers });
        if (!r.ok) return;
        const j = await r.json();
        const c = j.customer || {};
        if (recoveryActive.current) return;
        if (c.phone) setTrackingPhone(c.phone);
        setForm((f) => ({
          ...f,
          name: f.name || c.name || "",
          phone: f.phone || c.phone || "",
          email: f.email || c.email || "",
          address: f.address || c.address || "",
          area: c.area === "OUTSIDE_DHAKA" ? "OUTSIDE_DHAKA" : f.area,
        }));
      } catch {}
    })();
  }, [recoveryStage]);
  useEffect(() => {
    const p = form.phone.replace(/[\s-]/g, "");
    if (/^01[3-9]\d{8}$/.test(p)) setTrackingPhone(p);
  }, [form.phone]);

  useEffect(() => {
    if (!ready || !lines.length || busy || orderInFlight.current || ["loading", "choice"].includes(recoveryStage)) return;
    const phone = normalizeBDPhone(form.phone);
    if (!isValidBDPhone(phone) || form.name.trim().length < 3 || form.address.trim().length < 10) return;
    const key = getCaptureKey(); if (!key) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      if (orderInFlight.current) return;
      captureRequest.current = controller;
      setCaptureStatus("Saving checkout…");
      try {
        const response = await fetch("/api/checkout/start", { method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal, keepalive: true, body: JSON.stringify({
          captureKey: key, revision: nextCaptureRevision(),
          items: lines.map(l => ({ productId: l.productId, variantId: l.variantId || null, qty: l.qty, isGift: l.isGift || undefined, giftPromotionId: l.promotionId, giftTierIndex: l.tierIndex, giftSlotKey: l.slotKey, giftValue: l.giftValue })),
          phone, name: form.name.trim(), address: form.address.trim(), email: form.email.trim(),
          area: form.area, notes: form.notes, couponCode: applied?.code || null,
        }) });
        const saved = await response.json();
        if (!response.ok) throw new Error();
        setCaptureStatus(saved.closed ? "" : "Checkout saved");
      } catch { if (!controller.signal.aborted) setCaptureStatus("Could not save cart changes. You can still try placing your order."); }
    }, 800);
    const saveOnLeave = () => {
      if (orderInFlight.current || controller.signal.aborted) return;
      const body = JSON.stringify({ captureKey: key, revision: nextCaptureRevision(), items: lines.map(l => ({ productId: l.productId, variantId: l.variantId || null, qty: l.qty, isGift: l.isGift || undefined, giftPromotionId: l.promotionId, giftTierIndex: l.tierIndex, giftSlotKey: l.slotKey, giftValue: l.giftValue })), phone, name: form.name.trim(), address: form.address.trim(), email: form.email.trim(), area: form.area, notes: form.notes, couponCode: applied?.code || null });
      navigator.sendBeacon?.("/api/checkout/start", new Blob([body], { type: "application/json" }));
    };
    window.addEventListener("pagehide", saveOnLeave);
    return () => { clearTimeout(timer); controller.abort(); window.removeEventListener("pagehide", saveOnLeave); };
  }, [ready, lines, form.phone, form.name, form.address, form.email, form.area, form.notes, applied?.code, busy, recoveryStage]);

  const recoveryBanner = recoveryStage !== "idle" ? (
    <div className={"recovery-banner " + (recoveryStage === "error" ? "error" : "")} role="status" aria-live="polite">
      <p>{recoveryStage === "loading" ? "Restoring your saved cart…" : recoveryMessage}</p>
      {recoveryWarnings.length > 0 && <ul>{recoveryWarnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>}
      {pendingRecovery && <div className="recovery-actions">
        <button type="button" className="abtn primary" onClick={() => applyRecovery(pendingRecovery)}>Restore saved cart</button>
        <button type="button" className="abtn" onClick={() => { setPendingRecovery(null); setRecoveryToken(null); recoveryActive.current = false; setRecoveryStage("kept"); setRecoveryMessage("Your current cart was kept."); }}>Keep current cart</button>
      </div>}
    </div>
  ) : null;

  if (!ready || recoveryStage === "loading") {
    return (
      <div className="container" aria-busy="true">
        {recoveryBanner}
        <div className="cart-head" style={{ margin: "26px 0 18px" }}><div className="sk-line" style={{ width: 190, height: 26, margin: 0 }} /></div>
        {[0, 1].map((i) => (
          <div key={i} style={{ display: "flex", gap: 14, padding: "14px 0", borderBottom: "1px solid var(--line)" }}>
            <div className="sk-block" style={{ width: 78, height: 104, margin: 0, flex: "none" }} />
            <div style={{ flex: 1 }}>
              <div className="sk-line" style={{ width: "52%", margin: "6px 0" }} />
              <div className="sk-line" style={{ width: "26%", margin: "6px 0" }} />
              <div className="sk-line" style={{ width: "18%", margin: "6px 0" }} />
            </div>
          </div>
        ))}
        <div className="sk-line" style={{ width: 150, height: 30, margin: "22px 0 0" }} />
        <span className="sr-only">Loading your cart…</span>
      </div>
    );
  }
  if (lines.length === 0 && !busy) {
    return (
      <div className="container">
        {recoveryBanner}
        <div className="empty" style={{ padding: "130px 20px" }}>
          <h3>Nothing to check out</h3>
          <p>Your cart is empty.</p><br /><Link className="btn" href="/products">Browse Products</Link>
        </div>
      </div>
    );
  }

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const applyCoupon = async () => {
    if (!coupon.trim() || cbusy || busy) return;
    setCBusy(true);
    try {
      const r = await fetch("/api/coupon", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: coupon.trim(), subtotal, phone: normalizeBDPhone(form.phone) || undefined }) });
      const j = await r.json();
      if (r.ok && j.valid) { setApplied(j); toast(`Coupon ${j.code} applied ✓`); } else { setApplied(null); toast(j.error || "Invalid coupon"); }
    } catch { toast("Network error"); }
    setCBusy(false);
  };

  const validate = (): boolean => {
    const e: any = {};
    if (!form.name.trim() || form.name.trim().length < 3) e.name = "Please enter your full name";
    const normalizedPhone = normalizeBDPhone(form.phone);
    if (!isValidBDPhone(normalizedPhone)) e.phone = "Enter a valid BD mobile number (01676450711 or +8801676450711)";
    if (!form.address.trim() || form.address.trim().length < 10) e.address = "Please enter your full address (house, road, area)";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const placeOrder = async () => {
    if (busy || cbusy || !codEnabled || recoveryStage === "choice") return;
    if (!validate()) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    orderInFlight.current = true; captureRequest.current?.abort(); setBusy(true);
    const eventId = purchaseEvent.current || (purchaseEvent.current = newEventId());
    try {
      const r = await fetch("/api/checkout", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form, phone: normalizeBDPhone(form.phone), paymentMethod: payment,
          captureKey: getCaptureKey(), recoveryToken: recoveryStage === "restored" ? recoveryToken : undefined,
          couponCode: applied?.code || null, purchaseEventId: eventId,
          attribution: captureAttribution(),
          items: lines.map((l) => ({ productId: l.productId, variantId: l.variantId || null, qty: l.qty, isGift: l.isGift || undefined, giftPromotionId: l.promotionId, giftTierIndex: l.tierIndex, giftSlotKey: l.slotKey, giftValue: l.giftValue })),
        }),
      });
      const j = await r.json();
      if (r.ok) {
        clearCaptureKey(); clear();
        // Fire the browser Purchase only after the server confirms the committed order.
        // Its value and item data come from the server response, not cart/localStorage.
        // The matching authoritative CAPI event is sent by /api/checkout itself.
        // TEMPORARY BLOCK (this branch only, DO NOT MERGE TO MAIN): see lib/purchase-tracking.ts
        if (!j.reused && PURCHASE_TRACKING_ENABLED) {
          trackEvent("Purchase", {
            value: Number(j.total),
            currency: "BDT",
            content_type: "product",
            content_ids: Array.isArray(j.contentIds) ? j.contentIds : [],
            contents: Array.isArray(j.contents) ? j.contents : [],
            num_items: Number(j.numItems) || 0,
          }, { eventId });
        }
        router.push(`/order/success?code=${encodeURIComponent(String(j.code || ""))}&total=${encodeURIComponent(String(j.total ?? ""))}`);
      } else {
        toast(j.error || "Could not place order");
        if (j.errors) setErrors(j.errors);
        orderInFlight.current = false; setBusy(false);
      }
    } catch {
      toast("Network error — please try again");
      orderInFlight.current = false; setBusy(false);
    }
  };

  return (
    <div className="co-page">
      <div className="co-shell">
        {recoveryBanner}
        <h1 className="co-title">Place Order</h1>

        {/* Contact */}
        <section className="co-section">
          <h2 className="co-h2">Contact</h2>
          <div className="field">
            <label htmlFor="co-phone" className="co-label">Phone number<span className="co-req">*</span></label>
            <div className="co-phone-row">
              <button type="button" className="co-cc" aria-label="Country code Bangladesh">
                <span className="co-flag">🇧🇩</span> (+88)
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              <input
                id="co-phone"
                type="tel"
                value={form.phone}
                onChange={(e) => set("phone", e.target.value)}
                placeholder="1XXXXXXXXX"
                inputMode="numeric"
                autoComplete="tel"
                required
                aria-invalid={Boolean(errors.phone) || undefined}
                aria-describedby={errors.phone ? "co-phone-err" : undefined}
                className="co-input co-input-phone"
              />
            </div>
            {errors.phone && <div className="err" id="co-phone-err">{errors.phone}</div>}
          </div>
          <div className="field">
            <label htmlFor="co-email" className="co-label">Email address <span className="co-opt">(optional)</span></label>
            <input
              id="co-email"
              type="email"
              value={form.email}
              onChange={(e) => set("email", e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              aria-invalid={Boolean(errors.email) || undefined}
              className="co-input"
            />
            {errors.email && <div className="err">{errors.email}</div>}
          </div>
        </section>

        {/* Personal Info */}
        <section className="co-section">
          <h2 className="co-h2">Personal Info</h2>
          <div className="field">
            <label htmlFor="co-name" className="co-label">Full Name<span className="co-req">*</span></label>
            <input
              id="co-name"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder=""
              autoComplete="name"
              required
              aria-invalid={Boolean(errors.name) || undefined}
              className="co-input"
            />
            {errors.name && <div className="err">{errors.name}</div>}
          </div>
          <div className="field">
            <label htmlFor="co-address" className="co-label">Address<span className="co-req">*</span></label>
            {/* A BD delivery address is never one line (house, road, area, thana, district) and the
                old single-line input hid everything past the first few words. A textarea of the
                same styling gives three lines up front and still grows if the shopper needs more. */}
            <textarea
              id="co-address"
              value={form.address}
              onChange={(e) => set("address", e.target.value)}
              placeholder="House / flat, road, area, thana, district"
              autoComplete="street-address"
              required
              rows={3}
              aria-invalid={Boolean(errors.address) || undefined}
              className="co-input co-textarea co-address"
            />
            {errors.address && <div className="err">{errors.address}</div>}
          </div>
          <div className="field">
            <label className="co-label">Delivery zone<span className="co-req">*</span></label>
            <div className="co-pills" role="radiogroup" aria-label="Delivery zone">
              <button
                type="button"
                role="radio"
                aria-checked={form.area === "INSIDE_DHAKA"}
                className={"co-pill" + (form.area === "INSIDE_DHAKA" ? " on" : "")}
                onClick={() => set("area", "INSIDE_DHAKA")}
              >Dhaka</button>
              <button
                type="button"
                role="radio"
                aria-checked={form.area === "OUTSIDE_DHAKA"}
                className={"co-pill" + (form.area === "OUTSIDE_DHAKA" ? " on" : "")}
                onClick={() => set("area", "OUTSIDE_DHAKA")}
              >Outside Dhaka</button>
            </div>
            {errors.area && <div className="err">{errors.area}</div>}
          </div>
        </section>

        {/* Cart items card */}
        <section className="co-card">
          <ComboOffer compact />
          {lines.map((l) => (
            <div className="co-item" key={l.key}>
              <img
                src={imgSrc(l.image, 200) || l.image}
                srcSet={imgSrcSet(l.image, [200, 300])}
                sizes="72px"
                alt=""
                width={72}
                height={86}
                loading="lazy"
                decoding="async"
              />
              <div className="co-item-mid">
                <div className="co-item-title">{l.title}</div>
                {(l.size || l.color) && (
                  <div className="co-item-variant">
                    {l.size && <span className="co-size-badge">{l.size}</span>}
                    {l.color && <span className="co-variant-dot">{l.color}</span>}
                  </div>
                )}
                <div className="co-item-qtyrow">
                  {l.isGift ? (
                    <span className="gift-note">Free gift — 1 pc</span>
                  ) : (
                    <div className="co-qty" aria-label={`Quantity: ${l.qty}`}>
                      <button type="button" onClick={() => setQty(l.key, l.qty - 1)} aria-label={`Decrease ${l.title} quantity`}>−</button>
                      <span>{l.qty}</span>
                      <button type="button" onClick={() => setQty(l.key, l.qty + 1)} aria-label={`Increase ${l.title} quantity`}>+</button>
                    </div>
                  )}
                </div>
              </div>
              <div className="co-item-right">
                <div className="co-item-price">BDT {l.isGift ? <><s className="gift-was">{Number(l.giftValue || 0).toLocaleString("en-IN")}</s> <b className="gift-free">FREE</b></> : (l.price * l.qty).toLocaleString("en-IN")}</div>
                {!l.isGift && <div className="co-item-bdt-sub">BDT {(l.price * l.qty).toLocaleString("en-IN")}</div>}
                <button type="button" className="co-trash" onClick={() => remove(l.key)} aria-label={`Remove ${l.title}`}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>
                </button>
              </div>
            </div>
          ))}
          <Link href="/products" className="co-add-more"><span>+</span> Add more items</Link>
        </section>

        {/* Promo + totals card */}
        <section className="co-card">
          <div className="co-coupon-row">
            <input placeholder="Promo Code" value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} disabled={busy} aria-label="Promo code" className="co-input co-coupon-input" />
            <button className="co-apply" onClick={applyCoupon} type="button" disabled={busy || cbusy || !coupon.trim()} aria-busy={cbusy || undefined}>
              {cbusy && <span className="spinner" aria-hidden="true" />} {cbusy ? "Checking" : "Apply"}
            </button>
          </div>
          {applied && (
            <div className="coupon-applied">
              <span className="promo-badge ok">Coupon <b>{applied.code}</b> applied{discount > 0 && <> · −৳{discount.toLocaleString("en-IN")}</>}</span>
              <button type="button" className="promo-remove" onClick={() => { setApplied(null); setCoupon(""); }} aria-label="Remove coupon">×</button>
            </div>
          )}
          {captureStatus && <p className="checkout-capture-status" aria-live="polite">{captureStatus}</p>}
          <div className="co-totals">
            <div className="co-total-row"><span>Subtotal</span><span>BDT {subtotal.toLocaleString("en-IN")}</span></div>
            {discount > 0 && <div className="co-total-row co-discount"><span>Discount ({applied.code})</span><span>−BDT {discount.toLocaleString("en-IN")}</span></div>}
            <div className="co-total-row"><span>Delivery{form.area ? "" : " (select zone)"}</span><span>BDT {ship.toLocaleString("en-IN")}</span></div>
            <div className="co-total-row"><span>Tax (0%)</span><span>BDT 0</span></div>
            <div className="co-total-row co-total-final"><span>Total</span><span>BDT {total.toLocaleString("en-IN")}</span></div>
          </div>
        </section>

        {/* Add note */}
        <section className="field">
          <label htmlFor="co-notes" className="co-label">Add note</label>
          <textarea
            id="co-notes"
            value={form.notes}
            onChange={(e) => set("notes", e.target.value)}
            placeholder="Delivery instructions, preferences..."
            rows={4}
            className="co-textarea"
          />
        </section>

        <button className="co-submit" onClick={placeOrder} disabled={busy || cbusy || !codEnabled || recoveryStage === "choice"} aria-busy={busy || undefined}>
          {busy && <span className="spinner" aria-hidden="true" />}
          <span>{busy ? "Processing order…" : "Place order"}</span>
        </button>

        {!codEnabled && <p className="co-disabled-msg">Cash on delivery is currently unavailable.</p>}
      </div>
    </div>
  );
}
