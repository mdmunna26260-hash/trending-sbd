/* TEMPORARY: Purchase tracking is temporarily BLOCKED on this branch only.
   DO NOT MERGE TO MAIN.
   Set to true to re-enable Meta Purchase (browser pixel + server CAPI).
   When false:
   - app/api/checkout/route.ts skips server-side CAPI Purchase
   - app/checkout/page.tsx skips browser Purchase (Meta + GA4 + dataLayer)
   - app/api/track/event/route.ts ignores incoming Purchase events
   Order creation, WhatsApp, email and admin notification are unaffected. */
export const PURCHASE_TRACKING_ENABLED = false;
