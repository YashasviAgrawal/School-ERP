import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "prisma/config";

// the repo's .env on a developer machine; real environment variables win
const dotenv = path.join(__dirname, "../../.env");
if (fs.existsSync(dotenv)) process.loadEnvFile(dotenv);

/** Migrations run as the owner role; the API and worker use the app role (no BYPASSRLS). */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_OWNER_URL ?? "postgresql://erp_owner:erp_owner_dev@localhost:5432/erp" },
});
