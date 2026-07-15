"use client";

import { useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";

const NAV_LINKS = [
  { href: "/dashboard", label: "Portfolio", exact: true },
  { href: "/dashboard/alerts", label: "Alerts" },
  { href: "/dashboard/account", label: "Account" },
  { href: "/dashboard/settings", label: "Security" },
];

export function DashboardShell({ children }: { children: ReactNode }) {
  const { account, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  const handleLogout = () => {
    logout().then(() => router.replace("/"));
  };

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname.startsWith(href);

  const initials = (account?.display_name ?? account?.username ?? account?.email ?? "U")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen bg-[#f0f2f5] font-sans">
      {/* Top nav */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-4 border-b border-[#e2e8f0] bg-[#111827] px-6">
        {/* Logo */}
        <a href="/dashboard" className="flex shrink-0 items-center gap-2 text-white">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-sm font-bold tracking-tight">P</span>
          <span className="hidden text-sm font-semibold tracking-tight sm:block">Prime Metrics</span>
        </a>

        {/* Search */}
        <div className="mx-auto hidden max-w-sm flex-1 sm:block">
          <div className="relative">
            <svg className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/40" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <circle cx="11" cy="11" r="8" strokeWidth="2" /><path d="M21 21l-4.35-4.35" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <input
              type="text"
              placeholder="Search for portfolio..."
              className="w-full rounded-lg border border-white/10 bg-white/8 py-1.5 pl-8 pr-3 text-sm text-white/70 placeholder:text-white/35 outline-none focus:border-white/25 focus:bg-white/12"
            />
          </div>
        </div>

        {/* Nav links (desktop) */}
        <nav className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                isActive(link.href, link.exact)
                  ? "bg-white/15 text-white"
                  : "text-white/60 hover:bg-white/8 hover:text-white"
              }`}
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Avatar */}
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          className="relative ml-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-xs font-semibold text-white"
        >
          {initials}
          {menuOpen && (
            <div
              className="absolute right-0 top-10 w-44 rounded-xl border border-[#e2e8f0] bg-white py-1 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <a href="/dashboard/account" className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Account</a>
              <a href="/dashboard/settings" className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Security</a>
              <hr className="my-1 border-[#e2e8f0]" />
              <button type="button" onClick={handleLogout} className="block w-full px-4 py-2 text-left text-sm text-red-500 hover:bg-red-50">
                Log out
              </button>
            </div>
          )}
        </button>
      </header>

      {/* Mobile nav */}
      <nav className="flex gap-1 overflow-x-auto border-b border-[#e2e8f0] bg-white px-4 py-2 md:hidden">
        {NAV_LINKS.map((link) => (
          <a
            key={link.href}
            href={link.href}
            className={`shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              isActive(link.href, link.exact)
                ? "bg-blue-50 text-blue-700"
                : "text-gray-500 hover:bg-gray-50 hover:text-gray-700"
            }`}
          >
            {link.label}
          </a>
        ))}
      </nav>

      <main className="mx-auto max-w-[1280px] px-6 py-6">{children}</main>
    </div>
  );
}
