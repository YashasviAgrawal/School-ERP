import * as React from "react";
import { type Retiring, retiringFrom } from "@erp/api-client";

/**
 * The API version this page talks to is being retired (its answers carry
 * Deprecation and Sunset): kept here for the banner (the design: "A
 * deprecated version answers with Deprecation and Sunset headers; the admin
 * panel shows a banner.").
 */
let current: Retiring | null = null;
const listeners = new Set<() => void>();

export function noteRetiring(r: Retiring) {
  if (current && current.deprecatedAt === r.deprecatedAt && current.sunset === r.sunset) return;
  current = r;
  for (const fn of listeners) fn();
}

/** For answers read without the client (files): note it from their headers. */
export function noteRetiringFrom(headers: Headers) {
  const r = retiringFrom(headers);
  if (r) noteRetiring(r);
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function useRetiring(): Retiring | null {
  return React.useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}
