"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { DashboardShell } from "./dashboard-shell";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { account, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !account) router.replace("/login");
  }, [loading, account, router]);

  if (loading || !account) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#f5f6fa]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#e2e8f0] border-t-[#1a56db]" />
      </div>
    );
  }

  return <DashboardShell>{children}</DashboardShell>;
}
