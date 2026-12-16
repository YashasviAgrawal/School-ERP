import { useCallback } from "react";
import { ago, formatWhen } from "../lib/format";
import { useLocale, useT } from "./index";

/** "5 min ago" for recent things, the date and time after a week, in the person's language. */
export function useAgo() {
  const t = useT();
  const locale = useLocale();
  return useCallback(
    (iso: string) => {
      const a = ago(iso);
      return a ? t(a.key, a.n === undefined ? undefined : { n: a.n }) : formatWhen(iso, locale);
    },
    [t, locale],
  );
}

/** The full date and time, in the person's language. */
export function useWhen() {
  const locale = useLocale();
  return useCallback((iso: string) => formatWhen(iso, locale), [locale]);
}
