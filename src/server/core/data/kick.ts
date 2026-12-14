import { after } from "next/server";
import { runExports } from "./export";

/**
 * Builds waiting exports straight after the response, so a small school's export is ready in
 * seconds; the worker's pass picks up anything this misses. Call from a request only.
 */
export function kickExports() {
  after(() => runExports().then(() => undefined, (e) => console.error("[exports] run after request failed", e)));
}
