import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(4000),
  /** the app role: no BYPASSRLS, so row-level security always applies */
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  /** where the admin panel, console and the mobile web app run (CORS) */
  WEB_ORIGINS: z
    .string()
    .default("http://localhost:3000,http://localhost:3001,http://localhost:8081")
    .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean)),
  APP_VERSION: z.string().default("0.1.0"),
  /** where people's browsers and phones reach this API (signed file links point here) */
  PUBLIC_API_URL: z.string().url().default("http://localhost:4000"),
  /** files: "local" (disk, for development and single-box installs) or "s3" */
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_DIR: z.string().default("storage"),
  /** signs local file links; set a long random value in production */
  FILES_SIGNING_KEY: z.string().min(32).default("dev-only-files-signing-key-change-me-0123456789"),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default("ap-south-1"),
  /** for S3-compatible stores (MinIO) */
  S3_ENDPOINT: z.string().url().optional(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type Env = z.infer<typeof Env>;

let cached: Env | null = null;

/**
 * On a developer machine, read the repo's .env (the nearest one up from the
 * working directory). Real environment variables win; production and tests
 * never read a file.
 */
function loadDotEnv() {
  if (process.env.NODE_ENV === "production" || process.env.NODE_ENV === "test") return;
  let dir = process.cwd();
  for (let i = 0; i < 4; i++) {
    const file = path.join(dir, ".env");
    if (fs.existsSync(file)) {
      process.loadEnvFile(file);
      return;
    }
    dir = path.dirname(dir);
  }
}

/** Settings from the environment, checked once at start; a missing one stops the server with a clear message. */
export function env(): Env {
  if (cached) return cached;
  loadDotEnv();
  const parsed = Env.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment:\n${lines}`);
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.FILES_SIGNING_KEY.startsWith("dev-only")) {
    throw new Error("Invalid environment:\n  FILES_SIGNING_KEY: set a long random value in production");
  }
  if (parsed.data.STORAGE_DRIVER === "s3" && !parsed.data.S3_BUCKET) {
    throw new Error("Invalid environment:\n  S3_BUCKET: required when STORAGE_DRIVER is s3");
  }
  cached = parsed.data;
  return cached;
}
