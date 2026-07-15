import Link from "next/link";
import { LandingNav } from "@/components/landing/nav";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 pb-10 pt-32 text-center sm:px-6 lg:px-8">
      <LandingNav />
      <p className="text-7xl font-semibold tracking-tight text-slate-warm sm:text-8xl">404</p>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight text-ivory sm:text-4xl">Page not found</h1>
      <p className="mt-3 max-w-md text-sm leading-6 text-slate-light">
        The page you&apos;re looking for doesn&apos;t exist or may have moved.
      </p>
      <Link
        href="/"
        className="mt-8 inline-flex items-center justify-center rounded-xl bg-gradient-to-br from-silver to-slate-light px-5 py-2.5 text-sm font-medium text-app-bg-deep transition-colors hover:brightness-110"
      >
        Back to home
      </Link>
    </main>
  );
}
