import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Free, Pro, and Max plans for wallet tracking, FIFO PnL, and risk alerts on Base.",
};

export default function PricingLayout({ children }: { children: ReactNode }) {
  return children;
}
