"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { imgSrc, imgSrcSet } from "@/components/img-src";

type Dims = { w: number; h: number };

type Props = {
  images: string[];
  /** Settings → Homepage. Every piece of hero copy is admin-editable; each falls back to the
   *  designed default when the field is left empty. */
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  ctaLabel?: string;
  offerLabel?: string;
  shopHref?: string;
  offerHref?: string;
  /** Intrinsic size of each slide (lib/hero-media.ts), same order as `images`. The banner height
   *  is written from this in the server HTML, so the box is already its final size on the first
   *  paint — no "short banner that doubles when the photo lands" (2026-10-30). `null` = unknown
   *  (remote URL): that slide measures itself once on load and the box follows. */
  dims?: (Dims | null)[];
};

const FALLBACK_AR = 16 / 9;

export default function HeroBanner({
  images,
  eyebrow,
  title,
  subtitle,
  ctaLabel,
  offerLabel,
  shopHref = "/products",
  offerHref = "/collections/best-sellers",
  dims,
}: Props) {
  const slides = images.length ? images : ["/uploads/seed/lux-hero.jpg"];
  /* Widths that exist on BOTH ladders (seed files 200…2000, /api/media variants 200…1200). The
     banner spans the viewport, so `sizes="100vw"` lets a phone fetch the 600px WebP instead of the
     full-size original — the 1400x769 seed banner is 47KB as a JPEG and 7.7KB at 600px. */
  const SLIDE_WIDTHS = [600, 1000, 1200];
  const [active, setActive] = useState(0);
  /* Ratios measured in the browser, keyed by src. Only written when the server-side ratio was
     missing or wrong, so a correctly configured hero never changes size after it boots. */
  const [measured, setMeasured] = useState<Record<string, number>>({});
  const [inView, setInView] = useState(true);
  const mediaRef = useRef<HTMLDivElement | null>(null);

  const ratioOf = (i: number) => {
    const src = slides[i] || "";
    if (measured[src]) return measured[src];
    const d = dims?.[i];
    if (d && d.w > 0 && d.h > 0) return d.w / d.h;
    return FALLBACK_AR;
  };
  const activeRatio = ratioOf(Math.min(active, slides.length - 1));

  /* Autoplay only while the banner is on screen: coming back to the top of the page used to find a
     different slide than the one you left. Nothing moves while the shopper reads the rest of the
     page, so scrolling back to the top always lands on the same, correctly sized banner. */
  useEffect(() => {
    const el = mediaRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => setInView(entries.some((e) => e.isIntersecting)), {
      threshold: 0.15,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (slides.length < 2 || !inView) return;
    const timer = window.setInterval(() => setActive((n) => (n + 1) % slides.length), 5000);
    return () => window.clearInterval(timer);
  }, [slides.length, inView]);

  /* Self-heal: if the box the server wrote does not match the photo that actually arrived (remote
     URL, replaced file, legacy media row with no width/height), take the real ratio from the image
     so the banner matches the photo exactly instead of cropping it. A 1% tolerance means an
     already-correct hero never resizes. */
  const onSlideLoad = (i: number, src: string) => (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (!img.naturalWidth || !img.naturalHeight) return;
    const ratio = img.naturalWidth / img.naturalHeight;
    setMeasured((prev) => {
      const known = prev[src] ?? ratioOf(i);
      if (Math.abs(known - ratio) / ratio < 0.01) return prev;
      return { ...prev, [src]: ratio };
    });
  };

  return <section className="lux-hero">
    <div className="lux-hero-inner">
      <div
        className="lux-hero-media"
        ref={mediaRef}
        style={{ "--hero-ar": String(activeRatio) } as CSSProperties}
      >
        {/* In-flow ratio spacer: it is what gives the banner its height, and it is plain CSS driven
            by the server-known ratio — no image decode, so the height cannot change mid-session.
            The slides sit absolutely on top of it, the copy shares the grid cell, so a long admin
            headline simply makes the cell (and the photo) a little taller. */}
        <div className="hero-ratio" aria-hidden="true" />
        {slides.map((src, i) => <img
          key={`${src}-${i}`}
          src={imgSrc(src, 1000) || src}
          srcSet={imgSrcSet(src, SLIDE_WIDTHS)}
          sizes="100vw"
          alt={i === 0 ? "New arrivals — the season's edit" : `New arrivals — slide ${i + 1}`}
          className={i === active ? "hero-slide active" : "hero-slide"}
          aria-hidden={i !== active}
          loading={i === 0 ? "eager" : "lazy"}
          decoding="async"
          onLoad={onSlideLoad(i, src)}
        />)}
        {slides.length > 1 && <div className="hero-slide-dots">{slides.map((_, i) => <button key={i} aria-label={`Show slide ${i + 1}`} aria-current={i === active} onClick={() => setActive(i)} />)}</div>}
      </div>
      <div className="lux-hero-copy">
        <div className="lux-hero-eyebrow">{eyebrow?.trim() || "The Collection"}</div>
        {/* Newlines from the admin textarea are honoured (.lux-hero h1 is white-space: pre-line) */}
        <h1>{title?.trim() || <><span>NEW</span><span className="gold">ARRIVALS</span></>}</h1>
        <div className="lux-hero-sub">{subtitle?.trim() || "Discover the Pre-Fall Season — refined silhouettes, breathable fabrics, crafted for Dhaka."}</div>
        <div className="lux-hero-actions">
          <Link className="lux-hero-btn" href={shopHref}>{ctaLabel?.trim() || "Shop All"}</Link>
          <Link className="lux-hero-btn lux-hero-btn-outline" href={offerHref}>{offerLabel?.trim() || "View Offer"}</Link>
        </div>
      </div>
    </div>
  </section>;
}
