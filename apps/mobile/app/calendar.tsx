import Ionicons from "@expo/vector-icons/Ionicons";
import type { CalendarItem, CalendarView, MyCalendar } from "@erp/contracts";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Box, Chip, SectionLabel } from "../src/components/kit";
import { HelpButton } from "../src/components/tour";
import { BackButton, Button, Note, Screen, Segmented } from "../src/components/ui";
import { useLocale, useT } from "../src/i18n";
import {
  KINDS,
  KIND_ICON,
  KIND_KEY,
  byDay,
  firstDay,
  forWords,
  holidayOn,
  kindSoft,
  kindTint,
  listOf,
  monthBounds,
  monthWeeks,
  timeWords,
} from "../src/lib/calendar";
import { dayParts, dayTitle, indiaDate, monthTitle, shiftMonth, shortDay, weekday } from "../src/lib/format";
import { homeKind } from "../src/lib/home-features";
import { useSession } from "../src/lib/session";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

/**
 * The school calendar: holidays, events, parent-teacher meetings, exam days
 * and class tests, by month or as a list. Families see their child's class
 * and section; teachers the classes they teach; the office the whole school.
 */
export default function CalendarScreen() {
  const params = useLocalSearchParams<{ studentId?: string; day?: string }>();
  const studentId = params.studentId;
  // a day to open on (from an event's alert)
  const opening = params.day && /^\d{4}-\d{2}-\d{2}$/.test(params.day) ? params.day : null;
  const { me } = useSession();
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const family = me ? homeKind(me) === "parent" || homeKind(me) === "student" : true;
  const today = indiaDate();
  const [month, setMonth] = useState((opening ?? today).slice(0, 7));
  const [view, setView] = useState<"month" | "list">("month");
  const [picked, setPicked] = useState<string | null>(opening);
  const { from, to } = monthBounds(month);
  const q = useFetch<MyCalendar | CalendarView>(me ? (family ? "/my/calendar" : "/calendar") : null, family ? { studentId, from, to } : { from, to });
  // the month on screen, not the one before it while the next loads
  const d = q.data && q.data.from === from ? q.data : null;
  const staff = d && "session" in d ? d : null;
  const days = useMemo(() => byDay(d?.items ?? [], from, to), [d, from, to]);
  const day = picked && picked.slice(0, 7) === month ? picked : firstDay(month, today, days);
  const counts = KINDS.map((k) => [k, (d?.items ?? []).filter((i) => i.kind === k).length] as const).filter(([, n]) => n > 0);

  const subtitle = q.data
    ? "student" in q.data
      ? `${q.data.student.name} · ${q.data.student.section}`
      : `${q.data.session.name} · ${t(q.data.scope === "mine" ? "calendar.myClasses" : "calendar.wholeSchool")}`
    : null;
  const bounds = q.data && "session" in q.data ? q.data.session : null;

  return (
    <Screen>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <View style={{ gap: 4, flex: 1 }}>
          <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
            {t("calendar.title")}
          </Text>
          {subtitle ? <Text style={[font.body, { color: c.mutedForeground }]}>{subtitle}</Text> : null}
        </View>
        <HelpButton topic="calendar" />
      </View>

      {q.error && !q.data ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{q.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
        </View>
      ) : (
        <>
          <View style={styles.monthNav}>
            <Arrow
              icon="chevron-back"
              label={t("cal.prev")}
              disabled={Boolean(bounds && from <= bounds.startsOn)}
              onPress={() => {
                setMonth(shiftMonth(month, -1));
                setPicked(null);
              }}
            />
            <View style={{ alignItems: "center", gap: 2 }}>
              <Text style={[font.heading, { color: c.foreground }]}>{monthTitle(month, locale)}</Text>
              {month !== today.slice(0, 7) ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setMonth(today.slice(0, 7));
                    setPicked(today);
                  }}
                  hitSlop={8}
                >
                  <Text style={[font.small, { color: c.brand, fontWeight: "600" }]}>{t("calendar.backToToday")}</Text>
                </Pressable>
              ) : null}
            </View>
            <Arrow
              icon="chevron-forward"
              label={t("cal.next")}
              disabled={Boolean(bounds && to >= bounds.endsOn)}
              onPress={() => {
                setMonth(shiftMonth(month, 1));
                setPicked(null);
              }}
            />
          </View>

          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: "month", label: t("calendar.month") },
              { value: "list", label: t("calendar.list") },
            ]}
          />

          {!d ? (
            <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
          ) : view === "month" ? (
            <>
              <Box>
                <View style={styles.week}>
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <Text key={n} style={[styles.weekday, { color: c.mutedForeground }]}>
                      {weekday(n, locale, true)}
                    </Text>
                  ))}
                </View>
                <Grid month={month} today={today} picked={day} days={days} onPick={setPicked} />
                {counts.length ? (
                  <View style={styles.legend}>
                    {counts.map(([k]) => (
                      <View key={k} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                        <View style={[styles.legendDot, { backgroundColor: kindTint(c, k) }]} />
                        <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{t(KIND_KEY[k])}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </Box>
              <View style={{ gap: 10 }}>
                <SectionLabel>{day === today ? `${t("exams.today")} · ${shortDay(day, locale)}` : dayTitle(day, locale)}</SectionLabel>
                {(days.get(day) ?? []).length ? (
                  <Box padded={false}>
                    {(days.get(day) ?? []).map((i, n) => (
                      <Entry key={i.key} item={i} first={n === 0} today={today} family={family} studentId={studentId} />
                    ))}
                  </Box>
                ) : (
                  <Box>
                    <Text style={[font.body, { color: c.mutedForeground, textAlign: "center" }]}>{t("calendar.nothingDay")}</Text>
                  </Box>
                )}
              </View>
            </>
          ) : (
            <MonthList items={d.items} from={from} to={to} today={today} family={family} studentId={studentId} />
          )}
          {staff && !staff.can.events ? <Text style={[font.small, { color: c.mutedForeground, textAlign: "center" }]}>{t("calendar.officeAdds")}</Text> : null}
        </>
      )}
    </Screen>
  );
}

