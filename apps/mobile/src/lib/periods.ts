import { type WeekEntry, toMinutes } from "@erp/contracts";
import { indiaMinutes } from "./format";

/** The period on now and the one after it, by the clock in India. */
export function nowAndNext(entries: WeekEntry[], now = indiaMinutes()) {
  const sorted = [...entries].sort((a, b) => toMinutes(a.starts) - toMinutes(b.starts));
  const current = sorted.find((e) => toMinutes(e.starts) <= now && now < toMinutes(e.ends)) ?? null;
  const next = sorted.find((e) => toMinutes(e.starts) > now) ?? null;
  return { sorted, current, next };
}
