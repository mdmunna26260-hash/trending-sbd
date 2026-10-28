/* Browser events that may be forwarded to Meta CAPI.
   Purchase is deliberately excluded: only /api/checkout can emit it, after the
   order transaction commits, using server-derived totals and item details. */
export const BROWSER_CAPI_EVENTS = new Set([
  "ViewContent",
  "AddToCart",
  "InitiateCheckout",
  "AddPaymentInfo",
  "Search",
  "Lead",
]);

export function shouldForwardBrowserEventToCapi(name: unknown): boolean {
  return typeof name === "string" && BROWSER_CAPI_EVENTS.has(name);
}
