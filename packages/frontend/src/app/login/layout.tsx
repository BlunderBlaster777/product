import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Log In",
  description: "Sign in or create a Prime Metrics account to track your wallet profit/loss on Base.",
};

export default function LoginLayout({ children }: { children: ReactNode }) {
  return children;
}
