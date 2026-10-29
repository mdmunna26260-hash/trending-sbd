import { MetadataRoute } from "next";
import { siteBase } from "@/lib/site-url";
export default function robots(): MetadataRoute.Robots {
  return {
    /* /invoice and /order carry a customer's order (and the invoice gate takes the phone in the
       query string); /account and /login are per-visitor. None of them should ever be indexed or
       crawled — a shared invoice link must not end up in a search result. */
    rules: [{
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/api", "/checkout", "/cart", "/account", "/login", "/invoice", "/order", "/track"],
    }],
    // never localhost: a missing env var used to publish "Sitemap: http://localhost:3000/..."
    sitemap: siteBase() + "/sitemap.xml",
  };
}
