import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { DEV_SECRETS_KEY } from "@erp/db";

const DEV_JWT_SECRET = "dev-only-jwt-secret-change-me-0123456789abcdef";
const bool = z.enum(["true", "false", "1", "0"]).transform((v) => v === "true" || v === "1");

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(4000),
  /** the app role: no BYPASSRLS, so row-level security always applies */
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  /** read-only, all schools: the console's reports only */
  DATABASE_REPORT_URL: z.string().default("postgresql://erp_report:erp_report_dev@localhost:5432/erp"),
  /** a school's admin panel address; {slug} is replaced (production: https://{slug}.yourerp.in) */
  ADMIN_URL_PATTERN: z
    .string()
    .default("https://{slug}.yourerp.in")
    .refine((v) => v.includes("{slug}"), "must contain {slug}"),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  /** Redis key prefix for the job queues (tests use their own, so a running worker never takes their jobs) */
  QUEUE_PREFIX: z.string().regex(/^[a-z0-9-]+$/).default("erp"),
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
  /** signs access tokens (HS256); a long random value in production */
  JWT_SECRET: z.string().min(32).default(DEV_JWT_SECRET),
  /** encrypts secrets kept in the database (authenticator seeds): 64 hex characters */
  SECRETS_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "use 64 hex characters (openssl rand -hex 32)")
    .default(DEV_SECRETS_KEY),
  /** minutes an access token works */
  ACCESS_TOKEN_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
  /** days a signed-in phone stays signed in without opening the app */
  APP_SESSION_DAYS: z.coerce.number().int().min(1).max(365).default(90),
  /** days a browser stays signed in */
  WEB_SESSION_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  /** hours a console sign-in lasts */
  PLATFORM_SESSION_HOURS: z.coerce.number().int().min(1).max(72).default(12),
  /** Secure cookies (HTTPS only); on by default in production */
  COOKIE_SECURE: bool.optional(),
  /** SMS: "console" logs the message (development); "msg91" sends through MSG91 with DLT template ids */
  SMS_DRIVER: z.enum(["console", "msg91"]).default("console"),
  /** the "console" sender logs sign-in codes in full, so testers without SMS can read them: test copies with demo data only */
  SMS_LOG_CODES: bool.default(false),
  MSG91_AUTH_KEY: z.string().optional(),
  /** the DLT template id registered for the sign-in code SMS */
  SMS_DLT_OTP_TEMPLATE_ID: z.string().default("1107000000000000000"),
  /** the DLT template for "a notice from <school>: <title>. Open the app to read it." */
  SMS_DLT_NOTICE_TEMPLATE_ID: z.string().default("1107000000000000001"),
  /** the DLT template for "<child> was marked absent at <school> today (<date>). Call the school if this is unexpected." */
  SMS_DLT_ABSENCE_TEMPLATE_ID: z.string().default("1107000000000000002"),
  /** the DLT template for "Fee of Rs <amount> for <child> at <school> is <due/overdue> (<date>). Pay in the school app or at the office." */
  SMS_DLT_FEE_TEMPLATE_ID: z.string().default("1107000000000000003"),
  /** the DLT template for "<school> received Rs <amount> for <child>. Receipt <number>. Thank you." */
  SMS_DLT_RECEIPT_TEMPLATE_ID: z.string().default("1107000000000000004"),
  /** the DLT template for "<code> is the code to let <name> (<number>) see <child>'s records at <school> in the school app. Share it only with them. It works for 10 minutes." */
  SMS_DLT_LINK_TEMPLATE_ID: z.string().default("1107000000000000005"),
  SMS_SENDER_ID: z.string().default("SCHERP"),
  /** push: "console" logs the message (development); "expo" sends through Expo's push service */
  PUSH_DRIVER: z.enum(["console", "expo"]).default("console"),
  /** Expo access token, when push security is turned on for the project */
  EXPO_ACCESS_TOKEN: z.string().optional(),
  /** WhatsApp: "off" until the platform has a WhatsApp Business number; "console" logs; "cloud" sends through Meta's Cloud API */
  WHATSAPP_DRIVER: z.enum(["off", "console", "cloud"]).default("off"),
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  /** the approved template for notices: {{1}} school, {{2}} title */
  WHATSAPP_NOTICE_TEMPLATE: z.string().default("school_notice"),
  /** the approved template for absences: {{1}} child, {{2}} school, {{3}} date */
  WHATSAPP_ABSENCE_TEMPLATE: z.string().default("absence_alert"),
  /** fee reminders: {{1}} child, {{2}} amount, {{3}} due or overdue since, {{4}} school */
  WHATSAPP_FEE_TEMPLATE: z.string().default("fee_reminder"),
  /** receipts: {{1}} school, {{2}} amount, {{3}} child, {{4}} receipt number */
  WHATSAPP_RECEIPT_TEMPLATE: z.string().default("fee_receipt"),
  /** the built-in test gateway (no real money) for development and tests; unset: on everywhere but production */
  PAYMENTS_TEST_GATEWAY: bool.optional(),
  /** Razorpay's API, called with each school's own keys (tests point it at a stand-in) */
  RAZORPAY_API_BASE: z.string().url().default("https://api.razorpay.com"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  /** error reports to Sentry (API and worker), tagged with the school and role; unset: off */
  SENTRY_DSN: z.preprocess((v) => (v === "" ? undefined : v), z.string().url().optional()),
  /** the edge server's token for the list of schools' own domains (it issues their certificates); unset: the list is off */
  EDGE_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(32).optional()),
  /** retiring v2 once its successor ships (common/versions.ts): the day it was deprecated, and the day it stops; unset: v2 is current */
  API_V2_DEPRECATED_AT: z.preprocess((v) => (v === "" ? undefined : v), z.iso.date().optional()),
  API_V2_SUNSET: z.preprocess((v) => (v === "" ? undefined : v), z.iso.date().optional()),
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
  if (parsed.data.NODE_ENV === "production" && parsed.data.JWT_SECRET === DEV_JWT_SECRET) {
    throw new Error("Invalid environment:\n  JWT_SECRET: set a long random value in production (openssl rand -hex 32)");
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.SECRETS_KEY.toLowerCase() === DEV_SECRETS_KEY) {
    throw new Error("Invalid environment:\n  SECRETS_KEY: set your own value in production (openssl rand -hex 32)");
  }
  if (parsed.data.SMS_DRIVER === "msg91" && !parsed.data.MSG91_AUTH_KEY) {
    throw new Error("Invalid environment:\n  MSG91_AUTH_KEY: required when SMS_DRIVER is msg91");
  }
  if (parsed.data.WHATSAPP_DRIVER === "cloud" && (!parsed.data.WHATSAPP_TOKEN || !parsed.data.WHATSAPP_PHONE_NUMBER_ID)) {
    throw new Error("Invalid environment:\n  WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID: required when WHATSAPP_DRIVER is cloud");
  }
  if (parsed.data.STORAGE_DRIVER === "s3" && !parsed.data.S3_BUCKET) {
    throw new Error("Invalid environment:\n  S3_BUCKET: required when STORAGE_DRIVER is s3");
  }
  if (parsed.data.API_V2_SUNSET && !parsed.data.API_V2_DEPRECATED_AT) {
    throw new Error("Invalid environment:\n  API_V2_SUNSET: set API_V2_DEPRECATED_AT too (the day v2's successor shipped)");
  }
  // the design: an old version stays live for at least one full academic session after its successor ships
  if (parsed.data.API_V2_SUNSET && parsed.data.API_V2_DEPRECATED_AT && Date.parse(parsed.data.API_V2_SUNSET) - Date.parse(parsed.data.API_V2_DEPRECATED_AT) < 365 * 86_400_000) {
    throw new Error("Invalid environment:\n  API_V2_SUNSET: an old version stays live for at least a year (one academic session) after API_V2_DEPRECATED_AT");
  }
  cached = parsed.data;
  return cached;
}
