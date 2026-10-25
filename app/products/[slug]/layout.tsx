import { loadClientPromotionConfig } from "@/lib/promotions/config-server";
import { PromotionConfigProvider } from "@/components/combo-offer";

/* Provides the PDP gift nudge with the same server-loaded offer config.
   ISR (not dynamic): the promo config is cached and refreshed in the background —
   a 60s-stale gift nudge is fine, and force-dynamic here made the whole PDP
   uncacheable no matter what the page itself asked for. */
export const revalidate = 60;

export default async function Layout({ children }: { children: React.ReactNode }) {
  const config = await loadClientPromotionConfig();
  return <PromotionConfigProvider config={config}>{children}</PromotionConfigProvider>;
}
