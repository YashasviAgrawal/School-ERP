import { registerJob } from "@/server/jobs";
import { runExports } from "./export";
import { runDeletions } from "./deletion";

/** School data exports are built within a minute; due deletions are carried out every 15. */
registerJob({ name: "data.exports", everyMinutes: 1, run: (now) => runExports(now).then(() => undefined) });
registerJob({ name: "data.deletions", everyMinutes: 15, run: (now) => runDeletions(now).then(() => undefined) });