function Arrow({ icon, label, disabled, onPress }: { icon: "chevron-back" | "chevron-forward"; label: string; disabled: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.arrow, { backgroundColor: c.card, borderColor: c.border, opacity: disabled ? 0.35 : pressed ? 0.7 : 1 }]}
    >
      <Ionicons name={icon} size={18} color={c.foreground} />
    </Pressable>
  );
}

/** The month from Monday: each day a dot for each kind on it, holidays tinted, today ringed. */
function Grid({
  month,
  today,
  picked,
  days,
  onPick,
}: {
  month: string;
  today: string;
  picked: string;
  days: Map<string, CalendarItem[]>;
  onPick: (d: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      {monthWeeks(month).map((w, i) => (
        <View key={i} style={styles.week}>
          {w.map((d, j) => {
            if (!d) return <View key={j} style={styles.cell} />;
            const items = days.get(d) ?? [];
            const holiday = holidayOn(items);
            const kinds = [...new Set(items.map((x) => x.kind))].slice(0, 3);
            const on = d === picked;
            const sunday = j === 6;
            const words = items.map((x) => `${t(KIND_KEY[x.kind])}: ${x.title}`).join(". ");
            return (
              <Pressable
                key={j}
                accessibilityRole="button"
                accessibilityLabel={`${dayTitle(d, locale)}${words ? `. ${words}` : ""}`}
                accessibilityState={{ selected: on }}
                onPress={() => onPick(d)}
                style={[
                  styles.cell,
                  styles.day,
                  { borderRadius: radius.md },
                  holiday && !on ? { backgroundColor: c.dangerSoft } : null,
                  on ? { backgroundColor: c.brandFill } : null,
                  d === today && !on ? { borderWidth: 2, borderColor: c.brand } : null,
                ]}
              >
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: on || d === today ? "700" : "500",
                    color: on ? c.brandForeground : holiday ? c.danger : sunday || d < today ? c.mutedForeground : c.foreground,
                  }}
                >
                  {Number(d.slice(8))}
                </Text>
                <View style={styles.dots}>
                  {kinds.map((k) => (
                    <View key={k} style={[styles.dot, { backgroundColor: on ? c.brandForeground : kindTint(c, k) }]} />
                  ))}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** The month as a list: each entry once, under its first day in the month. */
function MonthList({
  items,
  from,
  to,
  today,
  family,
  studentId,
}: {
  items: CalendarItem[];
  from: string;
  to: string;
  today: string;
  family: boolean;
  studentId?: string;
}) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const groups = listOf(items, from, to);
  if (!groups.length)
    return (
      <Box>
        <Text style={[font.body, { color: c.mutedForeground, textAlign: "center" }]}>{t("calendar.nothingMonth")}</Text>
      </Box>
    );
  return (
    <View style={{ gap: 12 }}>
      {groups.map(({ day, items: list }) => {
        const p = dayParts(day, locale);
        const past = day < today && list.every((i) => i.endsOn < today);
        return (
          <View key={day} style={{ flexDirection: "row", gap: 10, opacity: past ? 0.6 : 1 }}>
            <View
              style={[styles.tile, { backgroundColor: day === today ? c.brandFill : c.card, borderColor: c.border, borderRadius: radius.lg }]}
              accessible
              accessibilityLabel={dayTitle(day, locale)}
            >
              <Text style={{ fontSize: 11, fontWeight: "600", color: day === today ? c.brandForeground : c.mutedForeground }}>{p.weekday}</Text>
              <Text style={{ fontSize: 19, fontWeight: "800", color: day === today ? c.brandForeground : c.foreground }}>{p.day}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Box padded={false}>
                {list.map((i, n) => (
                  <Entry key={i.key} item={i} first={n === 0} today={today} family={family} studentId={studentId} showDays />
                ))}
              </Box>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** One entry: tap to see its details, and for an exam or a test where to find more. */
function Entry({
  item,
  first,
  today,
  family,
  studentId,
  showDays,
}: {
  item: CalendarItem;
  first: boolean;
  today: string;
  family: boolean;
  studentId?: string;
  showDays?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const [open, setOpen] = useState(false);
  const tint = kindTint(c, item.kind);
  const several = item.startsOn !== item.endsOn;
  const timed = item.kind === "event" || item.kind === "ptm" || Boolean(item.startsAt);
  const line = [
    several || showDays ? (several ? t("calendar.range", { from: shortDay(item.startsOn, locale), to: shortDay(item.endsOn, locale) }) : null) : null,
    timed ? timeWords(item, t, locale) : null,
    item.place,
  ]
    .filter(Boolean)
    .join(" · ");
  // families find an exam or a test in Exams; a teacher finds tests in Class tests
  const more = item.endsOn >= today && (family ? item.kind === "exam" || item.kind === "test" : item.kind === "test");
  // the row opens and closes; what it holds sits beside it, so a link in it is not a button inside a button
  return (
    <View style={[!first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={[t(KIND_KEY[item.kind]), item.title, line].filter(Boolean).join(". ")}
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => [styles.entry, { backgroundColor: pressed ? c.muted : "transparent" }]}
      >
        <View style={[styles.icon, { backgroundColor: kindSoft(c, item.kind), borderRadius: radius.md }]}>
          <Ionicons name={KIND_ICON[item.kind]} size={17} color={tint} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{item.title}</Text>
          {line ? <Text style={[font.small, { color: c.mutedForeground }]}>{line}</Text> : null}
        </View>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={c.mutedForeground} />
      </Pressable>
      {open ? (
        <View style={styles.more}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Chip label={t(KIND_KEY[item.kind])} color={tint} />
            {!family || item.audience === "staff" ? <Chip label={forWords(item, t)} color={c.mutedForeground} /> : null}
          </View>
          {item.details ? <Text style={[font.body, { color: c.foreground }]}>{item.details}</Text> : null}
          {item.by ? (
            <Text style={[font.small, { color: c.mutedForeground }]}>{t(item.kind === "test" ? "calendar.setBy" : "calendar.addedBy", { name: item.by })}</Text>
          ) : null}
          {more ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={6}
              onPress={() =>
                item.kind === "test" && !family ? router.push("/tests") : router.push({ pathname: "/exams", params: family && studentId ? { studentId } : {} })
              }
            >
              <Text style={[font.small, { color: c.brand, fontWeight: "700" }]}>
                {t(item.kind === "test" && !family ? "calendar.openTests" : "calendar.openExams")}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  monthNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  arrow: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  week: { flexDirection: "row", gap: 6 },
  weekday: { flex: 1, textAlign: "center", fontSize: 11.5, fontWeight: "600", marginBottom: 6 },
  cell: { flex: 1, aspectRatio: 1 },
  day: { alignItems: "center", justifyContent: "center", gap: 3 },
  dots: { flexDirection: "row", gap: 3, height: 5 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 14, justifyContent: "center" },
  legendDot: { width: 9, height: 9, borderRadius: 5 },
  tile: { width: 52, paddingVertical: 8, alignItems: "center", borderWidth: StyleSheet.hairlineWidth, alignSelf: "flex-start" },
  entry: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  more: { gap: 8, paddingLeft: 60, paddingRight: 14, paddingBottom: 14 },
  icon: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
});
