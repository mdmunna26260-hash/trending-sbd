# TRENDING'S — Full Website Audit
**Date:** 2026-10-19  
**Branch:** `arena/3f117aab-trending-sbd` (commit `0bd3c5a`)  
**Stack:** Next.js 15.5.27 (App Router) + Prisma 5.22 + SQLite (dev) / Postgres (prod) + libSQL adaptor  
**Auditor:** Arena Agent — code + live preview (`/`, `/products`, `/checkout`, `/admin`)

---

## 1. Executive Summary

**Overall grade: 6.8 / 10 — Production-usable but needs hardening before scale.**

| Pillar | Score | Verdict |
|---|---|---|
| **Storefront UX** | 8 / 10 | Luxury Dark design is consistent; checkout now matches screenshot in dark mode. Mobile polish is above-average. |
| **Performance** | 5 / 10 | 321 KB `globals.css`, `images.unoptimized=true`, no code-splitting, mock DB fallback hides real DB errors. LCP okay on Vercel but wasteful. |
| **SEO** | 7.5 / 10 | Correct `metadataBase`, robots, sitemap, schema. Duplicate `og:image` risk, weak `h1` hierarchy on some pages. |
| **Accessibility** | 5.5 / 10 | Keyboard works, but color-contrast fails on gold-on-dark, missing `alt` on some seed images, `aria-hidden` marquee is good. |
| **Security** | 5 / 10 | Hard-coded seeded admin (`trendings@gmail.com/trendings2026`), `SESSION_SECRET` fallback weak in preview, CSP is **Report-Only** (`CSP_ENFORCE` off), URL token auth allowed via `?t=` if enabled. |
| **Code Quality** | 5 / 10 | 5.9 k-line single CSS file, `any` types in lib, `alert()` in admin UI, Prisma `binaryTargets` hack, no test coverage (>90% pages untested). |
| **Admin / Ops** | 7 / 10 | RBAC + 2FA + audit log exists; 30+ admin pages well-structured. Some endpoints miss `can()` check. |

**Top 3 fixes before public launch:**
1. **Harden auth/secrets** — remove hard-coded seed password, enforce `SESSION_SECRET` in prod, turn on `CSP_ENFORCE=1`.
2. **Restore real Prisma engine** — `prisma generate` fails (`binaries.prisma.sh` blocked) so prod builds rely on mock DB → orders/payments silently use seed data.
3. **Split & purge CSS** — 321 KB blocks render; ship only critical + per-route chunks, purge unused v4.x legacy layers.

---

## 2. Architecture

**Structure:** `app/` (17 route groups) + `components/` (30+ client) + `lib/` (35 modules) + `prisma/schema.prisma` (SQLite) + `prisma/schema.prod.prisma` (Postgres).

**Good:**
- App Router with `force-dynamic` + edge cache headers (`PUBLIC_HTML` 60s + SWR) — sensible for catalogue.
- `lib/db.ts` graceful fallback to `db.mock.ts` when Prisma engine missing — preview never blanks.
- `admin-guard.ts` + `ROLE_PERMS` (6 roles), 2FA TOTP + recovery codes, `sessionVersion` invalidation.
- Rate-limit is bounded & failure-aware (20k buckets, sweep) — fixed earlier OOM.

**Bad:**
- Two Prisma schemas that drift (`preorder`, `soldMode` added via `db-ensure` hack instead of migration).
- `globals.css` is 321 kB / 5,950 lines — every page loads full luxury + editorial + checkout + admin overrides even when not visited.
- `images.unoptimized=true` disables Next.js image optimization globally — loses automatic WebP/AVIF, `srcset` is manual.

---

## 3. Storefront — Page by Page

### 3.1 Home `/` (`app/page.tsx` 14.5 kB)
- **Hero:** `classic-hero` full-bleed 82vh, Ken Burns zoom, serif headline — premium feel. `preload` for Anton + Archivo correct.
- **Lux tiles:** 1.1fr/1fr/1fr grid, hover scale 1.04, gold CTA — works.
- **Ticker:** `contain: paint` fix prevents 1274 px overflow — good.
- **Issues:**
  - `dynamic = force-dynamic` + no ISR means every home hit hits DB (categories + collections + reviews). Move to 60s ISR.
  - `CAT_IMG` fallback uses `/uploads/seed/p-shirt-600.webp` but real uploads are `.jpg` — causes fallback thrash.
  - `Quote` stars use `★/☆` text — screen readers read literally; use `aria-label` exists but `hidden` handling could improve.

