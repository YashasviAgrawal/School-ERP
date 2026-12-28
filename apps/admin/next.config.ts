import path from "node:path";
import type { NextConfig } from "next";

const API_URL = process.env.API_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  // a small self-contained server for the Docker image
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  // the design system is shipped as TypeScript source
  transpilePackages: ["@erp/ui"],
  poweredByHeader: false,
  devIndicators: false,
  // each school's admin panel is <slug>.localhost:3000 in development
  allowedDevOrigins: ["*.localhost"],
  // this repo keeps its own notes for coding agents (PLAN.md, PROGRESS.md)
  agentRules: false,
  // the free test copy's API sleeps when unused and takes a minute to wake (infra/render)
  experimental: { agentUpgrade: false, proxyTimeout: 120_000 },
  // In development the browser talks to this app only; /api/v2 is passed on
  // to the API so the sign-in cookie stays first-party. In production Nginx
  // routes /api/v2 before it reaches Next.
  async rewrites() {
    return [{ source: "/api/v2/:path*", destination: `${API_URL}/api/v2/:path*` }];
  },
  turbopack: {
    root: path.join(import.meta.dirname, "../.."),
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
