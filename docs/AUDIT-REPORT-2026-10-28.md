# E-commerce audit report — 2026-10-28

**Repository:** `mdmunna26260-hash/trending-sbd`
**Branch:** `arena/508b52d6-trending-sbd`
**Audit baseline:** `aa4743502473a50d725051c248e00d31debcbd44`
**Overall release recommendation:** **NO-GO / BLOCKED** — several high-risk code fixes were made and unit/static/local HTTP checks ran, but the production build, database-backed E2E, real browser/device, Meta Events Manager, staging load, and live deployment checks could not be completed safely in this environment.

This is an incremental, evidence-based audit of the available checkout, not a claim that every production feature has been proven. The supplied website/deployment/repository URL fields were placeholders. No live domain, staging credentials, production DB access, Meta access, or approval to make production changes was supplied. No production service was accessed or changed.

## 1. Executive summary

### Work completed

- Inspected the Next.js App Router application, API routes, SQLite/PostgreSQL Prisma schemas, env *names* (values redacted/not read), Docker/VPS deployment files, CI workflow, existing audit records, and tests.
- Discovered **167 source route patterns**: 56 pages, 109 API handlers, and 2 metadata routes. The route-by-route inventory is [`audit-route-inventory-2026-10-28.csv`](./audit-route-inventory-2026-10-28.csv). **26 received limited local HTTP checks; 141 remain NOT TESTED.** This was a local development preview using the mock DB, not the live store.
- Reproduced and fixed a mobile-touch CSS contract failure, stale touch-audit expectations, public CAPI Purchase injection/duplication, phone-in-URL exposure, inaccurate COD `AddPaymentInfo` tracking, production mock-DB fail-open behavior, and unsafe production/remote seed defaults.
- Updated Next.js and Nodemailer to patch releases indicated by `npm audit`; the final dependency audit reports zero advisories.
- No real customer data, production database, order, coupon, shipment, Meta event, or deployment was used. No schema migration or environment change was applied.

### Blocking issues

1. Prisma engine downloads require `binaries.prisma.sh`, which is unreachable in this environment. Prisma Client generation failed. `npm run build` now correctly fails fast at generation rather than continuing with a mock fallback. Type-checking also cannot complete because the generated Prisma model/type declarations are absent.
2. No isolated seeded SQLite/PostgreSQL database or test account was available, so mutating smoke/API/recovery suites and checkout/order/inventory workflows were not run.
3. No Chromium, Firefox, WebKit, Playwright/Puppeteer, Lighthouse, or real device was available. The test-touch script is a source/gesture-math audit, **not** browser/device verification.
4. No staging host/resources/traffic profile, Meta Pixel/CAPI credentials or Events Manager access, or live website URL was supplied. Load/capacity and live tracking results are therefore **NOT TESTED**.
5. No consent-management implementation was found in the inspected tracking code. Whether consent is legally required depends on the shop's target jurisdictions and policy; obtain a compliance decision before enabling production advertising tags.

## 2. Audit plan and execution

| Priority | Planned audit | Result |
|---|---|---|
| P0 | Inspect code, schema, config, deployment and establish a clean branch baseline | **PASS** — clean working tree at audit start; Arena's fixed session branch is the dedicated checkpoint. No branch switch or commit was made. |
| P0 | Review production data-integrity/auth, seed and Purchase-tracking paths; fix confirmed issues | **PASS (code changes)** — see §6; regression tests added. Runtime DB and Meta service retests remain blocked. |
| P1 | Run installed project tests, dependency audit, and local route smoke checks | **PARTIAL** — 171 unit tests, 55 touch checks, dependency audit and 26 limited route checks passed. Build/typecheck blocked on Prisma generation. |
| P1 | Run all HTTP+DB integration and checkout/order/inventory scenarios on isolated test DB | **BLOCKED** — no generated Prisma client or isolated test DB; no mutating command was aimed at a live system. |
| P1 | Browser/device/viewport and accessibility/SEO/Core Web Vitals checks | **BLOCKED / NOT TESTED** — no browser automation or Lighthouse tooling available. |
| P1 | Meta Pixel/CAPI live event and dedup verification | **CODE-LEVEL ONLY** — configured IDs/tokens absent from this environment; Events Manager/Pixel Helper unavailable. |
| P2 | Staging load test and capacity measurements | **NOT TESTED** — staging host, actual CPU/RAM/DB pool limits, workload profile, and approval unavailable. |
| P2 | Production release/deployment | **NOT PERFORMED** — requires the user's review and explicit approval. |