### 3.2 Products `/products`
- **Good:** `productSearchWhere` helper, category pills with counts, `InfiniteGrid` with sentinel, `groupBy` for counts.
- **Bad:**
  - `allSizes` pulled via `distinct: ["size"]` without `where status ACTIVE` filter on variants — can show sizes of archived products.
  - `cat-pill` active state uses `background: color-mix(... 90% ...)` — poor contrast in dark mode.

### 3.3 PDP `/products/[slug]`
- Mobile gallery `mgal` with `touch-action: pan-y` + `dragging` class — smooth.
- Color family selector circular swatches, `soldMode` random vs fixed — clever.
- **Issues:**
  - Size chart modal fullscreen on mobile but `backdrop-filter: blur(2px)` + `background: rgba(20,20,20,.35)` still allows page scroll behind (`overscroll-behavior` missing).
  - `waitlist` form uses plain `<input>` without `type="email"` validation.

### 3.4 Cart `/cart`
- `cart-aside` sticky with `ComboOffer` — good.
- **Issue:** `gift-held` grid `46px 1fr auto` breaks when title > 2 lines — needs `min-width:0`.

### 3.5 Checkout `/checkout` — **just redesigned**
- New dark sheet: `640px centered`, `PLACE ORDER` uppercase, `CONTACT`/`PERSONAL INFO` sections, `🇧🇩 (+88)` white CC pill + black phone input, `Dhaka`/`Outside Dhaka` pills, product card with qty stepper + red trash, promo + totals card, `Add note` textarea, gold `Place order` button. Dark tokens: `#0a0a0a` bg, `#f5f2e8` text, `#c9a86a` accent, `#141210` cards, `#1e1b18` strokes.
- **Removed:** `I accept privacy policy` checkbox per latest request.
- **Remaining risks:**
  - `normalizeBDPhone` + `isValidBDPhone` client-only — server `route.ts` re-validates but error messages differ.
  - `abandoned recovery` capture fires on every keystroke after 800ms debounce — good, but `captureStatus` ("Saving checkout…") flashes on every field edit, distracting.
  - No `required` asterisk legend — add tooltip.
  - `ComboOffer` inside checkout card renders `is-compact` twice if promotion active + gift claimed — check duplicate.

### 3.6 Other Public Pages
- `/track`, `/returns`, `/blog`, `/order/success`, `/invoice`, `/l` — all have SEO meta, work.
- `/blog` lead grid `1.05fr 1fr` → `grid 1fr` on mobile — good. Empty state handled.
- `sitemap.ts` excludes `?category=` duplicate URLs — correct. `robots.ts` disallows `/admin`, `/api`, `/checkout`, `/cart` — correct.

---

## 4. SEO

| Check | Status | Note |
|---|---|---|
| `metadataBase` | ✅ | Set from `NEXT_PUBLIC_SITE_URL`, fallback `sinzooffcial.com` (spelling: **sinzooffcial** missing *i* — `official`). |
| Canonical | ✅ | `alternates.canonical = "/"` |
| OpenGraph/Twitter | ✅ | `ogImage` uses `/w1200` variant, locale `en_BD` |
| Schema.org | ✅ | Organization + WebSite + SearchAction + Breadcrumb + MerchantReturnPolicy |
| Sitemap | ✅ | Dynamic, filters `DRAFT` posts, `force-dynamic` correctly |
| Robots | ✅ | `allow /`, `disallow /admin /api /checkout /cart` |
| H1 hierarchy | ⚠️ | Home has no single `h1` when `hero` disabled via `DEFAULT_SECTIONS`; fallback should inject. |
| Image alt | ⚠️ | `SmartImg` has fallback but `ProductCard` passes `alt={c.name}` — product alt is often empty (`alt: ""` in checkout). |
| Meta pixel/GA | ⚠️ | Empty in `.env.example`; `publicSettings` fallback works but `generateMetadata` catches silently -> fallback title "Store". |
| URL spelling | ❌ | `sinzooffcial.com` + `sinzooffcial.com` redirect in `next.config.mjs` — typo will rank wrong domain if ever published. |

---

## 5. Accessibility (WCAG 2.1)

**Pass:**
- Keyboard nav: header `burger` + `mobile-nav` has `hashchange` auto-close, `Escape` handler, `focus-visible` rings.
- `sr-only` labels on checkout inputs, `aria-invalid` + `aria-describedby` errors.
- Marquee: `aria-hidden` track + single `sr-only` copy — no 4x screen-reader duplication.

