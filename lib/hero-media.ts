import path from "node:path";
import { db } from "./db";

/* Intrinsic size of every hero slide.

   WHY THIS EXISTS: the homepage banner is sized from the slides' own aspect ratio (that is what
   lets the photo appear in full instead of being cropped into a fixed strip). The size has to be
   known on the SERVER, because the banner's height is written into the first HTML byte as a CSS
   aspect-ratio. Everything else — a hidden <img> that reports its natural size after decode, a
   16:9 guess — makes the banner change height mid-session: the shopper sees a short banner on the
   first paint, the photo lands, and the hero doubles in height and re-crops itself. That is the
   "half hero after scrolling back to the top" bug (2026-10-30).

   So: ask the database (uploaded media stores width/height on the primary row), then the local
   file on disk (public/uploads), then sharpen the bytes themselves if a legacy row lost its
   columns. Only a truly unknown remote URL falls back to 16:9, and the client re-measures that
   one image and corrects the box once. */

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

export const DEFAULT_HERO_DIMS = { w: 1600, h: 900 };

type Dims = { w: number; h: number };

/* Per-process memo: the homepage is cached at the edge, so a handful of sharp header reads per
   cache-miss is fine, but re-reading on every render would not be. */
const CACHE = new Map<string, Dims | null>();

async function sharpMeta(bytes: Buffer | string): Promise<Dims | null> {
  try {
    const sharp = (await import("sharp")).default;
    const meta = await sharp(bytes).metadata();
    if (meta.width && meta.height) return { w: meta.width, h: meta.height };
  } catch {}
  return null;
}

/* public/uploads/... → real pixel size. sharp only parses the header, so this is cheap; the catch
   covers the (real) case of a deployment where the upload predates the current filesystem. */
async function probeLocalUpload(src: string): Promise<Dims | null> {
  const clean = decodeURIComponent(src.split("?")[0] || "");
  if (!clean.startsWith("/uploads/") || clean.includes("..")) return null;
  return sharpMeta(path.join(process.cwd(), "public", clean));
}

/* /api/media/<id> rows that somehow lost width/height (rows written before those columns, or by
   an older importer): read the stored bytes and measure them. */
async function probeMediaRow(id: string): Promise<Dims | null> {
  const row = await db.media.findUnique({ where: { id }, select: { data: true } }).catch(() => null);
  if (!row?.data) return null;
  return sharpMeta(Buffer.from(row.data as any));
}

export async function heroImageDims(url?: string | null): Promise<Dims> {
  return (await heroImageDimsOrNull(url)) || DEFAULT_HERO_DIMS;
}

export async function heroImageDimsOrNull(url?: string | null): Promise<Dims | null> {
  const src = String(url || "").split("?")[0].trim();
  if (!src) return null;
  if (CACHE.has(src)) return CACHE.get(src) || null;

  let out: Dims | null = null;
  const media = src.match(/^\/api\/media\/([a-z0-9]+)$/i);
  if (media) {
    const row = await db.media
      .findUnique({ where: { id: media[1] }, select: { width: true, height: true } })
      .catch(() => null);
    if (row?.width && row?.height) out = { w: row.width, h: row.height };
    else out = await probeMediaRow(media[1]);
  } else if (SEED_DIMS[src]) {
    out = SEED_DIMS[src];
  } else if (src.startsWith("/uploads/")) {
    out = await probeLocalUpload(src);
  }

  CACHE.set(src, out);
  return out;
}

/* One call for the whole slideshow: every slide gets its own ratio, so a portrait banner and a
   landscape banner can live in the same hero without either one being cropped. */
export function heroSlidesDims(urls: string[]): Promise<(Dims | null)[]> {
  return Promise.all(urls.map((u) => heroImageDimsOrNull(u).catch(() => null)));
}
