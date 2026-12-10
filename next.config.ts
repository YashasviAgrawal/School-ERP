import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every ERP screen is per-user and per-school, so we render dynamically
  // and keep Cache Components off (see PROGRESS.md decisions log).
  cacheComponents: false,
  serverExternalPackages: ["postgres", "exceljs", "bcryptjs"],
  async headers() {
    return [
      {
        // the service worker (public/sw.js): always the newest copy, run as script, from this site only
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
