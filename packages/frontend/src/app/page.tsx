"use client";

import { useRef } from "react";
import Link from "next/link";
// Auto-redirect to /dashboard for logged-in visitors is intentionally
// disabled for now so the landing page is previewable while logged in.
// Re-enable: restore `useEffect` (react), `useRouter` (next/navigation),
// `useAuth` (@/lib/auth-context), and the effect below.
import { LandingNav } from "@/components/landing/nav";
import { Reveal } from "@/components/landing/reveal";
import { Counter } from "@/components/landing/counter";
import { HeroGrid } from "@/components/landing/hero-grid";
import { FaqAccordion } from "@/components/landing/faq-accordion";
import { ScrollProgressPanels } from "@/components/landing/scroll-progress-panels";

const SECTION_IDS = ["hero", "features", "pricing", "integrations", "faq"];

const FAQ_ITEMS = [
  {
    question: "Which chains and protocols are supported?",
    answer:
      "Base only, for now. On Base we track your token trades, Aerodrome/Uniswap liquidity pool positions, and Aave + Morpho lending positions for loan safety alerts.",
  },
  {
    question: "How is my profit and loss calculated?",
    answer:
      "Each time you buy a token, we record the purchase as its own lot — price paid, amount bought, date. When you sell, we match against your oldest purchases first (the standard tax-time method). Your profit or loss is the actual difference between what you paid and what you sold for, not a rough estimate.",
  },
  {
    question: "What happens if I exceed my plan's wallet limit?",
    answer:
      "Linking a new wallet past your plan's limit is blocked with a clear message before anything happens — no silent failures, no surprise charges. Upgrade any time to raise the limit.",
  },
  {
    question: "Is my wallet data read-only?",
    answer:
      "Yes. We only read public on-chain data for the addresses you link or choose to monitor. There's no wallet connection that can sign or move funds — this tool never has custody or transaction authority.",
  },
  {
    question: "Do you offer a free plan?",
    answer:
      "Yes — one linked wallet, daily sync, current value tracking, no credit card required. Paid plans add more wallets, faster sync, alert delivery, and full profit/loss history export.",
  },
];

