import fs from "node:fs";
import path from "node:path";

const dotenv = path.join(__dirname, "../../../.env");
if (fs.existsSync(dotenv)) process.loadEnvFile(dotenv);

/** The owner role: migrations, the seed, resets. Never the API. */
export const ownerUrl = () => process.env.DATABASE_OWNER_URL ?? "postgresql://erp_owner:erp_owner_dev@localhost:5432/erp";
/** The app role the API and worker use (no BYPASSRLS). */
export const appUrl = () => process.env.DATABASE_URL ?? "postgresql://erp_app:erp_app_dev@localhost:5432/erp";
/** The read-only role for all-schools reports. */
export const reportUrl = () => process.env.DATABASE_REPORT_URL ?? "postgresql://erp_report:erp_report_dev@localhost:5432/erp";
/** The backup role: reads every row of every table (pg_read_all_data and its own policy), writes nothing. */
export const backupUrl = () => process.env.DATABASE_BACKUP_URL ?? "postgresql://erp_backup:erp_backup_dev@localhost:5432/erp";
