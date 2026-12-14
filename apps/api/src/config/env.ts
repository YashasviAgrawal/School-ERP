import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(4000),
  /** the app role: no BYPASSRLS, so row-level security always applies */
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  /** where the admin panel, console and the mobile web app run (CORS) */
  WEB_ORIGINS: z
    .string()
    .default("http://localhost:3000,http://localhost:3001,http://localhost:8081")
    .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean)),
  APP_VERSION: z.string().default("0.1.0"),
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
  cached = parsed.data;
  return cached;
}
