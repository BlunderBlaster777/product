import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Fully client-rendered SPA — every page fetches from the Worker API with
  // a bearer token, no SSR/server actions needed. Static export deploys
  // anywhere (Cloudflare Pages) without an adapter.
  output: "export",
};

export default nextConfig;
