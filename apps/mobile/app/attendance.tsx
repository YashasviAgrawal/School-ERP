import Ionicons from "@expo/vector-icons/Ionicons";
import type { AttendanceStatus, MyAttendance } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Box, Chip, SectionLabel } from "../src/components/kit";
import { HelpButton } from "../src/components/tour";
import { BackButton, Button, Note, Screen } from "../src/components/ui";
import { LeftNote, PastYearNote, YearPicker } from "../src/components/year-picker";
import { useLocale, useT } from "../src/i18n";
import { STATUSES, STATUS_KEY, STATUS_LETTER, statusColor, statusSoft } from "../src/lib/attendance";
import { useFamilyYear } from "../src/lib/children";
import { dayTitle, firstName, indiaDate, monthTitle, shiftMonth, weekday } from "../src/lib/format";
import { periodsText } from "../src/lib/periods";
import { useSession } from "../src/lib/session";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

/**
 * A child's attendance month by month, as a calendar: each school day's mark,
 * holidays and days off, the month's and the year's percentage, and the days
 * the child wasn't there with the teacher's note.
 */
export default function AttendanceScreen() {
  // an absence alert names the month it is about
  const { studentId, month: linkedMonth } = useLocalSearchParams<{ studentId?: string; month?: string }>();
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const { me } = useSession();
  // the year on screen: this one, or a past one from the picker
  const fy = useFamilyYear(me?.membershipId ?? null, studentId);
  const linked = linkedMonth && /^\d{4}-\d{2}$/.test(linkedMonth) ? linkedMonth : null;
  const [month, setMonth] = useState<string | null>(linked);
  const q = useFetch<MyAttendance>("/my/attendance", { studentId, month: month ?? undefined, year: fy.year ?? undefined });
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
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <View style={{ gap: 4, flex: 1 }}>
          <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
            {t("feature.attendance")}
          </Text>
          {q.data ? (
            <Text style={[font.body, { color: c.mutedForeground }]}>
              {q.data.student.name} · {q.data.student.section}
            </Text>
          ) : null}
        </View>
        <HelpButton topic="attendance" />
      </View>
      <YearPicker years={fy.years} value={fy.year} onChange={pickYear} />
      {fy.year ? <PastYearNote name={fy.child ? firstName(fy.child.name) : ""} /> : <LeftNote child={fy.child} />}

      {q.error && !q.data ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{q.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
        </View>
      ) : !q.data ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : (
        <>
          <View style={styles.monthNav}>
            <Arrow icon="chevron-back" label={t("cal.prev")} disabled={shown <= q.data.from} onPress={() => setMonth(shiftMonth(shown, -1))} />
            <Text style={[font.heading, { color: c.foreground }]}>{monthTitle(shown, locale)}</Text>
            <Arrow icon="chevron-forward" label={t("cal.next")} disabled={shown >= q.data.to} onPress={() => setMonth(shiftMonth(shown, 1))} />
          </View>

          {!d ? (
            <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
          ) : (
            <>
              <Box>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
                  <View style={[styles.big, { backgroundColor: c.successSoft, borderRadius: radius.xl }]}>
                    <Text style={{ color: c.success, fontSize: 22, fontWeight: "800" }}>
                      {d.summary.percent === null ? "–" : `${Math.round(d.summary.percent)}%`}
                    </Text>
                    <Text style={{ color: c.success, fontSize: 11, fontWeight: "600" }}>{t("cal.attended")}</Text>
                  </View>
                  <View style={{ flex: 1, gap: 8 }}>
                    <Text style={[font.tiny, { color: c.mutedForeground }]}>{t("cal.month")}</Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                      {STATUSES.map((s) => (
                        <Chip key={s} label={`${t(STATUS_KEY[s])} ${d.summary[s]}`} color={statusColor(c, s)} />
                      ))}
                    </View>
                  </View>
                </View>
                {d.year.percent !== null ? (
                  <Text style={[font.small, { color: c.mutedForeground, marginTop: 12 }]}>{t("cal.year", { n: Math.round(d.year.percent) })}</Text>
                ) : null}
              </Box>

              <Box>
                <View style={styles.week}>
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <Text key={n} style={[styles.weekday, { color: c.mutedForeground }]}>
                      {weekday(n, locale, true)}
                    </Text>
                  ))}
                </View>
                <Calendar d={d} today={today} />
                <View style={styles.legend}>
                  {STATUSES.map((s) => (
                    <Legend key={s} color={statusColor(c, s)} label={t(STATUS_KEY[s])} />
                  ))}
                  <Legend color={c.mutedForeground} label={t("cal.holiday")} hollow />
                  {d.days.some((x) => x.events.length) ? <Legend color={c.brand} label={t("cal.eventLegend")} square /> : null}
                  {d.days.some((x) => x.missed.length) ? <Legend color={c.danger} label={t("cal.missedLegend")} dash /> : null}
                </View>
              </Box>

              <Missed d={d} />
              <Events d={d} today={today} />
              <Away d={d} />
            </>
          )}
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

function Legend({ color, label, hollow, square, dash }: { color: string; label: string; hollow?: boolean; square?: boolean; dash?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      <View
        style={{
          width: dash ? 12 : 9,
          height: dash ? 3 : 9,
          borderRadius: square || dash ? 2 : 5,
          backgroundColor: hollow ? "transparent" : color,
          borderWidth: hollow ? 1.5 : 0,
          borderColor: color,
        }}
      />
      <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{label}</Text>
    </View>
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
                  s && s !== "present" ? { backgroundColor: statusSoft(c, s) } : null,
                  day.state === "holiday" ? { borderWidth: 1, borderColor: c.border, borderStyle: "dashed" } : null,
                  isToday ? { borderWidth: 2, borderColor: c.brand } : null,
                ]}
              >
                {day.events.length ? <View style={[styles.event, { backgroundColor: c.brand }]} /> : null}
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: s ? "700" : "500",
                    color:
                      s && s !== "present" ? statusColor(c, s) : closed || day.state === "future" || day.state === "outside" ? c.mutedForeground : c.foreground,
                    opacity: day.state === "off" || day.state === "outside" ? 0.45 : 1,
                  }}
                >
                  {n}
                </Text>
                {day.missed.length && s === "present" ? (
                  <View style={[styles.dash, { backgroundColor: c.danger }]} />
                ) : s === "present" ? (
                  <View style={[styles.dot, { backgroundColor: c.success }]} />
                ) : s ? (
                  <Text style={{ fontSize: 9, fontWeight: "800", color: statusColor(c, s) }}>{t(STATUS_LETTER[s])}</Text>
                ) : day.state === "holiday" ? (
                  <Text style={{ fontSize: 9, fontWeight: "700", color: c.mutedForeground }}>{t("cal.holiday").slice(0, 1)}</Text>
                ) : (
                  <View style={styles.dot} />
                )}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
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
  monthNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  arrow: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  big: { width: 84, height: 84, alignItems: "center", justifyContent: "center", gap: 1 },
  week: { flexDirection: "row", gap: 6 },
  weekday: { flex: 1, textAlign: "center", fontSize: 11.5, fontWeight: "600", marginBottom: 6 },
  cell: { flex: 1, aspectRatio: 1 },
  day: { alignItems: "center", justifyContent: "center", gap: 2 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  dash: { width: 12, height: 3, borderRadius: 2 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 14, justifyContent: "center" },
  awayRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  event: { position: "absolute", top: 4, right: 4, width: 6, height: 6, borderRadius: 2 },
  eventIcon: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
});
