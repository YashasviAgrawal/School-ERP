import Ionicons from "@expo/vector-icons/Ionicons";
import { type BellRow, type MyTimetable, type WeekEntry, subjectColor, toMinutes } from "@erp/contracts";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Box, Chip, Empty } from "../components/kit";
import { HelpButton } from "../components/tour";
import { BackButton, Button, Note, Screen } from "../components/ui";
import { useLocale, useT } from "../i18n";
import { clockLabel, indiaMinutes, weekday } from "../lib/format";
import { useFetch } from "../lib/use-fetch";
import { font, useTheme } from "../theme";

/**
 * The week's timetable a day at a time, today first: a student's (or a
 * parent's child's) section with its breaks, or a teacher's own periods
 * across their sections. The period on now is marked.
 */
export function Timetable({ studentId, tab = false }: { studentId?: string; tab?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const q = useFetch<MyTimetable>("/my/timetable", { studentId });
  const [picked, setPicked] = useState<number | null>(null);
  const d = q.data;
  const day = d ? (picked && d.days.includes(picked) ? picked : d.days.includes(d.todayDay) ? d.todayDay : (d.days[0] ?? 1)) : 1;
  const nothing = d ? (d.kind === "section" ? d.rows.length === 0 : d.entries.length === 0) : false;

  return (
    <Screen>
      {tab ? null : (
        <View style={{ flexDirection: "row" }}>
          <BackButton />
        </View>
      )}
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <View style={{ gap: 4, flex: 1 }}>
          <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
            {d?.kind === "teacher" ? t("tt.titleTeacher") : t("tt.title")}
          </Text>
          {d ? <Text style={[font.body, { color: c.mutedForeground }]}>{d.title}</Text> : null}
        </View>
        <HelpButton topic="timetable" />
      </View>

      {q.error && !d ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{q.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
        </View>
      ) : !d ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : nothing ? (
        <Empty icon="time-outline" title={t("tt.empty")} body={t("tt.emptyBody")} />
      ) : (
        <>
          {d.closedToday ? <Note tone="info">{t("tt.closedToday", { reason: d.closedToday })}</Note> : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityRole="tablist">
            {d.days.map((n) => {
              const on = n === day;
              return (
                <Pressable
                  key={n}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={weekday(n, locale)}
                  onPress={() => setPicked(n)}
                  style={[styles.dayChip, { backgroundColor: on ? c.brandFill : c.card, borderColor: on ? c.brandFill : c.card, borderRadius: radius.lg }]}
                >
                  <Text style={{ fontSize: 14, fontWeight: "700", color: on ? c.brandForeground : c.foreground }}>{weekday(n, locale, true)}</Text>
                  {n === d.todayDay ? <View style={[styles.todayDot, { backgroundColor: on ? c.brandForeground : c.brand }]} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
          <Day d={d} day={day} />
        </>
      )}
    </Screen>
  );
}

function Day({ d, day }: { d: MyTimetable; day: number }) {
  const t = useT();
  const locale = useLocale();
  const entries = d.entries.filter((e) => e.day === day);
  const now = day === d.todayDay && !d.closedToday ? indiaMinutes() : -1;
  const on = (r: { starts: string; ends: string }) => toMinutes(r.starts) <= now && now < toMinutes(r.ends);

  if (d.kind === "teacher") {
    if (!entries.length) return <Note tone="info">{t("tt.noPeriodsDay", { day: weekday(day, locale) })}</Note>;
    return (
      <Box padded={false}>
        {entries.map((e, i) => (
          <Period key={`${e.section.id}:${e.periodNo}`} first={i === 0} e={e} title={e.section.label} line={e.subject ?? e.label ?? ""} now={on(e)} />
        ))}
      </Box>
    );
  }

  const byPeriod = new Map(entries.map((e) => [e.periodNo, e]));
  return (
    <Box padded={false}>
      {d.rows.map((r, i) =>
        r.kind !== "period" ? (
          <Interval key={i} r={r} first={i === 0} />
        ) : (
          <Period
            key={i}
            first={i === 0}
            e={byPeriod.get(r.periodNo!) ?? null}
            row={r}
            title={byPeriod.get(r.periodNo!)?.subject ?? byPeriod.get(r.periodNo!)?.label ?? t("tt.free")}
            line={byPeriod.get(r.periodNo!)?.teacher ?? ""}
            now={on(r)}
            muted={!byPeriod.get(r.periodNo!)}
          />
        ),
      )}
    </Box>
  );
}

function Period({
  e,
  row,
  title,
  line,
  first,
  now,
  muted,
}: {
  e: WeekEntry | null;
  row?: BellRow;
  title: string;
  line: string;
  first: boolean;
  now: boolean;
  muted?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const starts = e?.starts ?? row!.starts;
  const ends = e?.ends ?? row!.ends;
  const periodNo = e?.periodNo ?? row?.periodNo ?? 0;
  const color = muted ? c.border : subjectColor(e?.subject ?? e?.label ?? "");
  return (
    <View
      accessible
      accessibilityLabel={`${t("tt.period", { n: periodNo })}, ${clockLabel(starts, locale)}. ${title}${line ? `, ${line}` : ""}${now ? `. ${t("today.now")}` : ""}`}
      style={[styles.period, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, now && { backgroundColor: c.accent }]}
    >
      <View style={{ width: 70, gap: 1 }}>
        <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{clockLabel(starts, locale)}</Text>
        <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{t("tt.period", { n: periodNo })}</Text>
      </View>
      <View style={[styles.bar, { backgroundColor: color }]} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[font.body, { color: muted ? c.mutedForeground : c.foreground, fontWeight: muted ? "400" : "600" }]}>{title}</Text>
        {line ? <Text style={[font.small, { color: c.mutedForeground }]}>{line}</Text> : null}
        <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>
          {clockLabel(starts, locale)} – {clockLabel(ends, locale)}
        </Text>
      </View>
      {now ? <Chip label={t("today.now")} color={c.brand} solid /> : null}
    </View>
  );
}

function Interval({ r, first }: { r: BellRow; first: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  return (
    <View style={[styles.interval, { backgroundColor: c.muted }, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
      <Ionicons name={r.kind === "break" ? "cafe-outline" : "people-outline"} size={14} color={c.mutedForeground} />
      <Text style={[font.tiny, { color: c.mutedForeground, flex: 1 }]}>{r.label || t(r.kind === "break" ? "tt.break" : "tt.assembly")}</Text>
      <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>
        {clockLabel(r.starts, locale)} – {clockLabel(r.ends, locale)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  dayChip: { minWidth: 54, paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, alignItems: "center" },
  todayDot: { position: "absolute", top: 5, right: 6, width: 5, height: 5, borderRadius: 3 },
  period: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  interval: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 7 },
});
