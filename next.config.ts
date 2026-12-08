import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every ERP screen is per-user and per-school, so we render dynamically
  // and keep Cache Components off (see PROGRESS.md decisions log).
  cacheComponents: false,
  serverExternalPackages: ["postgres", "exceljs", "bcryptjs"],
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
