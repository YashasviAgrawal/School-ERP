import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// SWC keeps decorator metadata, which Nest's dependency injection needs.
export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    include: ["test/**/*.test.ts", "src/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    env: { STORAGE_DIR: "/tmp/erp-test-storage", DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://erp_app:erp_app_dev@localhost:5432/erp", LOG_LEVEL: "silent", QUEUE_PREFIX: "erp-test", NODE_ENV: "test" },
  },
});
