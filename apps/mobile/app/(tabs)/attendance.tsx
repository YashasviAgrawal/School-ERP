import Ionicons from "@expo/vector-icons/Ionicons";
import type { AttendanceStatus, MyAttendance } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Box, Chip, SectionLabel } from "../../src/components/kit";
import { HelpButton } from "../../src/components/tour";
import { FamilyHeader, NoChild, useShownChild } from "../../src/components/family-header";
import { Button, Note, Screen } from "../../src/components/ui";
import { LeftNote, PastYearNote, YearPicker } from "../../src/components/year-picker";
import { useLocale, useT } from "../../src/i18n";
import { STATUSES, STATUS_KEY, STATUS_LETTER, statusColor, statusSoft } from "../../src/lib/attendance";
import { useFamilyYear } from "../../src/lib/children";
import { dayTitle, firstName, indiaDate, monthTitle, shiftMonth, weekday } from "../../src/lib/format";
import { periodsText } from "../../src/lib/periods";
import { useSession } from "../../src/lib/session";
import { useFetch } from "../../src/lib/use-fetch";
import { font, mix, type Theme, useTheme } from "../../src/theme";

/**
 * A child's attendance month by month, as a calendar: each school day's mark,
 * holidays and days off, the month's and the year's percentage, and the days
 * the child wasn't there with the teacher's note.
 */
export default function AttendanceScreen() {
  // an absence alert names the month it is about
  const { studentId: linkedChild, month: linkedMonth } = useLocalSearchParams<{ studentId?: string; month?: string }>();
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const { me } = useSession();
  // the child on screen: the one an alert names, then the one picked in the switcher
  const { kids, child, studentId, ready } = useShownChild(linkedChild);
  // the year on screen: this one, or a past one from the picker
  const fy = useFamilyYear(me?.membershipId ?? null, child?.id);
  const linked = linkedMonth && /^\d{4}-\d{2}$/.test(linkedMonth) ? linkedMonth : null;
  const [month, setMonth] = useState<string | null>(linked);
  const q = useFetch<MyAttendance>(ready ? "/my/attendance" : null, { studentId, month: month ?? undefined, year: fy.year ?? undefined });
  // the alert's month isn't in this school year (an old alert): the month the screen opens on
  const fellBack = useRef(false);
  useEffect(() => {
    if (q.error && !q.data && linked && month === linked && !fellBack.current) {
      fellBack.current = true;
      setMonth(null);
    }
  }, [q.error, q.data, linked, month]);
  const d = q.data && (!month || q.data.month === month) && fy.isShown(q.data.session) ? q.data : null;
  const pickYear = (id: string | null) => {
    setMonth(null);
    fy.setYear(id);
  };
  const today = indiaDate();
  // the month on screen: the one picked, or the one the school opened on
  const shown = month ?? q.data?.month ?? today.slice(0, 7);

  return (
    <Screen>
      <FamilyHeader kids={kids} child={child} right={<HelpButton topic="attendance" />} />
      <YearPicker years={fy.years} value={fy.year} onChange={pickYear} />
      {fy.year ? <PastYearNote name={fy.child ? firstName(fy.child.name) : ""} /> : <LeftNote child={fy.child} />}

      <NoChild kids={kids} />
      {!ready ? null : q.error && !q.data ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{q.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
        </View>
      ) : !q.data ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : !d ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : (
        <>
          <Box style={{ gap: 14 }}>
            <View style={styles.monthNav}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
                <Text accessibilityRole="header" numberOfLines={1} style={[font.section, { color: c.foreground, flexShrink: 1 }]}>
                  {monthTitle(shown, locale)}
                </Text>
                <Arrow icon="chevron-back" label={t("cal.prev")} disabled={shown <= q.data.from} onPress={() => setMonth(shiftMonth(shown, -1))} />
                <Arrow icon="chevron-forward" label={t("cal.next")} disabled={shown >= q.data.to} onPress={() => setMonth(shiftMonth(shown, 1))} />
              </View>
              <Text style={[font.small, { color: c.mutedForeground }]}>{daysLine(t, d)}</Text>
            </View>
            <View>
              <View style={styles.week}>
                {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                  <Text key={n} style={[styles.weekday, { color: c.mutedForeground }]}>
                    {weekday(n, locale, true).slice(0, locale === "hi" ? 3 : 1)}
                  </Text>
                ))}
              </View>
              <Calendar d={d} today={today} />
            </View>
            <Text style={[font.small, { color: c.mutedForeground }]}>{legendLine(t, d)}</Text>
            {d.summary.percent !== null || d.year.percent !== null ? (
              <View style={[styles.foot, { borderTopColor: c.border }]}>
                {d.summary.percent !== null ? <Stat value={`${Math.round(d.summary.percent)}%`} label={t("cal.month")} /> : null}
                {d.year.percent !== null ? <Stat value={`${Math.round(d.year.percent)}%`} label={t("fees.year")} /> : null}
              </View>
            ) : null}
          </Box>

          <Missed d={d} />
          <Events d={d} today={today} />
          <Away d={d} />
        </>
      )}
    </Screen>
  );
}

