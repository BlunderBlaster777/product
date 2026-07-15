import type { Metadata } from "next";
import { Montserrat } from "next/font/google";
import { AuthProvider } from "@/lib/auth-context";
import "./globals.css";
import "./landing.css";

const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: {
    default: "Prime Metrics",
    template: "%s · Prime Metrics",
  },
  description: "Base-native wallet tracking with Real profit/loss on every trade, pool performance vs. just holding, and loan safety alerts.",
  metadataBase: new URL("https://defi-alert-frontend.pages.dev"),
  openGraph: {
    title: "Prime Metrics",
    description: "Base-native wallet tracking with Real profit/loss on every trade, pool performance vs. just holding, and loan safety alerts.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Prime Metrics",
    description: "Base-native wallet tracking with Real profit/loss on every trade, pool performance vs. just holding, and loan safety alerts.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${montserrat.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
