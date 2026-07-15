"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";

const LINKS = [
  { href: "/#features", label: "Features" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/#faq", label: "FAQ" },
];

export function LandingNav() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    function onScroll() {
      setScrolled(window.scrollY > 60);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      <nav className={`luminary-nav${scrolled ? " scrolled" : ""}`}>
        <Link href="/" className="luminary-nav-brand">
          <BrandMark className="luminary-nav-brand-mark" />
          Prime<span>Metrics</span>
        </Link>
        <ul className="luminary-nav-links">
          <li>
            <Link href="/">Home</Link>
          </li>
          {LINKS.map((l) => (
            <li key={l.href}>
              <a href={l.href}>{l.label}</a>
            </li>
          ))}
        </ul>
        <Link href="/login" className="luminary-nav-cta">
          Get Started
        </Link>
        <button
          type="button"
          className={`luminary-nav-toggle${menuOpen ? " active" : ""}`}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span className="luminary-toggle-bar" />
          <span className="luminary-toggle-bar" />
        </button>
      </nav>

      <div className={`luminary-mobile-menu${menuOpen ? " open" : ""}`}>
        <div className="luminary-mobile-menu-inner">
          <Link href="/" className="luminary-mobile-link" onClick={() => setMenuOpen(false)}>
            Home
          </Link>
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="luminary-mobile-link" onClick={() => setMenuOpen(false)}>
              {l.label}
            </a>
          ))}
          <Link href="/login" className="luminary-mobile-link" onClick={() => setMenuOpen(false)}>
            Get Started
          </Link>
        </div>
      </div>
    </>
  );
}