## 3. Architecture and deployment observations

- **Application:** Next.js App Router, React 18, TypeScript, 56 page routes plus 109 API route handlers. Storefront, checkout, tracking, admin, WhatsApp/courier and recovery features are present in source.
- **Database:** Prisma; development schema is SQLite (`prisma/schema.prisma`), production schema is PostgreSQL (`prisma/schema.prod.prisma`). No `prisma/migrations` history was found; schema deployment uses `db push` and repo-specific additive DDL. No database was opened or migrated in this audit.
- **Documented hosting:** Docker/VPS (Dokploy-compatible) with PostgreSQL 16. Compose source specifies 896 MiB app and 512 MiB DB memory limits, Node heap 768 MiB, PostgreSQL max_connections 60, and no explicit CPU limit. These are repository configuration values, **not** measurements of a currently deployed host. The actual deployment platform and live limits are unconfirmed.
- **CI:** the inspected GitHub workflow builds/pushes a container on `main`; it does not run the project's tests. No CI run was requested or triggered from this audit branch.
- **Environment/secrets:** `.env.example` was inspected with secret values redacted. No `.env` file was present. No production credentials were read. Meta Pixel/CAPI, GA4, courier and mail services cannot be verified without the relevant configuration and access.

## 4. Route audit

The CSV inventory records every discovered source route and uses `PASS`, `NOT TESTED`, or a qualified limited-pass label. Dynamic routes are templates; a sample slug/code does not prove every record or authorization path.

- Local read-only GET smoke checks ran against the development preview with mock data. Representative storefront pages, product pages, collections, returns, blog empty state, tracking, cart, checkout, customer account/login, combo, order-success, invalid invoice form, sitemap, robots, and 404 returned their expected basic page/status.
- `/api/health`, `/api/search`, and `/api/promotions/active` returned 200 in the mock preview. Unauthenticated GETs to `/api/admin/orders` and `/api/admin/products` returned **401**. Admin page requests returned Next.js streaming HTTP 200 responses containing login redirect markup; these are not unconditional 307 responses. The private-data confidentiality boundary was not independently verified.
- `/api/track/order` returned **405** for GET as expected; its POST lookup was not tested.
- No checkout submission, admin mutation, customer lookup, database write, or external integration call was made.
- **26/167** route patterns have limited local evidence; **141/167 are NOT TESTED**. Live URLs and authenticated workflows remain blocked.

## 5. Responsive, interaction, accessibility and performance checks

- `npm run test:touch`: **PASS, 55/55** source/gesture-math checks after updating stale assertions to the current dot-based carousel implementation. This includes tap-versus-swipe rules, vertical scrolling, CSS `touch-action`, and hover geometry rules.
- A code-confirmed unguarded `.lux-tile:hover` image transform was wrapped in `@media (hover: hover)` to avoid touch-only hover geometry changes.
- The test does **not** emulate a finger, render a viewport, or validate real Safari/Chrome. No screenshots were taken.
- Requested viewport matrix — all **NOT TESTED**: 320×568; 360×800; 375×812; 390×844; 430×932; 768×1024; 1024×768; 1280×800; 1440×900; 1920×1080.
- Chromium, Firefox, WebKit, iPhone-style/Android-style touch emulation, physical device, keyboard/screen reader, contrast, Lighthouse, LCP, INP, CLS, layout overflow, and asset loading: **NOT TESTED**.

## 6. Confirmed findings and changes

