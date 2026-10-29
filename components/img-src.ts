/* Shared image-variant helpers — used by every storefront surface.
   /uploads/seed/x.jpg   → /uploads/seed/x-{w}.webp   (pre-generated)
   /api/media/{id}       → /api/media/{id}/w{w}        (on-the-fly variant)
   Tolerates cache-buster query strings (?v=…) on both URL kinds. */
const MEDIA_RE = /^(\/api\/media\/([a-z0-9]+))(\?.*)?$/i;

/* The ladder that actually exists on disk / can actually be rendered:
   seed files are pre-generated at 200·300·400·600·800·1000·1200·2000 and the /api/media
   variant route only builds VARIANT_WIDTHS (200…1200).

   WHY the snap matters: call sites used to pass whatever width they liked — the checkout
   thumbnail asked for 160, a category tile for 240 — and `imgSrc()` happily produced
   `/uploads/seed/p-shirt-160.webp`, which does not exist. The browser got a 404 and painted
   the broken-image icon in the cart line (seen 2026-10-29). Any width is now rounded UP to the
   next real rung, so a hand-written width can never point at a missing file again. */
const LADDER = [200, 300, 400, 600, 800, 1000, 1200] as const;

export function snapWidth(w: number): number {
  const n = Number(w);
  if (!Number.isFinite(n) || n <= 0) return LADDER[0];
  return LADDER.find((x) => x >= n) ?? LADDER[LADDER.length - 1];
}

export function imgSrc(url: string | undefined | null, w: number): string {
  if (!url) return "";
  const m = url.match(MEDIA_RE);
  if (m) return `/api/media/${m[2]}/w${snapWidth(w)}${m[3] || ""}`;
  if (/\/uploads\/seed\/[^?]*\.jpg/i.test(url)) return url.replace(/\.jpg(\?.*)?$/i, `-${snapWidth(w)}.webp$1`);
  return url;
}
export function imgSrcSet(url: string | undefined | null, ws: number[]): string | undefined {
  if (!url) return undefined;
  // snap first, then dedupe: [120, 200] used to announce two candidates that were the same
  // file (or one that did not exist) and a wrong "w" descriptor is worse than no srcset
  const snapped = Array.from(new Set(ws.map(snapWidth))).sort((a, b) => a - b);
  if (!snapped.length) return undefined;
  const m = url.match(MEDIA_RE);
  if (m) return snapped.map((w) => `/api/media/${m[2]}/w${w} ${w}w`).join(", ");
  if (/\/uploads\/seed\/[^?]*\.jpg/i.test(url)) {
    // .jpg(?query)? → -{w}.webp(?query) — the buster rides along on every candidate
    return snapped.map((w) => `${url.replace(/\.jpg(\?.*)?$/i, `-${w}.webp$1`)} ${w}w`).join(", ");
  }
  return undefined;
}

/* ---------------------------------------------------------------------------
   Placement rules — ONE place that decides how many pixels each surface shows.

   Without `sizes` a browser assumes the image spans the FULL viewport and picks
   the largest candidate: a 190px card was downloading a 1200px file (measured
   7-8x over-fetch on /products at 390px). Every <img> in the storefront now
   declares its rendered width and offers only the rungs it can actually use.

   The numbers mirror the real grid in globals.css:
     .shop-grid  2 cols (<900) · 3 cols (>=900) · 4 cols (>=1200) · 5 cols (>=1500)
     .pdp-gallery 72px thumbs + main column (1.1fr of the 1440px container)
   --------------------------------------------------------------------------- */
export const CONTAINER = "min(100vw, 1440px)";

/* product card / gallery slide inside a card */
export const CARD_WIDTHS = [200, 300, 400, 600, 800];
export const CARD_SIZES =
  `(max-width: 899px) calc(50vw - 22px), ` +
  `(max-width: 1199px) calc((${CONTAINER} - 320px) / 3), ` +
  `(max-width: 1499px) calc((${CONTAINER} - 340px) / 4), ` +
  `calc((${CONTAINER} - 350px) / 5)`;

/* product detail page hero (mobile full-bleed, desktop gallery column) */
/* Hero rungs stop at 1000 on purpose: it is 2.5x on a 390px phone and ~1.6x on a desktop
   gallery column, so the 1200 rung (69KB median, 389KB on noisy sources) only added weight.
   w1200 stays in the ladder for the social/og share image, which is fetched once by crawlers. */
export const PDP_WIDTHS = [400, 600, 800, 1000];
export const PDP_SIZES = `(max-width: 899px) 100vw, calc(52vw - 120px)`;

/* The hero of one PDP is rendered by THREE places, and they have to agree candidate-for-candidate
   or the browser downloads one file for the preload and a *different* one for the <img> (which is
   the opposite of a preload — it is pure waste):
     1. app/products/[slug]/page.tsx   — <link rel="preload"> in the head (server-rendered)
     2. app/products/[slug]/client.tsx — desktop gallery, shown at >= 900px
     3. components/mobile-gallery.tsx  — swipe gallery, shown at <= 899px
   All three therefore read PDP_WIDTHS + PDP_SIZES from here. PDP_SIZES covers both galleries on
   purpose: its <= 899px branch is exactly the mobile gallery's `100vw`, and its other branch is
   the desktop gallery's column width. PDP_SRC_WIDTH is the plain `src` every one of them declares
   for browsers without srcset support — the preload's `href` has to mirror it for the same reason. */
export const PDP_SRC_WIDTH = 800;

/* small square/portrait thumbs: PDP strip (72px), mobile strip (56px), cart rows (100px),
   checkout lines (52px), order rows (38px), colour swatches (44px) */
export const THUMB_WIDTHS = [200, 300];
