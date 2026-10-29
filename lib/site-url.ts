/* One canonical site origin for anything that leaves the app: robots.txt, sitemap.xml, JSON-LD,
   og:url, canonical links and share links.

   WHY: those call sites each had their own fallback. Most used https://trendingsbd.com, but
   robots.ts and sitemap.ts fell back to http://localhost:3000 — so a deploy that was missing
   NEXT_PUBLIC_SITE_URL served "Sitemap: http://localhost:3000/sitemap.xml" and a sitemap full
   of localhost URLs to Google. Nothing errors, the store just quietly stops being indexed.
   There is now one fallback, and it is the real domain. */
export const FALLBACK_SITE_URL = "https://trendingsbd.com";

export function siteBase(): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL || "").trim();
  return (configured || FALLBACK_SITE_URL).replace(/\/+$/, "");
}