/** "12 of 13 days": the days the child was at school (late counts) of the days marked. */
function daysLine(t: ReturnType<typeof useT>, d: MyAttendance) {
  const s = d.summary;
  return t("att.daysOf", { n: s.present + s.late, of: s.present + s.late + s.absent + s.leave });
}

/** "P present, A absent, L late, Lv on leave, H holiday", and the marks for tests and missed periods when the month has them. */
function legendLine(t: ReturnType<typeof useT>, d: MyAttendance) {
  const parts = STATUSES.map((s) => `${t(STATUS_LETTER[s])} ${t(STATUS_KEY[s]).toLowerCase()}`);
  parts.push(`${t("cal.holiday").slice(0, 1)} ${t("cal.holiday").toLowerCase()}`);
  if (d.days.some((x) => x.events.length)) parts.push(`\u25AA ${t("cal.eventLegend").toLowerCase()}`);
  if (d.days.some((x) => x.missed.length)) parts.push(`\u2013 ${t("cal.missedLegend").toLowerCase()}`);
  return parts.join(", ");
}

function Stat({ value, label }: { value: string; label: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, gap: 1 }}>
      <Text style={[font.heading, { color: c.foreground, fontVariant: ["tabular-nums"] }]}>{value}</Text>
      <Text style={[font.small, { color: c.mutedForeground }]}>{label}</Text>
    </View>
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
      style={({ pressed }) => [styles.arrow, { backgroundColor: pressed ? c.muted : "transparent", opacity: disabled ? 0.3 : 1 }]}
    >
      <Ionicons name={icon} size={18} color={c.foreground} />
    </Pressable>
  );
}

