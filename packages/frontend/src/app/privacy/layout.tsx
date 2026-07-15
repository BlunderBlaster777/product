import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What Prime Metrics stores, what it never asks for, and how wallet data is handled.",
};

export default function PrivacyLayout({ children }: { children: ReactNode }) {
  return children;
}
