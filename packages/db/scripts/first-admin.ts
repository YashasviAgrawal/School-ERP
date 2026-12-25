import { createDb } from "../src/client";
import { DEV_SECRETS_KEY } from "../src/crypto";
import { makeFirstAdmin } from "./platform-admin";
import { ownerUrl } from "./urls";

/**
 * The first console super admin on a new database (see platform-admin.ts).
 *
 *   pnpm --filter @erp/db run first-admin <email> "<name>"
 *   infra/deploy/deploy.sh production first-admin <email> "<name>"   on the server
 *
 * Needs DATABASE_OWNER_URL and the SECRETS_KEY the API uses. It prints the
 * temporary password and the authenticator key once: hand them over in
 * person or on a call, not by email.
 */
async function main() {
  const [email, ...rest] = process.argv.slice(2).filter((a) => a !== "--");
  const name = rest.join(" ");
  if (!email || !name) {
    console.error('Usage: first-admin <email> "<name>"');
    process.exit(2);
  }
  const secretsKey = process.env.SECRETS_KEY || (process.env.NODE_ENV === "production" ? "" : DEV_SECRETS_KEY);
  if (!secretsKey || (process.env.NODE_ENV === "production" && secretsKey.toLowerCase() === DEV_SECRETS_KEY)) {
    console.error("Set SECRETS_KEY to the value the API uses (its .app.env): it seals the authenticator key.");
    process.exit(2);
  }

  const db = createDb(ownerUrl(), { max: 1 });
  try {
    const a = await db.platform((tx) => makeFirstAdmin(tx, { email, name }, secretsKey));
    console.log(
      [
        "",
        `${a.name} <${a.email}> is a console super admin${a.updated ? " (their account, signed out everywhere)" : ""}.`,
        "",
        `  Temporary password   ${a.password}`,
        `  Authenticator key    ${a.authenticatorKey.replace(/(.{4})/g, "$1 ").trim()}`,
        `  Or as a link         ${a.otpauth}`,
        "",
        "Add the key to an authenticator app (Google or Microsoft Authenticator, 1Password),",
        "sign in to the console with the password and a code, and choose a new password.",
        "This is the only time these are shown.",
        "",
      ].join("\n"),
    );
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    await db.disconnect();
  }
}

void main();