| Severity | Evidence / root cause | Change | Verification / remaining risk |
|---|---|---|---|
| **Critical — production data-integrity risk** | `lib/db.ts` caught Prisma initialization errors and selected the mock DB even when `NODE_ENV=production`. A failed real DB client could make order flows appear available while persisting only in-memory demo data. | Production now fails closed and does not import/use the mock DB. Build no longer echoes that it will proceed with mock DB after `prisma generate` fails. | Unit harness verifies production throw and development-only fallback. Actual production Prisma/PostgreSQL startup **NOT TESTED**. |
| **High — order/tracking integrity** | Public `/api/track/event` accepted `Purchase` and forwarded client-controlled totals/IDs to CAPI; `/api/checkout` already emitted the authoritative server Purchase. This enabled forged/duplicate CAPI Purchases and relied on downstream deduplication. | Public browser event forward policy excludes `Purchase`; only the committed-order checkout path sends CAPI Purchase. Browser Purchase now fires only after checkout returns success, uses server-derived total/items and the same event ID. Re-used orders do not refire it. | Added tests for event policy, data source, and URL behavior. No Meta request/Event Manager verification; CAPI idempotency/network result **NOT TESTED**. |
| **Medium — PII in URL** | Checkout appended the customer's phone (`ph`) to the order-success query string, exposing it to history, URL logs and referrer propagation. | Removed phone, product IDs, event ID and count from the success URL. Push opt-in now reads the existing local tracking phone only when needed. The success page no longer triggers a Purchase from query parameters. | Regression test asserts URL fields/tracker are absent; local success route returned 200. Browser history/referrer behavior **NOT TESTED**. Existing localStorage advanced matching remains subject to consent/privacy review. |
| **Medium — inaccurate event semantics** | The current checkout only supports COD, but emitted `AddPaymentInfo` when the shopper pressed Place Order without entering payment information. | Removed COD `AddPaymentInfo` emission. | Unit regression asserts it is absent from the COD checkout path. No live tracking verification. |
| **Medium — mobile interaction** | `.lux-tile:hover .lux-tile-img img` transformed a touch target without a hover-capability media query; static touch audit reproduced the contract violation. | Transform is now desktop/hover-only. Touch audit also updated to check current carousel dots instead of a removed segmented-progress component. | `npm run test:touch` now **55/55**. No mobile browser/device retest. |
| **High — shared/default seed credential risk** | Seeded admin passwords were fixed defaults and seed logs printed passwords; production/remote PostgreSQL seeding could create/update accounts using those defaults. | Production or remote-PostgreSQL seed now requires both explicitly configured, distinct-by-owner strong password values (minimum 16 chars); seed logs no passwords; docs no longer publish defaults. | `seed-safety` tests cover fail-closed and valid configuration. Seed was **not run** against any DB. Local development mock still contains demo authentication data and must never be used in production. |
| **High/Critical — vulnerable dependencies** | Initial `npm audit --omit=dev` found a critical Next.js advisory and moderate Nodemailer advisories for the locked versions. | Updated Next.js to 15.5.28 and Nodemailer to 10.2.1; lockfile updated. | Final `npm audit`: **0 vulnerabilities**. Runtime/build behavior is still gated by Prisma generation. |

No database schema, production environment, deployment, customer record, order, coupon, or inventory balance was changed.

## 7. E-commerce functional testing

| Workflow | Result |
|---|---|
| Browse → select size/variant → add to cart | **NOT TESTED end-to-end**; existing pure validation/touch unit tests only. |
| Quantity, removal, cart refresh/persistence | **NOT TESTED**. |
| Valid/invalid/expired/minimum-order coupons | **NOT TESTED against DB**; existing unit tests cover validator and pricing helpers. |
| Discounts, bundles, shipping totals | **NOT TESTED end-to-end**; existing unit tests cover pricing and promotion helpers. |
| COD order creation / order confirmation | **NOT TESTED**; no order placed. |
| Validation, invalid phone, duplicate submit | **NOT TESTED end-to-end**. |
| History/tracking/cancel/admin order update | **NOT TESTED**; no test order/account. |
| Concurrent stock/variant availability | **NOT TESTED**; no isolated database available. |
| Wishlist/account login/logout/session expiry | **NOT TESTED end-to-end**. |
| Customer-to-admin privilege separation | **PARTIAL**; unauthenticated admin API gates returned 401; authenticated role matrix not run. |
| Price tampering/coupon abuse/inventory transaction invariants | **PARTIAL static/unit only**; no HTTP/DB adversarial regression run. |

