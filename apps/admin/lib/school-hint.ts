"use client";
import * as React from "react";
import type { SchoolBrief } from "@erp/contracts";
import { api } from "./api";

let cached: Promise<SchoolBrief | null> | null = null;

/** The school this admin panel address belongs to (<slug>.… or its own domain), or null on the shared address. */
function lookup() {
  cached ??= api.get<SchoolBrief>("/public/schools/by-host", { query: { host: window.location.host } }).catch(() => null);
  return cached;
}

/** undefined while looking, then the school or null. */
export function useSchoolHint() {
  const [hint, setHint] = React.useState<SchoolBrief | null | undefined>(undefined);
  React.useEffect(() => {
    let stale = false;
    void lookup().then((s) => !stale && setHint(s));
    return () => {
      stale = true;
    };
  }, []);
  return hint;
}

export const SchoolHintContext = React.createContext<SchoolBrief | null>(null);
