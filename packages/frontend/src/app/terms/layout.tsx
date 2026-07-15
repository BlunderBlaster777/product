import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Terms for using Prime Metrics' wallet tracking, PnL, and risk-alert features.",
};

export default function TermsLayout({ children }: { children: ReactNode }) {
  return children;
}
