import { LandingNav } from "@/components/landing/nav";

export default function PrivacyPage() {
  return (
    <main className="px-4 pb-20 pt-32 sm:px-6 lg:px-8">
      <LandingNav />
      <div className="mx-auto max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight text-ivory">Privacy Policy</h1>
        <p className="mt-2 text-sm text-slate-light">Last updated 2026.</p>

        <div className="mt-8 space-y-8 text-sm leading-6 text-slate-light">
          <section>
            <h2 className="text-base font-semibold text-ivory">Wallet data is read-only</h2>
            <p className="mt-2">
              Prime Metrics only reads public on-chain data for wallet addresses you link or choose to monitor —
              token transaction history, pool positions, and Aave/Morpho lending positions. We never request
              a signature, private key, or seed phrase, and the app has no ability to move funds or initiate
              transactions on your behalf.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-ivory">Account data we store</h2>
            <p className="mt-2">
              We store the account details you provide directly: email or username, a hashed password, optional
              profile fields (display name, avatar, bio, timezone, website), and the wallet addresses you add. We
              also store cached snapshots of on-chain data (balances, profit/loss, alert history) so the dashboard loads
              quickly without re-fetching from the chain on every visit.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-ivory">What we don&apos;t do</h2>
            <p className="mt-2">
              We don&apos;t sell account or wallet data to third parties, and we don&apos;t use it for advertising.
              Alert delivery (email or Telegram) uses the contact details you explicitly provide for that purpose.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-ivory">Deleting your account</h2>
            <p className="mt-2">
              Contact us at{" "}
              <a href="mailto:aj@rydermedia.com" className="text-ivory underline hover:text-ivory-muted">
                aj@rydermedia.com
              </a>{" "}
              to request account deletion, which removes your stored profile, linked-wallet, and alert data.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