## 8. Meta Pixel / CAPI matrix

| Event | Source-level observation | Verified in Meta? |
|---|---|---|
| PageView | SPA route tracker dispatches browser event; public event endpoint logs but does not CAPI-forward PageView. | **NOT TESTED** |
| ViewContent | Product client emits on PDP. | **NOT TESTED** |
| Search | Search UI emits on chosen search action. | **NOT TESTED** |
| AddToCart | Cart add path emits product/quantity/value data. | **NOT TESTED** |
| InitiateCheckout | Checkout effect emits when ready with cart data. | **NOT TESTED** |
| AddPaymentInfo | Removed from COD-only checkout as not applicable. | **NOT TESTED** |
| Purchase | Server checkout emits after order commit; browser fires only after successful response using the same event ID; public analytics endpoint cannot CAPI-forward it. | **NOT TESTED** |
| Pixel/CAPI event ID deduplication | Code-level shared ID path inspected; browser and server payloads still require live confirmation. | **NOT TESTED** |

No Pixel ID, access token, Test Event Code, Meta Events Manager, or Pixel Helper was available. No test event was sent. Event consent requirements and the existing localStorage phone advanced matching require policy/legal confirmation before release.

## 9. Load, capacity and performance

- **Load test:** **NOT TESTED**; no staging environment, resource telemetry, traffic mix, or approval. No concurrency, throughput, latency percentiles, error rates, database pool saturation, CPU/RAM, event-loop lag, or sustainability figure is claimed.
- Repository compose limits are configuration only, not measured capacity. Do **not** infer a safe concurrent-user or RPS target from them.
- **Performance/Lighthouse/Core Web Vitals:** **NOT TESTED**. Browser/Lighthouse tools and production CDN/image behavior were unavailable.
- Do not run the requested progressive VU plan until the staging DB, CPU/RAM caps, error/latency abort limits, and synthetic fixtures are confirmed.

## 10. Security, SEO and accessibility status

- **Security:** code-level review and existing unit regressions plus new fail-closed/seed/tracking tests. Non-destructive live authorization tests, rate-limit brute-force checks, CSRF/session cookie checks, upload/webhook attacks, and dependency-runtime tests are **NOT TESTED**. Production CSRF/CORS/header behavior is not confirmed at the actual edge.
- **Privacy:** PII query issue fixed. No consent-management control was located in the inspected analytics path; legal/applicability review is **BLOCKED** pending owner decision.
- **SEO:** robots and sitemap endpoints returned HTTP 200 in the mock preview; titles and selected page content rendered. Full canonical/structured-data/link redirect audit is **NOT TESTED**.
- **Accessibility:** semantic source inspection only; keyboard/screen-reader and measured contrast are **NOT TESTED**.

## 11. Checks and results

