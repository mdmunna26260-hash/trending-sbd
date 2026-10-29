"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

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
};

export default function HeroBanner({
  images,
  eyebrow,
  title,
  subtitle,
  ctaLabel,
  offerLabel,
  shopHref = "/products",
  offerHref = "/collections/best-sellers",
}: Props) {
  const slides = images.length ? images : ["/uploads/seed/lux-hero.jpg"];
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (slides.length < 2) return;
    const timer = window.setInterval(() => setActive((n) => (n + 1) % slides.length), 5000);
    return () => window.clearInterval(timer);
  }, [slides.length]);
  return <section className="lux-hero">
    <div className="lux-hero-inner">
      <div className="lux-hero-media">
        {/* In-flow copy of the first slide. It is the element that sets the banner's height, so the
            photo is shown at its own aspect ratio (whole banner visible) instead of being cropped
            into a fixed 30vh strip. Hidden from AT and non-interactive; the visible slides sit on
            top of it, absolutely positioned at exactly the same box. The copy is stacked in that
            same grid cell, so it overlays the photo on phones exactly like it does on desktop. */}
        <img className="hero-sizer" src={slides[0]} alt="" aria-hidden="true" decoding="async" fetchPriority="high" />
        {slides.map((src, i) => <img key={`${src}-${i}`} src={src} alt="New arrivals — luxury" className={i === active ? "hero-slide active" : "hero-slide"} aria-hidden={i !== active} loading={i === 0 ? "eager" : "lazy"} />)}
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
