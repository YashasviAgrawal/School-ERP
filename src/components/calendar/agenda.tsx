import { Clock } from "lucide-react";
import { TYPE_STYLE, type CalType } from "@/components/calendar/styles";
import { addDays, monthMatrix } from "@/lib/dates";
import { EN, type T } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type AgendaItem = {
  id: string;
  type: CalType;
  title: string;
  description: string | null;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  audienceLabel: string;
};

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** "Today", "Tomorrow", "In 5 days", "Now" (for a range already started). */
export function whenLabel(item: { startDate: string; endDate: string }, today: string, t: T = EN) {
  if (item.startDate <= today && item.endDate >= today) return item.startDate === item.endDate ? t.common.today : t.calendar.onNow;
  const n = daysBetween(today, item.startDate);
  if (n === 1) return t.common.tomorrow;
  if (n < 7) return t.calendar.inDays(n);
  if (n < 14) return t.common.nextWeek;
  return t.calendar.inWeeks(Math.round(n / 7));
}

function time12(t: string) {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "Sat · 10:00 AM" or "till 11 Nov" — the date itself is in the badge beside it. */
function shortWhen(item: { startDate: string; endDate: string; startTime: string | null }, today: string, t: T) {
  if (item.startDate !== item.endDate) return item.startDate <= today ? t.calendar.till(t.date(item.endDate, "short")) : `${t.date(item.startDate, "short")} – ${t.date(item.endDate, "short")}`;
  const day = t.days.short[((new Date(`${item.startDate}T00:00:00Z`).getUTCDay() + 6) % 7) + 1];
  return item.startTime ? `${day} · ${time12(item.startTime)}` : day;
}

export function rangeText(item: { startDate: string; endDate: string; startTime: string | null; endTime: string | null }, t: T = EN) {
  const dates = item.startDate === item.endDate ? t.date(item.startDate, "weekday") : `${t.date(item.startDate, "short")} – ${t.date(item.endDate, "short")}`;
  const time = item.startTime ? ` · ${time12(item.startTime)}${item.endTime ? `–${time12(item.endTime)}` : ""}` : "";
  return dates + time;
}

/** A compact list of what's coming, for home screens. */
export function UpcomingList({ items, today, showAudience = false, t = EN }: { items: AgendaItem[]; today: string; showAudience?: boolean; t?: T }) {
  return (
    <ul className="space-y-2">
      {items.map((it) => {
        const st = TYPE_STYLE[it.type];
        const d = it.startDate < today ? today : it.startDate;
        return (
          <li key={it.id} className="flex items-center gap-3">
            <span className={cn("flex size-11 shrink-0 flex-col items-center justify-center rounded-xl leading-none", st.chip)}>
              <span className="text-[15px] font-semibold">{Number(d.slice(8))}</span>
              <span className="mt-0.5 text-[10px] font-medium uppercase">{t.date(d, "short").split(" ")[1]}</span>
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-medium">{it.title}</p>
              <p className="truncate text-xs text-muted-foreground">
                {t.calType[it.type]} · {shortWhen(it, today, t)}
                {showAudience && it.audienceLabel !== "Whole school" && ` · ${it.audienceLabel}`}
              </p>
            </div>
            <span className="shrink-0 text-xs font-medium text-muted-foreground">{whenLabel(it, today, t)}</span>
          </li>
        );
      })}
    </ul>
  );
}

type DayShade = { kind: "working" | "holiday" | "weekly_off" | "outside_session" };

/**
 * A month for the phone: a small calendar with a dot per item, then every item of the
 * month as a list. Tapping a day jumps to its items.
 */
export function MobileMonth({ month, items, kinds, today, t = EN }: { month: string; items: AgendaItem[]; kinds: Map<string, DayShade>; today: string; t?: T }) {
  const byDay = new Map<string, AgendaItem[]>();
  for (const it of items)
    for (let d = it.startDate; d <= it.endDate; d = addDays(d, 1)) {
      if (!d.startsWith(month)) continue;
      byDay.set(d, [...(byDay.get(d) ?? []), it]);
    }
  const inMonth = items.filter((it) => it.endDate >= `${month}-01` && it.startDate <= `${month}-31`);
  return (
    <div className="space-y-4">
      <div className="rounded-3xl border bg-card p-3 shadow-soft">
        <div className="grid grid-cols-7 text-center text-[11px] font-medium text-muted-foreground">
          {t.days.short.slice(1).map((d) => (
            <span key={d} className="py-1.5">
              {d}
            </span>
          ))}
        </div>
        {monthMatrix(month).map((week, wi) => (
          <div key={wi} className="grid grid-cols-7">
            {week.map((date, di) => {
              if (!date) return <span key={di} />;
              const list = byDay.get(date) ?? [];
              const kind = kinds.get(date)?.kind;
              const holiday = list.some((i) => i.type === "holiday");
              const isToday = date === today;
              const Cell = list.length ? "a" : "span";
              return (
                <Cell
                  key={di}
                  {...(list.length ? { href: `#d-${date}` } : {})}
                  className={cn(
                    "mx-auto my-0.5 flex size-11 flex-col items-center justify-center rounded-2xl text-sm font-medium transition",
                    holiday && "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
                    !holiday && (kind === "weekly_off" || kind === "outside_session") && "text-muted-foreground/50",
                    isToday && "bg-primary text-primary-foreground",
                    list.length > 0 && "active:scale-95",
                  )}
                >
                  {Number(date.slice(8))}
                  <span className="mt-0.5 flex h-1.5 gap-0.5">
                    {[...new Set(list.map((i) => i.type))].slice(0, 3).map((k) => (
                      <span key={k} className={cn("size-1.5 rounded-full", isToday ? "bg-primary-foreground" : TYPE_STYLE[k].dot)} />
                    ))}
                  </span>
                </Cell>
              );
            })}
          </div>
        ))}
        <div className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1 border-t pt-2.5 text-[11px] text-muted-foreground">
          {(Object.keys(TYPE_STYLE) as CalType[]).map((k) => (
            <span key={k} className="flex items-center gap-1">
              <span className={cn("size-2 rounded-full", TYPE_STYLE[k].dot)} />
              {t.calType[k]}
            </span>
          ))}
        </div>
      </div>

      {inMonth.length ? (
        <ul className="space-y-2.5">
          {inMonth.map((it) => {
            const st = TYPE_STYLE[it.type];
            const anchor = it.startDate < `${month}-01` ? `${month}-01` : it.startDate;
            const past = it.endDate < today;
            return (
              <li key={it.id} id={`d-${anchor}`} className={cn("scroll-mt-24 rounded-2xl border bg-card p-3.5 shadow-soft", past && "opacity-60")}>
                <div className="flex items-start gap-3">
                  <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", st.chip)}>
                    <st.icon className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-snug">{it.title}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-[13px] text-muted-foreground">
                      <Clock className="size-3.5" /> {rangeText(it, t)}
                    </p>
                    {it.description && <p className="mt-1.5 text-sm text-foreground/80">{it.description}</p>}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", st.chip)}>{t.calType[it.type]}</span>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{it.audienceLabel === "Whole school" ? t.calendar.wholeSchool : it.audienceLabel}</span>
                      {!past && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium">{whenLabel(it, today, t)}</span>}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-2xl bg-muted/60 px-4 py-6 text-center text-sm text-muted-foreground">{t.calendar.nothingMonth}</p>
      )}
    </div>
  );
}