/** The month as weeks from Monday; each school day carries its mark. */
function Calendar({ d, today }: { d: MyAttendance; today: string }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const first = new Date(`${d.days[0]!.date}T00:00:00Z`).getUTCDay();
  const lead = (first + 6) % 7;
  const cells: (MyAttendance["days"][number] | null)[] = [...Array<null>(lead).fill(null), ...d.days];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));

  return (
    <View style={{ gap: 6 }}>
      {weeks.map((w, i) => (
        <View key={i} style={styles.week}>
          {w.map((day, j) => {
            if (!day) return <View key={j} style={styles.cell} />;
            const n = Number(day.date.slice(8));
            const s: AttendanceStatus | null = day.status;
            const closed = day.state === "holiday" || day.state === "off";
            const isToday = day.date === today;
            const what = s ? t(STATUS_KEY[s]) : day.state === "holiday" ? (day.reason ?? t("cal.holiday")) : day.state === "off" ? t("cal.off") : "";
            const events = [
              ...day.events.map((e) => `${t(e.kind === "test" ? "cal.test" : "cal.exam")}: ${e.title}`),
              ...(day.missed.length ? [t("cal.missedLine", { list: periodsText(day.missed) })] : []),
            ].join(". ");
            return (
              <View
                key={j}
                accessible
                accessibilityLabel={`${dayTitle(day.date, locale)}${what ? `: ${what}` : ""}${events ? `. ${events}` : ""}`}
                style={[
                  styles.cell,
                  styles.day,
                  { borderRadius: radius.md },
                  s ? { backgroundColor: tileFill(c, s) } : null,
                  isToday ? { borderWidth: 2, borderColor: c.brand } : null,
                ]}
              >
                {day.events.length ? <View style={[styles.event, { backgroundColor: c.brand }]} /> : null}
                <Text
                  style={{
                    fontSize: 13.5,
                    fontWeight: s ? "700" : "500",
                    fontVariant: ["tabular-nums"],
                    color: s ? tileInk(c, s) : closed || day.state === "future" || day.state === "outside" ? c.mutedForeground : c.foreground,
                    opacity: day.state === "off" || day.state === "outside" ? 0.5 : 1,
                  }}
                >
                  {n}
                </Text>
                {s ? (
                  <Text style={{ fontSize: 11, fontWeight: "700", color: tileInk(c, s) }}>{t(STATUS_LETTER[s])}</Text>
                ) : day.state === "holiday" ? (
                  <Text style={{ fontSize: 11, fontWeight: "600", color: c.mutedForeground }}>{t("cal.holiday").slice(0, 1)}</Text>
                ) : null}
                {day.missed.length ? <View style={[styles.dash, { backgroundColor: c.danger }]} /> : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** A marked day's tile: the soft brand colour for a day at school (paler when late), peach for absent, blue for leave. */
function tileFill(c: Theme["c"], s: AttendanceStatus) {
  if (s === "present") return c.brandSoft;
  if (s === "late") return mix(c.brandSoft, c.card, 0.55);
  return s === "absent" ? c.warningSoft : statusSoft(c, s);
}

/** The text on a marked day's tile: dark on the brand colours, the mark's own colour on the others. */
function tileInk(c: Theme["c"], s: AttendanceStatus) {
  if (s === "present" || s === "late") return c.foreground;
  if (s === "absent") return mix(c.warning, c.foreground, 0.35);
  return mix(statusColor(c, s), c.foreground, 0.25);
}

/** The month's class tests and exam papers, day by day; the ones still to come stand out. */
function Events({ d, today }: { d: MyAttendance; today: string }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const rows = d.days.flatMap((x) => x.events.map((e, i) => ({ key: `${x.date}${i}`, date: x.date, ...e })));
  if (!rows.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{t("cal.events")}</SectionLabel>
      <Box padded={false}>
        {rows.map((e, i) => {
          const past = e.date < today;
          return (
            <View
              key={e.key}
              accessible
              accessibilityLabel={[dayTitle(e.date, locale), t(e.kind === "test" ? "cal.test" : "cal.exam"), e.title].join(". ")}
              style={[styles.awayRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}
            >
              <View style={[styles.eventIcon, { backgroundColor: past ? c.muted : c.accent, borderRadius: radius.md }]}>
                <Ionicons name={e.kind === "test" ? "create-outline" : "document-text-outline"} size={17} color={past ? c.mutedForeground : c.brand} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[font.body, { color: past ? c.mutedForeground : c.foreground, fontWeight: "600" }]}>{e.title}</Text>
                <Text style={[font.small, { color: c.mutedForeground }]}>{dayTitle(e.date, locale)}</Text>
              </View>
              <Chip label={t(e.kind === "test" ? "cal.test" : "cal.exam")} color={past ? c.mutedForeground : c.brand} />
            </View>
          );
        })}
      </Box>
    </View>
  );
}

/** Days the child was at the morning register but missed a period (classes that take attendance every period). */
function Missed({ d }: { d: MyAttendance }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const days = d.days.filter((x) => x.missed.length);
  if (!days.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{t("cal.missedTitle")}</SectionLabel>
      <Box padded={false}>
        {days.map((x, i) => (
          <View
            key={x.date}
            accessible
            accessibilityLabel={`${dayTitle(x.date, locale)}. ${t("cal.missedLine", { list: periodsText(x.missed) })}`}
            style={[styles.awayRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}
          >
            <View style={[styles.eventIcon, { backgroundColor: c.dangerSoft, borderRadius: radius.md }]}>
              <Ionicons name="time-outline" size={17} color={c.danger} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{dayTitle(x.date, locale)}</Text>
              <Text style={[font.small, { color: c.mutedForeground }]}>{t("cal.missedLine", { list: periodsText(x.missed) })}</Text>
            </View>
            <Chip label={String(x.missed.length)} color={c.danger} />
          </View>
        ))}
      </Box>
    </View>
  );
}

/** The days the child wasn't there, with the teacher's note. */
function Away({ d }: { d: MyAttendance }) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const away = d.days.filter((x) => x.status && x.status !== "present");
  const holidays = d.days.filter((x, i, all) => x.state === "holiday" && x.reason && all.findIndex((y) => y.reason === x.reason) === i);
  if (!away.length && !holidays.length) {
    return d.summary.present + d.summary.late === 0 ? <Note tone="info">{t("cal.noDays")}</Note> : null;
  }
  return (
    <View style={{ gap: 10 }}>
      {away.length ? (
        <>
          <SectionLabel>{t("cal.daysAway")}</SectionLabel>
          <Box padded={false}>
            {away.map((x, i) => (
              <View key={x.date} style={[styles.awayRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{dayTitle(x.date, locale)}</Text>
                  {x.note ? <Text style={[font.small, { color: c.mutedForeground }]}>{x.note}</Text> : null}
                </View>
                <Chip label={t(STATUS_KEY[x.status!])} color={statusColor(c, x.status!)} />
              </View>
            ))}
          </Box>
        </>
      ) : null}
      {holidays.length ? (
        <>
          <SectionLabel>{t("cal.holiday")}</SectionLabel>
          <Box padded={false}>
            {holidays.map((x, i) => (
              <View key={x.date} style={[styles.awayRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
                <Ionicons name="sunny-outline" size={18} color={c.info} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{x.reason}</Text>
                  <Text style={[font.small, { color: c.mutedForeground }]}>{dayTitle(x.date, locale)}</Text>
                </View>
              </View>
            ))}
          </Box>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  monthNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  arrow: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  foot: { flexDirection: "row", gap: 12, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  week: { flexDirection: "row", gap: 6 },
  weekday: { flex: 1, textAlign: "center", fontSize: 12, fontWeight: "600", marginBottom: 8 },
  cell: { flex: 1, aspectRatio: 0.92 },
  day: { alignItems: "center", justifyContent: "center", gap: 1 },
  dash: { position: "absolute", bottom: 4, width: 12, height: 3, borderRadius: 2 },
  awayRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  event: { position: "absolute", top: 4, right: 4, width: 6, height: 6, borderRadius: 2 },
  eventIcon: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
});
