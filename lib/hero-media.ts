import { db } from "./db";

/* Intrinsic dimensions of the first hero slide.

   WHY THIS EXISTS: the homepage banner takes its height from an in-flow copy of the first slide
   (see components/home/hero-banner.tsx), which is what lets the photo render at its own aspect
   ratio instead of being cropped. The side effect is that, until that image has decoded, the
   banner is 0px tall and everything below it jumps when it lands — a 700px layout shift right at
   the top of the page, i.e. on the LCP element.

   Declaring width/height on that <img> makes the browser reserve the right box before the bytes
   arrive. Uploaded media already stores its dimensions, and the bundled seed images are known
   constants, so almost every case is exact; an unknown remote URL falls back to 16:9 (the shape
   admin banners are designed in) rather than to 0px. */

const SEED_DIMS: Record<string, { w: number; h: number }> = {
  "/uploads/seed/hero.jpg": { w: 1400, h: 769 },
  "/uploads/seed/lux-hero.jpg": { w: 1408, h: 768 },
  "/uploads/seed/p-bag.jpg": { w: 800, h: 1200 },
  "/uploads/seed/p-coat.jpg": { w: 800, h: 1200 },
  "/uploads/seed/p-denim.jpg": { w: 800, h: 1200 },
  "/uploads/seed/p-dress.jpg": { w: 800, h: 1200 },
  "/uploads/seed/p-knit.jpg": { w: 800, h: 1200 },
  "/uploads/seed/p-shirt.jpg": { w: 800, h: 1200 },
  "/uploads/seed/p-tee.jpg": { w: 800, h: 1200 },
  "/uploads/seed/p-trousers.jpg": { w: 800, h: 1200 },
};

const DEFAULT_DIMS = { w: 1600, h: 900 };

export async function heroImageDims(url?: string | null): Promise<{ w: number; h: number }> {
  const src = String(url || "").split("?")[0];
  if (!src) return DEFAULT_DIMS;

  const media = src.match(/^\/api\/media\/([a-z0-9]+)$/i);
  if (media) {
    const row = await db.media
      .findUnique({ where: { id: media[1] }, select: { width: true, height: true } })
      .catch(() => null);
    if (row?.width && row?.height) return { w: row.width, h: row.height };
    return DEFAULT_DIMS;
  }

  return SEED_DIMS[src] || DEFAULT_DIMS;
}
