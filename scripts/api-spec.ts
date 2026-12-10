/**
 * OpenAPI specs and the typed api-client, generated from the zod contracts in
 * src/server/api/contract (doc, "Versioning rules": "Each version has an OpenAPI spec in the
 * repository. The typed api-client package is generated from it … Contract tests in CI fail any
 * change that breaks a published spec.").
 *
 *   npm run api:spec           write openapi/{surface}/{version}.json and packages/api-client/src/*;
 *                              refuses a change that would break the spec already published
 *   npm run api:spec -- --check   CI: the committed files must match the contracts, and nothing may
 *                              break the spec on the base branch (API_BASE_REF, default origin/main)
 */
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// the contracts import services, which need a database URL to exist (nothing connects)
process.env.DATABASE_URL ??= "postgres://unused@localhost/unused";

const ROOT = join(__dirname, "..");
const check = process.argv.includes("--check");
const allowBreaking = process.argv.includes("--allow-breaking");

async function main() {
  const { allSpecs } = await import("../src/server/api/openapi");
  const { breakingChanges } = await import("../src/server/api/compat");
  const { clientFile } = await import("../src/server/api/client-gen");

  const files: { path: string; text: string; spec?: object; label: string }[] = [];
  const surfaces: string[] = [];
  for (const { sv, spec } of allSpecs()) {
    const rel = `openapi/${sv.surface}/${sv.version}.json`;
    files.push({ path: rel, text: JSON.stringify(spec, null, 2) + "\n", spec, label: `${sv.surface} ${sv.version}` });
    files.push({ path: `packages/api-client/src/${sv.surface}.${sv.version}.ts`, text: clientFile(spec, rel), label: `${sv.surface} ${sv.version} client` });
    surfaces.push(`${sv.surface}.${sv.version}`);
  }
  files.push({ path: "packages/api-client/src/surfaces.ts", text: surfacesFile(surfaces), label: "client index" });

  let failed = false;
  for (const f of files) {
    const abs = join(ROOT, f.path);
    const current = existsSync(abs) ? readFileSync(abs, "utf8") : null;
    if (f.spec && current) {
      const breaks = breakingChanges(JSON.parse(current), f.spec as never);
      if (breaks.length) {
        failed = !allowBreaking;
        console.error(`\n✗ ${f.label}: ${breaks.length} breaking change${breaks.length === 1 ? "" : "s"} to the published spec (${f.path}):`);
        for (const b of breaks) console.error(`   - ${b}`);
        console.error("   Within a version changes must be additive. Make the change in a new version of this surface instead.");
      }
    }
    if (check) {
      if (current !== f.text) {
        failed = true;
        console.error(`✗ ${f.path} is out of date with the contracts. Run \`npm run api:spec\` and commit the result.`);
      }
    } else if (!failed && current !== f.text) {
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, f.text);
      console.log(`  wrote ${f.path}`);
    }
  }

  if (check) failed = againstBase(files, breakingChanges) || failed;
  if (failed) process.exit(1);
  console.log(check ? "✓ OpenAPI specs and the api-client match the contracts, with no breaking change." : "✓ OpenAPI specs and the api-client are up to date.");
}

/** Compare with the specs published on the base branch (skipped when that branch can't be read). */
function againstBase(files: { path: string; spec?: object; label: string }[], breakingChanges: (a: never, b: never) => string[]) {
  const ref = process.env.API_BASE_REF ?? "origin/main";
  try {
    execFileSync("git", ["rev-parse", "--verify", "--quiet", ref], { cwd: ROOT, stdio: "ignore" });
  } catch {
    console.log(`  (no ${ref} to compare with; skipped the check against the published specs)`);
    return false;
  }
  let failed = false;
  let compared = 0;
  for (const f of files) {
    if (!f.spec) continue;
    let published: string;
    try {
      published = execFileSync("git", ["show", `${ref}:${f.path}`], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      continue; // not published yet: a new surface version
    }
    compared++;
    const breaks = breakingChanges(JSON.parse(published) as never, f.spec as never);
    if (breaks.length) {
      failed = true;
      console.error(`\n✗ ${f.label} breaks the spec published on ${ref}:`);
      for (const b of breaks) console.error(`   - ${b}`);
    }
  }
  if (!compared) console.log(`  no specs published on ${ref} yet; nothing to compare with`);
  else if (!failed) console.log(`  compared ${compared} spec${compared === 1 ? "" : "s"} with ${ref}: additive only`);
  return failed;
}

function surfacesFile(list: string[]) {
  const name = (s: string) => s.replace(/\.(v\d+)$/, (_, v) => v.toUpperCase()).replace(/^./, (c) => c);
  return `// Generated by \`npm run api:spec\`. Do not edit by hand.
${list.map((s) => `import * as ${name(s)} from "./${s}";`).join("\n")}

export const surfaces = {
${list.map((s) => `  "${s}": ${name(s)},`).join("\n")}
} as const;

export type Surfaces = {
${list.map((s) => `  "${s}": ${name(s)}.Operations;`).join("\n")}
};
`;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
