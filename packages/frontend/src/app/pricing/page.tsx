"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { LandingNav } from "@/components/landing/nav";
import type { SubscriptionPlan } from "@/lib/types";

const PLAN_ORDER: SubscriptionPlan["code"][] = ["free", "pro", "max"];

const PLAN_BLURB: Record<SubscriptionPlan["code"], string> = {
  free: "Track profit/loss and get loan safety alerts on one wallet.",
  pro: "For active wallets that need real-time sync and alert delivery.",
  max: "For whales and teams running many wallets across Base.",
};

function featuresFor(plan: SubscriptionPlan): string[] {
  const features: string[] = [
    `${plan.walletLimit} linked wallet${plan.walletLimit === 1 ? "" : "s"}`,
    plan.syncIntervalMinutes ? `Sync every ${plan.syncIntervalMinutes} min` : "Daily sync",
    plan.alertsEnabled ? "Loan safety alerts" : "No alerts",
    plan.fullPnlEnabled ? "Full profit/loss history" : "Current value only",
  ];
  if (plan.historyDays) features.push(`${plan.historyDays} days of history`);
  if (plan.exportsEnabled) features.push("CSV export for tax records");
  if (plan.advancedAnalyticsEnabled) features.push("Advanced analytics");
  return features;
}

export default function PricingPage() {
  const [plans, setPlans] = useState<SubscriptionPlan[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<SubscriptionPlan[]>("/api/plans")
      .then((res) => setPlans(res))
      .catch(() => setError("Couldn't load plans right now."));
  }, []);

  const ordered = plans
    ? [...plans].sort((a, b) => PLAN_ORDER.indexOf(a.code) - PLAN_ORDER.indexOf(b.code))
    : null;

  return (
    <main className="flex-1 bg-white/5 px-4 pb-14 pt-32 sm:px-6 lg:px-8">
      <LandingNav />
      <div className="mx-auto max-w-5xl">
        <div className="mb-10 text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-ivory sm:text-4xl">Plans</h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-slate-light sm:text-base">
            Know your real profit/loss, how your pools are actually performing, and get alerted before your loans get liquidated.
          </p>
        </div>

        {error && <p className="text-center text-sm text-red-400">{error}</p>}
        {!error && !ordered && <p className="text-center text-sm text-slate-warm">Loading plans…</p>}

        {!error && ordered && (
          <div className="grid gap-5 sm:grid-cols-3">
            {ordered.map((plan) => {
              const isPro = plan.code === "pro";
              return (
                <div
                  key={plan.code}
                  className={`flex flex-col rounded-2xl border bg-panel p-6 backdrop-blur-xl ${
                    isPro ? "border-silver/50 ring-1 ring-silver/30" : "border-panel-border"
                  }`}
                >
                  {isPro && (
                    <span className="mb-3 w-fit rounded-full bg-gradient-to-br from-silver to-slate-light px-2.5 py-0.5 text-[11px] font-medium text-app-bg-deep">Most popular</span>
                  )}
                  <h2 className="text-lg font-semibold tracking-tight text-ivory">{plan.name}</h2>
                  <p className="mt-1 text-sm text-slate-light">{PLAN_BLURB[plan.code]}</p>
                  <p className="mt-4 text-3xl font-semibold tracking-tight text-ivory">
                    {plan.priceUsdc > 0 ? `$${plan.priceUsdc}` : "Free"}
                    {plan.priceUsdc > 0 && <span className="text-sm font-normal text-slate-warm">/mo</span>}
                  </p>

                  <ul className="mt-6 flex-1 space-y-2.5 text-sm text-ivory-muted">
                    {featuresFor(plan).map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <span className="mt-0.5 text-slate-warm">·</span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>

                  {plan.code === "free" ? (
                    <Link
                      href="/login"
                      className="mt-6 block rounded-xl border border-panel-border px-3 py-2.5 text-center text-sm font-medium text-ivory transition-colors hover:bg-white/5"
                    >
                      Get started
                    </Link>
                  ) : (
                    <a
                      href="mailto:aj@rydermedia.com?subject=Upgrade%20to%20Prime%20Metrics%20Pro"
                      className="mt-6 block rounded-xl bg-gradient-to-br from-silver to-slate-light px-3 py-2.5 text-center text-sm font-medium text-app-bg-deep transition-colors hover:brightness-110"
                    >
                      Contact us
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <p className="mt-10 text-center text-xs text-slate-warm">
          Already have an account? <Link href="/login" className="font-medium text-slate-light hover:text-ivory">Log in</Link>
        </p>
      </div>
    </main>
  );
}
