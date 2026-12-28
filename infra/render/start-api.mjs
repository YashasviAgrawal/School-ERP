/**
 * Starts the API on Render's free plan (render.yaml), as a test copy with demo data:
 *
 *  1. makes the app and report database roles (Render gives one user, who owns the database)
 *  2. runs the migrations when there are new ones, with row-level security as in production
 *  3. adds the demo schools once, with DEMO_PASSWORD as everyone's password
 *  4. runs the API and the worker in this one process
 *
 * Every other secret comes from ERP_SECRET, which Render makes up, so there is
 * nothing to copy around. Changing ERP_SECRET signs everyone out and makes the
 * console's authenticator key unreadable: start with a new database instead.
 */
import { spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";

const DB_DIR = process.env.DB_DIR ?? "/repo/packages/db";
const need = (name) => {
  const v = process.env[name];
  if (!v) fail(`${name} is not set (see render.yaml)`);
  return v;
};
function fail(message) {
  console.error(`\nCan't start: ${message}\n`);
  process.exit(1);
}

const ownerUrl = need("DATABASE_OWNER_URL");
const secret = need("ERP_SECRET");
const demoPassword = need("DEMO_PASSWORD");
const adminUrl = need("ADMIN_URL").replace(/\/+$/, "");
const consoleUrl = need("CONSOLE_URL").replace(/\/+$/, "");
const appUrl = (process.env.APP_URL ?? "").replace(/\/+$/, "");
if (secret.length < 32) fail("ERP_SECRET must be at least 32 characters");
if (demoPassword.length < 10 || ["School@123", "Student@123", "Platform@123"].includes(demoPassword)) {
  fail("DEMO_PASSWORD must be your own password of at least 10 characters (the usual demo ones are public)");
}

const derive = (label) => createHmac("sha256", secret).update(label).digest();
const base32 = (bytes) => {
  const bits = [...bytes].map((b) => b.toString(2).padStart(8, "0")).join("");
  return (bits.match(/.{5}/g) ?? []).map((b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[parseInt(b, 2)]).join("");
};
const totp = base32(derive("console-authenticator").subarray(0, 20));
const roles = { erp_app: derive("db-app").toString("hex"), erp_report: derive("db-report").toString("hex") };
const urlFor = (role) => {
  const u = new URL(ownerUrl);
  u.username = role;
  u.password = roles[role];
  return u.toString();
};

Object.assign(process.env, {
  JWT_SECRET: derive("jwt").toString("hex"),
  SECRETS_KEY: derive("secrets").toString("hex"),
  FILES_SIGNING_KEY: derive("files").toString("hex"),
  DATABASE_URL: urlFor("erp_app"),
  DATABASE_REPORT_URL: urlFor("erp_report"),
  // every school shares the panel's one address; the school is picked at sign-in
  ADMIN_URL_PATTERN: `${adminUrl}/?school={slug}`,
  WEB_ORIGINS: [adminUrl, consoleUrl, appUrl].filter(Boolean).join(","),
  PUBLIC_API_URL: process.env.PUBLIC_API_URL || process.env.RENDER_EXTERNAL_URL || "",
  APP_VERSION: (process.env.RENDER_GIT_COMMIT || "test").slice(0, 12),
});

const fromDb = createRequire(`${DB_DIR}/package.json`);
const { Client } = fromDb("pg");
const prisma = fromDb.resolve("prisma/build/index.js");
const tsx = fromDb.resolve("tsx/cli");

function run(label, args, env = {}) {
  console.log(`${label}...`);
  const r = spawnSync(process.execPath, args, { cwd: DB_DIR, stdio: "inherit", env: { ...process.env, ...env } });
  if (r.status !== 0) fail(`${label} failed (exit ${r.status ?? r.signal}); the messages above say why`);
}

/** A new free database can take a moment to accept connections. */
async function connect() {
  for (let tries = 1; ; tries++) {
    const db = new Client({ connectionString: ownerUrl });
    try {
      await db.connect();
      return db;
    } catch (e) {
      await db.end().catch(() => undefined);
      if (tries === 10) fail(`the database doesn't answer: ${e.message}`);
      console.log(`Waiting for the database (${e.message})`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

const db = await connect();
for (const [role, password] of Object.entries(roles)) {
  const { rowCount } = await db.query("select 1 from pg_roles where rolname = $1", [role]);
  // names and hex passwords from above, never outside input
  const sql = `${rowCount ? "ALTER" : "CREATE"} ROLE ${role} LOGIN PASSWORD '${password}'`;
  await db.query(sql).catch((e) => fail(`the database user can't make the ${role} role: ${e.message}`));
}

const { rows: [has] } = await db.query("select to_regclass('public._prisma_migrations') is not null as migrations, to_regclass('render_setup.done') is not null as setup");
const wanted = fs.readdirSync(`${DB_DIR}/prisma/migrations`, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const applied = has.migrations
  ? new Set((await db.query("select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null")).rows.map((r) => r.migration_name))
  : new Set();
if (wanted.some((m) => !applied.has(m))) {
  run("Running the migrations", [prisma, "migrate", "deploy"]);
  run("Switching on row-level security", [tsx, "scripts/rls.ts"]);
}
if (!has.setup) {
  run("Adding the demo schools", [tsx, "scripts/seed.ts", "--force"], { SEED_PASSWORD: demoPassword, SEED_TOTP: totp });
  // outside the public schema, so the app never sees it
  await db.query("create schema if not exists render_setup; create table if not exists render_setup.done (at timestamptz not null default now()); insert into render_setup.done default values");
}
await db.end();

// the API and worker don't need the owner's connection or the setup's secrets
for (const k of ["DATABASE_OWNER_URL", "ERP_SECRET", "DEMO_PASSWORD"]) delete process.env[k];
const load = createRequire(import.meta.url);
load("./dist/main.js");
await load("./dist/worker/worker.js")
  .startWorker()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });

// last, below the server's own start-up lines, where it's easy to find
for (let up = false; !up; ) {
  up = await fetch(`http://127.0.0.1:${process.env.PORT || 4000}/api/v2/health`).then((r) => r.ok, () => false);
  if (!up) await new Promise((r) => setTimeout(r, 1000));
}
console.log(`
Test copy ready
  Admin panel  ${adminUrl}
               admin@stanthony.test, your DEMO_PASSWORD
  Console      ${consoleUrl}
               platform@erp.test, your DEMO_PASSWORD, authenticator key ${totp}
  App          ${appUrl || "(not set up)"}
               parent 98100 00006 with a code from these logs; teacher 98100 00005, your DEMO_PASSWORD
  Sign-in codes appear in these logs; no real SMS is sent
`);
