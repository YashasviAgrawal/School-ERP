// Runs the worker in development and restarts it when the API's or the
// worker's compiled code changes. `node --watch` can't do this here: the
// API's build empties its dist folder first, so a restart in the middle of a
// build crashes on a missing file, and a watch on a deleted folder never
// fires again. This polls both folders instead, waits until a build has
// settled and the entry files exist, then starts the worker again.
import { spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const watched = [path.resolve(root, "../api/dist"), path.resolve(root, "dist")];
const entries = [path.resolve(root, "dist/main.js"), path.resolve(root, "../api/dist/worker/worker.js")];
const POLL_MS = 1000;
const SETTLE_MS = 1500;

/** File count and newest change in the watched folders: changes whenever a build writes. */
function signature() {
  let count = 0;
  let newest = 0;
  const walk = (dir) => {
    let items;
    try {
      items = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const it of items) {
      const p = path.join(dir, it.name);
      if (it.isDirectory()) walk(p);
      else if (it.name.endsWith(".js")) {
        count++;
        try {
          newest = Math.max(newest, statSync(p).mtimeMs);
        } catch {
          // removed while walking: the next poll sees the change
        }
      }
    }
  };
  watched.forEach(walk);
  return `${count}:${newest}`;
}

let child = null;
let running = "";
let seen = signature();
let changedAt = 0;

function start() {
  if (!entries.every((f) => existsSync(f))) return;
  running = seen;
  child = spawn(process.execPath, [entries[0]], { stdio: "inherit", cwd: root });
  child.on("exit", (code, signal) => {
    child = null;
    if (signal !== "SIGTERM") console.log(`[worker dev] stopped (${signal ?? `exit ${code}`}); starting again after the next change`);
  });
}

function restart() {
  if (!child) return start();
  console.log("[worker dev] code changed, restarting");
  const old = child;
  old.removeAllListeners("exit");
  old.once("exit", () => {
    child = null;
    start();
  });
  old.kill("SIGTERM");
}

setInterval(() => {
  const now = signature();
  if (now !== seen) {
    seen = now;
    changedAt = Date.now();
    return;
  }
  // a quiet folder after a change: the build is done
  if (seen !== running && Date.now() - changedAt >= SETTLE_MS) restart();
}, POLL_MS);

for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, () => {
    if (child) child.kill("SIGTERM");
    process.exit(0);
  });

start();
