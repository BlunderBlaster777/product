import type { MetadataRoute } from "next";

export const dynamic = "force-static";

const BASE_URL = "https://defi-alert-frontend.pages.dev";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${BASE_URL}/`, priority: 1 },
    { url: `${BASE_URL}/pricing`, priority: 0.8 },
    { url: `${BASE_URL}/login`, priority: 0.5 },
    { url: `${BASE_URL}/privacy`, priority: 0.2 },
    { url: `${BASE_URL}/terms`, priority: 0.2 },
  ];
}
