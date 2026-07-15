import { LandingNav } from "@/components/landing/nav";

export default function TermsPage() {
  return (
    <main className="px-4 pb-20 pt-32 sm:px-6 lg:px-8">
      <LandingNav />
      <div className="mx-auto max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight text-ivory">Terms of Service</h1>
        <p className="mt-2 text-sm text-slate-light">Last updated 2026.</p>

        <div className="mt-8 space-y-8 text-sm leading-6 text-slate-light">
          <section>
            <h2 className="text-base font-semibold text-ivory">What the service does</h2>
            <p className="mt-2">
              Prime Metrics reads public on-chain data for wallet addresses you provide and shows your real profit/loss
              on trades, how your pool positions compare to just holding, and loan safety alerts. It is a
              read-only monitoring tool — it never holds custody of funds and cannot initiate transactions.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-ivory">No financial advice</h2>
            <p className="mt-2">
              Figures shown (profit/loss, pool performance, loan safety scores) are calculated from on-chain data using
              documented methods, but they are informational only and not financial, tax, or investment advice.
              Verify anything tax-relevant with your own records or a professional before relying on it.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-ivory">Plan limits</h2>
            <p className="mt-2">
              Each plan has a linked-wallet limit and sync interval, shown on the{" "}
              <a href="/pricing" className="text-ivory underline hover:text-ivory-muted">
                Pricing
              </a>{" "}
              page. Exceeding your plan&apos;s wallet limit is blocked at the point of adding a new wallet.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-ivory">Service availability</h2>
            <p className="mt-2">
              This is an actively developed product currently in public beta. Features, sync intervals, and
              supported protocols may change as the product evolves.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-ivory">Contact</h2>
            <p className="mt-2">
              Questions about these terms:{" "}
              <a href="mailto:aj@rydermedia.com" className="text-ivory underline hover:text-ivory-muted">
                aj@rydermedia.com
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
