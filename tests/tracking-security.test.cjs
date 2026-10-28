const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loader } = require('./load-ts.cjs');

const { shouldForwardBrowserEventToCapi } = loader()('lib/tracking-events.ts');
const root = path.resolve(__dirname, '..');

 test('public browser analytics can never emit a CAPI Purchase', () => {
  assert.equal(shouldForwardBrowserEventToCapi('Purchase'), false);
  assert.equal(shouldForwardBrowserEventToCapi('PageView'), false);
  for (const event of ['ViewContent', 'AddToCart', 'InitiateCheckout', 'AddPaymentInfo', 'Search', 'Lead']) {
    assert.equal(shouldForwardBrowserEventToCapi(event), true, event);
  }
  assert.equal(shouldForwardBrowserEventToCapi({ name: 'Purchase' }), false);
});

test('checkout Purchase values are server-derived and the browser tracker is no longer URL-driven', () => {
  const checkoutApi = fs.readFileSync(path.join(root, 'app/api/checkout/route.ts'), 'utf8');
  const checkoutPage = fs.readFileSync(path.join(root, 'app/checkout/page.tsx'), 'utf8');
  const successPage = fs.readFileSync(path.join(root, 'app/order/success/page.tsx'), 'utf8');
  const trackingApi = fs.readFileSync(path.join(root, 'app/api/track/event/route.ts'), 'utf8');

  assert.match(checkoutApi, /sendCapi\(\{[\s\S]*?eventName:\s*"Purchase"[\s\S]*?eventId:\s*purchaseEventId/);
  assert.match(checkoutApi, /contentIds:\s*\[\.\.\.new Set\(contents\.map/);
  assert.match(checkoutPage, /trackEvent\("Purchase"/);
  assert.doesNotMatch(checkoutPage, /trackEvent\("AddPaymentInfo"/);
  assert.match(checkoutPage, /value:\s*Number\(j\.total\)/);
  assert.doesNotMatch(checkoutPage, /(?:&|\?)ph=/);
  assert.doesNotMatch(checkoutPage, /order\/success\?[^`]*\b(?:eid|ids|num|ph)=/);
  assert.doesNotMatch(successPage, /PurchaseTracker|searchParams\.(?:eid|ids|num|ph)/);
  assert.match(trackingApi, /shouldForwardBrowserEventToCapi\(name\)/);
});