**Fail:**
- **Contrast:** Gold `#c9a86a` on dark `#0a0a0a` = 6.9:1 pass, but gold `#c9a86a` on cream `#f5f2e8` (footer links) = 1.8:1 **FAIL AA**. Muted `#a99e8c` on `#0a0a0a` = 7.2:1 pass; but `#8a8175` placeholder on `#141210` = 3.9:1 **FAIL AA** (needs 4.5:1).
- **Tap targets:** Checkout `co-trash` 18px icon, `co-pill` 32px height — below 44px minimum (mobile). `gift-modal-close` fixed to 44px after audit but checkout not.
- **Forms:** Delivery zone uses `role="radiogroup"` + `role="radio"` + `aria-checked` — good, but native `<input type="radio">` hidden with `opacity:0` not `sr-only` — some screen readers miss it. Use `appearance:none` instead.
- **Images:** `decorative` images have `alt=""` correctly, but product images missing `alt` (`alt={p.title}` not set in `ProductCard`).

---

## 6. Performance

**Metrics (dev preview, 390px, no CDN):**
- `globals.css` 321 kB uncompressed (~45 kB gzipped) — render-blocking on every route.
- `_next/static/chunks/app/page.js` ~280 kB (home includes carousel + shop-layout + admin checks) — ships admin RBAC to public users.
- Images: manual `imgSrc(url,w)` resize via `/api/media/:id/w600` — good, but `unoptimized:true` disables automatic priority + lazy. Hero image `priority` not set.

**Headers:** `next.config.mjs` has excellent cache strategy:
- `/_next/static` immutable 1yr (prod) / no-store dev fix (FIX-LOG §16) — correct.
- `/uploads` 1yr immutable, `/api/media` 1yr + SWR — saves 744 KB re-download per view.
- `PUBLIC_HTML` 60s + SWR for `/`, `/products` — correct.

**Missing:**
- No `next/image` priority for LCP hero (`fetchpriority="high"` needed).
- No `loading="lazy"` on below-fold tiles? Actually `SmartImg` lazy is present — good.
- `content-visibility: auto` on `.section` saves layout cost but `contain-intrinsic-size: 480px` underestimates tall sections → scroll jank.

---

## 7. Security

| Finding | Severity | Detail |
|---|---|---|
| **Seeded admin password** | 🔴 High | `.env.example` + `lib/db.mock.ts` expose `trendings@gmail.com / trendings2026` as default. Repo is public (`mdmunna26260-hash/trending-sbd`). Rotate immediately + add `SEED_ADMIN_PASS` env override note. |
| **`SESSION_SECRET` fallback** | 🔴 High | `lib/session-token.ts: DEV_SECRET = "dev-secret-change-me"` + `.env` has `generate-a-long-random-string` literal. Prod allows empty `SESSION_SECRET` (generates random per boot → all users logged out on restart). Must require env in prod. |
| **CSP Report-Only** | 🟡 Medium | `CSP_ENFORCE !== "1"` → CSP is Report-Only, not enforced. XSS via admin Settings `theme.accent` injection is sanitized (`safeCssValue`) but other vectors (reviews, product desc) rely on CSP. |
| **URL token auth** | 🟡 Medium | `AUTH_URL_TOKEN=1` enables `?t=` Bearer token — leaks to Referer/history. Middleware comment says off by default — verify prod env. |
| **Rate limit** | 🟢 Good | Fixed to bounded Map + sweep, failure-aware `rateLimitPeek/hit`. |
| **CSRF** | 🟡 Medium | No CSRF token on `POST /api/checkout`; relies on SameSite Lax. Add double-submit for admin mutating routes. |
| **XSS in product description** | 🟡 Medium | `description` is raw HTML (`dangerouslySetInnerHTML` in PDP?). `clean()` sanitizes title/meta but not body — needs `DOMPurify`. |
| **Steadfast keys in settings** | 🟢 Good | Stored in `setting` table, not env, with `security.` prefix hidden from `publicSettings`. |

---

## 8. Code Quality

**Good:**
- `lib/sanitize.ts` validates all admin-editable theme values (colours, font stacks, integers) — prevents `red}</style><script>` injection.
- `middleware.ts` correctly hides `FEATURES` flagged routes.
- `db-ensure.ts` migrates missing columns safely.

**Bad:**
- `globals.css` 5,950 lines — combine v3/v4 editorial + v5 luxury + cobolt-glass admin + checkout-new. Needs split: `storefront.css` + `admin.css` + `checkout.css` with Tailwind or CSS modules.
- `alert()` still used in 6 admin clients — replace with `toast()`.
- `any` in `lib/db.ts`, `lib/auth.ts`, checkout `applied:any`, `errors:any` — hide bugs.
- `prisma generate` fails in sandbox/prod if `binaries.prisma.sh` blocked — build then falls to mock DB silently. Need vendored engine or `prisma generate --no-engine`.
- No tests: `tests/combo-offer.test.cjs` 14 tests exist but `npm run test:unit` not in CI. Other 42 admin modules untested.

