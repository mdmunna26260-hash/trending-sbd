/**
 * PROMOTIONS — server → client config bridge
 *
 * The storefront used to POST its cart to /api/promotions/evaluate on every
 * change. That made the whole gift panel depend on a network round trip: one
 * hiccup and the shopper saw nothing at all.
 *
 * Instead the server now hands the browser the ACTIVE promotion config (plain
 * JSON) and the browser runs the very same pure engine locally. No fetch, no
 * failure mode, instant panel. The checkout still re-validates server-side, so
 * nothing about the trust model changes.
 */
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import { loadActivePromotion } from "./repository";
import { toEnginePromotion } from "./repository";

export type ClientPromotionConfig = {
  /** EnginePromotion with ISO date strings (or null when no offer is running). */
  promotion: any | null;
  /** productId → categoryId; only filled when the scope needs categories. */
  categories: Record<string, string>;
};

/** Serialises dates so the payload survives the server→client boundary. */
function serialize(promotion: unknown) {
  return JSON.parse(JSON.stringify(promotion));
}

/* Cached for 60s: cart, checkout and every PDP layout call this on each render, and it
   costs 1-2 Postgres round-trips. A gift offer that is a minute stale is harmless —
   checkout re-evaluates the promotion server-side before it charges anyone. */
const loadCached = unstable_cache(
  async () => loadClientPromotionConfigUncached(),
  ["client-promo-config-v1"],
  { revalidate: 60, tags: ["promotions"] }
);

export function loadClientPromotionConfig(): Promise<ClientPromotionConfig> {
  return loadCached();
}

async function loadClientPromotionConfigUncached(): Promise<ClientPromotionConfig> {
  try {
    const promotion = await loadActivePromotion();
    if (!promotion) return { promotion: null, categories: {} };

    let categories: Record<string, string> = {};
    if (promotion.eligibilityScope === "CATEGORIES") {
      const rows = await db.product.findMany({ where: { status: "ACTIVE" }, select: { id: true, categoryId: true } });
      categories = Object.fromEntries(rows.filter((r) => r.categoryId != null).map((r) => [String(r.id), String(r.categoryId)]));
    }
    return { promotion: serialize(promotion), categories };
  } catch {
    /* DB hiccup: the shop still renders, the gift panel simply stays off. */
    return { promotion: null, categories: {} };
  }
}

/** Exported for the admin preview bridge (same serialisation rules). */
export { serialize as serializePromotion, toEnginePromotion };
