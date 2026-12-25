import { type CoverEntry, type RollState, type WeekEntry, toMinutes } from "@erp/contracts";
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

/** A roll a teacher takes today, with its period's section, subject and time from their day. */
export type RollRow = RollState & { section: string; subject: string | null; starts: string | null; coverFor: string | null };

/** The teacher's rolls today in time order, each with what the day says of its period. */
export function rollRows(rolls: RollState[], day: DayEntry[]): RollRow[] {
  return rolls
    .map((r) => {
      const e = day.find((x) => x.section.id === r.sectionId && x.periodNo === r.periodNo);
      return {
        ...r,
        section: e?.section.label ?? "",
        subject: e?.subject ?? e?.label ?? null,
        starts: e?.starts ?? null,
        coverFor: e?.coverFor ?? null,
      };
    })
    .sort((a, b) => (a.starts && b.starts ? toMinutes(a.starts) - toMinutes(b.starts) : a.periodNo - b.periodNo));
}

/** "2 (English), 5" */
export const periodsText = (periods: { periodNo: number; subject: string | null }[]) =>
  periods.map((p) => (p.subject ? `${p.periodNo} (${p.subject})` : String(p.periodNo))).join(", ");