| Check | Result |
|---|---|
| `npm run test:unit` | **PASS — 171/171** |
| `npm run test:touch` | **PASS — 55/55** |
| `npm audit` | **PASS — 0 vulnerabilities** |
| `node --check prisma/seed.js` + `node --check prisma/seed-safety.js` | **PASS** |
| `git diff --check` | **PASS** |
| Local development HTTP smoke | **PARTIAL PASS** — 26 source route patterns with limited status/content evidence; mock data only; details in CSV. |
| `npm run typecheck` | **BLOCKED/FAIL** — generated Prisma model/type exports are absent after engine download was blocked; resulting errors are not evidence of app logic failures, but typecheck remains unverified. |
| `npm run build` | **BLOCKED/FAIL** — fail-fast Prisma generation cannot retrieve engine checksum/binary from `binaries.prisma.sh`; Next production build could not complete. A prior attempt before fail-fast cleanup compiled Next bundles but stopped in type validation because generated Prisma types were absent. |
| `npm run lint` | **BLOCKED** — `next lint` opens an interactive ESLint setup prompt; repository has no ESLint config. No lint result is claimed. |
| `npm run test:api`, `npm run test:recovery`, `npm test` | **NOT RUN** — require a running app/isolated DB; the smoke test can create demo orders. No DB fixture was available and no mutations were attempted. |
| Browser/visual tests | **NOT TESTED** — no browser automation executable or package installed. |
| Docker/PostgreSQL runtime | **NOT TESTED** — Docker unavailable; no staging DB. |

## 12. Remaining issues and blockers

1. Build/generate/typecheck must be rerun in an environment that can generate Prisma Client from the approved production schema. Do not restore the former mock-DB build fallback.
2. Run seeded SQLite API/smoke and regression suites only against an isolated, disposable test database. Then run a staging PostgreSQL integration pass because SQLite does not prove PostgreSQL transaction/locking behavior.
3. Supply a staging URL, test admin account/role, test products/variants/coupons, a safe test DB, and explicit authorization for browser workflows. No live customer/order testing.
4. Supply a browser-capable runner for Chromium, Firefox, WebKit, all requested viewport sizes, touch emulation, screenshots, axe/Lighthouse, and browser network inspection. Physical-device verification remains separate.
5. Confirm Meta Pixel ID, CAPI token/Test Event Code and access to Events Manager; use only approved test events. Obtain the consent/privacy decision before enabling tracking.
6. Provide staging host CPU/RAM, database connection limits, observed production traffic mix and an approved maximum load profile before testing capacity.
7. Validate production runtime secrets, strong unique admin seed secrets, TLS/edge headers, backups and rollback plan in the actual deployment environment.

## 13. Changed files

- `.env.example`, `README.md` — remove published seed defaults; document production seed requirements.
- `app/api/checkout/route.ts`, `app/api/track/event/route.ts`, `app/checkout/page.tsx`, `app/order/success/page.tsx`, `app/order/success/tracker.tsx` (removed), `components/push-optin.tsx`, `lib/tracking-events.ts` — authoritative Purchase tracking, remove phone from URL, exclude public CAPI Purchase and COD AddPaymentInfo.
- `app/globals.css`, `scripts/touch-audit.mjs` — touch hover fix and align the static audit with current carousel-dots source.
- `lib/db.ts`, `lib/db.mock.ts` — production DB fail-closed and non-sensitive mock warning.
- `package.json`, `package-lock.json` — patched Next.js/Nodemailer; fail-fast Prisma generation.
- `prisma/seed.js`, `prisma/seed-safety.js` — production/remote seed password gate; no password logs.
- `tests/deployment-safety.test.cjs`, `tests/tracking-security.test.cjs`, `tests/regressions.test.cjs` — regression coverage and stale expectation corrected.
- `docs/audit-route-inventory-2026-10-28.csv` — source-discovered route evidence/status inventory.

## 14. Database/environment/deployment changes and rollback

- **Database migrations/schema:** none applied or created.
- **Production environment/secrets:** none read, changed, or deployed.
- **Production deployment:** none.
- **Rollback:** no database rollback is needed. Review this branch diff before merging. If the code is merged and a later issue requires rollback, revert the merge/change commit and redeploy the previous known-good artifact after verifying the dependency/security consequences. Do not roll back to vulnerable package versions without a security decision.

## 15. Release decision

**NO-GO for production release at this time.** The verified fixes should be retained for staging, but production readiness is not established while Prisma generation/typecheck/build, PostgreSQL/checkout regression, browser/device coverage, real Meta test events/consent, and measured staging capacity remain unverified. Before deployment, review this report and the diff, supply the missing staging/permissions, agree on risks and rollback, and explicitly approve the release. No deployment has occurred.