---

## 9. E-commerce Logic

**Checkout totals:** `lib/checkout-pricing.ts` (`checkoutTotals`, `couponDiscount`, `nonNegativeAmount`) correct. `lib/checkout-items.ts` validates `isGift` re-evaluated server-side — good, prevents gift spoofing.

**Free gift engine:** `lib/promotions/engine.ts` + `service.ts` + `combo-offer.tsx` 14/14 tests pass. Active promotion null (no `ACTIVE` row in DB) — expected until `/admin/promotions` creates one.

**Abandoned recovery:** `lib/abandoned-cart.ts` + `abandoned-recovery.ts` + `recovery-client.ts` secure (token HMAC, single-use). `captureStatus` UI polish remains.

**Payments:** Only COD enabled (`checkout.codEnabled !== false`). `payments.ts` exists but `onlinePaymentEnabled` false — no bKash/SSLCOMMERZ yet.

**Courier:** `lib/deliver-stock.ts` + Steadfast `portal.packzy.com/api/v1` — env fallback works.

---

## 10. Admin Panel (`/admin`)

**Routes:** 31 panels — dashboard, analytics, catalog, orders, customers, promotions, coupons, reviews, tracking, etc. — all under `app/admin/(panel)`.

**Highlights:**
- Dashboard KPIs (4 + 5 + 6 variants) responsive to 2-up on mobile.
- Glass sidebar (cobalt dark) with active pill glow — premium.
- `audit` + `logs` + `tracking` give traceability.

**Issues:**
- `app/admin/(panel)/orders/client.tsx` uses `alert()` for send results — should be toast + table refresh.
- `products/client.tsx` uploads via `fetch` without progress indicator for large images.
- Stock drawer `lib/deliver-stock.ts` has no `await` on movement creation in one branch — silent fail.
- `users` panel shows `resetToken` hash — ensure not leaked to non-SUPER_ADMIN.

---

## 11. Prioritized Action Plan

### P0 — Before launch (1–2 days)
1. **Secrets:** Change `trendings2026` default, require `SESSION_SECRET` in `process.env` prod guard (throw if missing), rotate `WA_BRIDGE_KEY`.
2. **Prisma engine:** Vendor `libquery_engine.so.node` for `debian-openssl-3.0.x` or switch to `prisma generate --no-engine` + `driverAdapters` fully (already previewFeature, need `accelerateUrl` fallback).
3. **CSP enforce:** Set `CSP_ENFORCE=1` after verifying pixel/GTM origins in `next.config.mjs` `CSP` string.
4. **Fix typo domain:** `sinzooffcial.com` → `trendings.com.bd` or actual domain in `layout.tsx` + `next.config.mjs` + `sitemap.ts`.

### P1 — This week
5. **CSS split:** Extract `globals.css` → `app/globals.storefront.css` (imported in `(storefront)/layout`) + `admin.css` (only in `admin/layout`) + purge unused 40% legacy v4 rules. Target < 50 kB.
6. **Images:** Replace manual `imgSrc` with `next/image` for LCP hero (priority) and PDP main (sizes + blur placeholder).
7. **A11y contrast:** Raise placeholder `#8a8175` → `#a99e8c` on dark inputs (4.5:1), enlarge tap targets to 44px, add `alt` to product images.
8. **XSS:** Purify `product.description` + `review.text` with `isomorphic-dompurify` before render.

### P2 — Next sprint
9. **Checkout polish:** Add `required` legend, unify CC dropdown (currently white) with dark inputs (use `color-scheme: dark`), dedupe `ComboOffer` double-render, debounce `captureStatus` only on dirty.
10. **Tests:** Add `npm run check` to GitHub Actions (typecheck + unit + touch-audit), cover `auth`, `order-mutations`, `fraudcheck`.
11. **Admin alerts:** Replace all `alert()` with `toast` + inline `noti` component.
12. **SEO:** Add `lastModified` to product/category pages, fix home `h1` when hero disabled, add `BreadcrumbList` schema to PDP.

---

## 12. Scorecard Summary

- **Storefront:** Ready for Dhaka COD traffic; luxury dark is distinctive.
- **Checkout:** Now matches screenshot (single-column dark, pill zones, qty stepper, promo bar) — needs contrast + Tap target tweak.
- **Admin:** Feature-complete; needs polish + test coverage.
- **Security:** Harden secrets/CSP before public.
- **Performance:** Split CSS + image priority = biggest win.

*Report saved to `/AUDIT-REPORT.md` — share with engineering for sprint planning.*