function LandingPageContent() {
  const heroRef = useRef<HTMLElement>(null);

  return (
    <div className="luminary">
      <svg className="luminary-grain" width="100%" height="100%">
        <filter id="luminaryGrain">
          <feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves={5} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#luminaryGrain)" />
      </svg>
      <div className="luminary-atmosphere" />

      <LandingNav />
      <ScrollProgressPanels sectionIds={SECTION_IDS} />

      <main className="luminary-main">
        {/* Hero */}
        <section className="luminary-hero" id="hero" ref={heroRef}>
          <HeroGrid heroRef={heroRef} />
          <div className="luminary-hero-badge">
            <div className="luminary-hero-badge-dot" />
            <span>Now in Public Beta</span>
          </div>
          <h1>
            Wallet tracking that <em>actually shows your numbers</em>
          </h1>
          <p className="luminary-hero-sub">
            Real profit/loss on every trade, pool performance vs. just holding, and loan safety alerts for Base —
            not just a current-value snapshot like the free trackers.
          </p>
          <div className="luminary-hero-ctas">
            <Link href="/login" className="luminary-btn-primary">
              Get Started
            </Link>
            <a href="#features" className="luminary-btn-secondary">
              See How It Works
            </a>
          </div>
          <div className="luminary-hero-metrics">
            <div className="luminary-metric">
              <div className="luminary-metric-value">
                <Counter target={3} decimals={0} />
                <span>+</span>
              </div>
              <div className="luminary-metric-label">Protocols Tracked</div>
            </div>
            <div className="luminary-metric">
              <div className="luminary-metric-value">
                <Counter target={100} decimals={0} />
                <span>%</span>
              </div>
              <div className="luminary-metric-label">Read-Only Access</div>
            </div>
            <div className="luminary-metric">
              <div className="luminary-metric-value">
                <Counter target={1} decimals={0} />
              </div>
              <div className="luminary-metric-label">Chain, Done Right</div>
            </div>
          </div>
        </section>
      </main>

      <main className="luminary-main">
        {/* Features */}
        <section className="luminary-section" id="features">
          <div className="luminary-feature">
            <Reveal>
              <div className="luminary-feature-visual">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/landing-feature-network.jpg" alt="Network of connected blockchain nodes" />
              </div>
            </Reveal>
            <Reveal>
              <div>
                <div className="luminary-feature-number">01</div>
                <p className="luminary-section-tag">Real Profit & Loss</p>
                <h2 className="luminary-section-title">
                  What you actually made, <strong>not just what it&apos;s worth now</strong>
                </h2>
                <p className="luminary-section-body">
                  Every time you buy a token, we record the price you paid. When you sell, your profit or loss is the
                  real difference — matched against your oldest purchases first, the same way accountants do it at tax
                  time. Not an estimate. Not average cost. The actual number.
                </p>
              </div>
            </Reveal>
          </div>

          <div className="luminary-feature reverse">
            <Reveal>
              <div className="luminary-feature-visual">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/landing-feature-gradient.jpg" alt="Abstract gradient representing liquidity flow" />
              </div>
            </Reveal>
            <Reveal>
              <div>
                <div className="luminary-feature-number">02</div>
                <p className="luminary-section-tag">Pool Profit & Loss</p>
                <h2 className="luminary-section-title">
                  Did the pool actually beat <strong>just holding?</strong>
                </h2>
                <p className="luminary-section-body">
                  Every pool position is compared against what you&apos;d have if you&apos;d simply held the same tokens. The
                  difference — what pooling cost or gained you versus holding — shows up as its own number, separate
                  from the fees you earned.
                </p>
              </div>
            </Reveal>
          </div>

          <div className="luminary-feature">
            <Reveal>
              <div className="luminary-feature-visual luminary-feature-visual-abstract">
                <div className="luminary-feature-abstract-readout">
                  <div className="luminary-feature-abstract-value">1.18</div>
                  <div className="luminary-feature-abstract-label">Loan safety score</div>
                </div>
              </div>
            </Reveal>
            <Reveal>
              <div>
                <div className="luminary-feature-number">03</div>
                <p className="luminary-section-tag">Loan Safety Alerts</p>
                <h2 className="luminary-section-title">
                  Get warned <strong>before you get liquidated</strong>
                </h2>
                <p className="luminary-section-body">
                  When you borrow against your crypto on Aave or Morpho, a safety score tracks how close you are to
                  forced liquidation. We watch it for you and alert you while there&apos;s still time to add collateral
                  or pay down the loan.
                </p>
              </div>
            </Reveal>
          </div>
        </section>

        <div className="luminary-divider" />

        {/* Pricing teaser */}
        <section className="luminary-section luminary-section-center" id="pricing">
          <Reveal>
            <p className="luminary-section-tag">Simple Pricing</p>
          </Reveal>
          <Reveal delay={1}>
            <h2 className="luminary-section-title">
              Free to start, <strong>upgrade when you need more</strong>
            </h2>
          </Reveal>
          <Reveal delay={2}>
            <p className="luminary-section-body">One linked wallet and daily sync, free, forever. No credit card.</p>
          </Reveal>
          <Reveal delay={3} className="luminary-pricing-teaser">
            <Link href="/pricing" className="luminary-btn-primary">
              See Plans &amp; Pricing
            </Link>
          </Reveal>
        </section>

        <div className="luminary-divider" />

        {/* Ecosystem / integrations — real protocols + roadmap items */}
        <section className="luminary-section luminary-section-center" id="integrations">
          <Reveal>
            <p className="luminary-section-tag">Built On</p>
          </Reveal>
          <Reveal delay={1}>
            <h2 className="luminary-section-title">
              Reads directly from <strong>the protocols you use</strong>
            </h2>
          </Reveal>
          <Reveal delay={2}>
            <p className="luminary-section-body">No middleware, no manual entry — on-chain data, read directly.</p>
          </Reveal>

          <Reveal delay={3} className="luminary-integrations-grid">
            {["Base", "Aerodrome", "Aave", "Morpho", "Telegram (soon)", "CSV Export (soon)"].map((name) => (
              <div key={name} className="luminary-integration-item">
                <div className="luminary-integration-icon">◆</div>
                <div className="luminary-integration-name">{name}</div>
              </div>
            ))}
          </Reveal>
        </section>

        <div className="luminary-divider" />

        {/* FAQ */}
        <section className="luminary-section luminary-section-center" id="faq">
          <Reveal>
            <p className="luminary-section-tag">Frequently Asked</p>
          </Reveal>
          <Reveal delay={1}>
            <h2 className="luminary-section-title">
              Questions we hear <strong>most often</strong>
            </h2>
          </Reveal>
          <Reveal delay={2}>
            <FaqAccordion items={FAQ_ITEMS} />
          </Reveal>
        </section>

        {/* Footer CTA */}
        <section className="luminary-footer-cta" id="cta">
          <Reveal>
            <p className="luminary-section-tag">Ready to Start</p>
          </Reveal>
          <Reveal delay={1}>
            <h2 className="luminary-section-title">
              See your real numbers
              <br />
              <strong>starting today</strong>
            </h2>
          </Reveal>
          <Reveal delay={2}>
            <p className="luminary-section-body">Free plan. No credit card. Cancel anytime.</p>
          </Reveal>
          <Reveal delay={3} className="luminary-footer-ctas">
            <Link href="/login" className="luminary-btn-primary">
              Get Started
            </Link>
            <Link href="/pricing" className="luminary-btn-secondary">
              View Pricing
            </Link>
          </Reveal>

          <div className="luminary-footer-bar">
            <div className="luminary-footer-brand">Prime Metrics</div>
            <div className="luminary-footer-links">
              <Link href="/privacy">Privacy</Link>
              <Link href="/terms">Terms</Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

export default function LandingPage() {
  return <LandingPageContent />;
}
