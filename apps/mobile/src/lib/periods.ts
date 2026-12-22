import { type CoverEntry, type WeekEntry, toMinutes } from "@erp/contracts";
import { indiaMinutes } from "./format";

/** The period on now and the one after it, by the clock in India. */
export function nowAndNext<E extends WeekEntry>(entries: E[], now = indiaMinutes()) {
  const sorted = [...entries].sort((a, b) => toMinutes(a.starts) - toMinutes(b.starts));
  const current = sorted.find((e) => toMinutes(e.starts) <= now && now < toMinutes(e.ends)) ?? null;
  const next = sorted.find((e) => toMinutes(e.starts) > now) ?? null;
  return { sorted, current, next };
}

/** A period on a teacher's day, and the colleague it is taken for when it is cover. */
export type DayEntry = WeekEntry & { coverFor?: string };

/**
 * A teacher's periods today with what they cover for absent colleagues
 * slotted in. The covered registers (period 0) are not periods: they come
 * back separately, by section, for the registers card.
 */
export function withCovers(entries: WeekEntry[], covers: CoverEntry[], day: number) {
  const periods: DayEntry[] = [
    ...entries.filter((e) => e.day === day),
    ...covers
      .filter((x) => x.periodNo > 0 && x.starts && x.ends)
      .map((x) => ({
        day,
        periodNo: x.periodNo,
        starts: x.starts!,
        ends: x.ends!,
        section: x.section,
        subject: x.subject,
        teacher: null,
        label: x.label,
        coverFor: x.for,
      })),
  ];
  const registers = new Map(covers.filter((x) => x.periodNo === 0).map((x) => [x.section.id, x.for]));
  return { periods, registers };
}
