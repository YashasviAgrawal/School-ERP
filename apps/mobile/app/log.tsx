import Ionicons from "@expo/vector-icons/Ionicons";
import { type DayPeriod, type LessonView, type MyLessonDay, subjectColor } from "@erp/contracts";
import { router } from "expo-router";
import { type ComponentProps, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Box, Chip, Empty, SectionLabel } from "../src/components/kit";
import { BackButton, Button, Note, Screen } from "../src/components/ui";
import { useLocale, useT } from "../src/i18n";
import { addDays, clockLabel, dayTitle, indiaDate } from "../src/lib/format";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

/**
 * A teacher's daily log, a day at a time: each of their periods, logged or
 * not, and any extra class they logged. A missed period from an earlier day
 * is logged from here.
 */
export default function DailyLogScreen() {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const [date, setDate] = useState(indiaDate());
  const q = useFetch<MyLessonDay>("/daily-log/mine", { date });
  const d = q.data && q.data.date === date ? q.data : null;
  const today = q.data?.today ?? indiaDate();
  const total = d ? d.logged + d.toLog : 0;

  const open = (p: { sectionId: string; subjectId: string | null; periodNo: number | null }) =>
    router.push({
      pathname: "/lesson",
      params: { sectionId: p.sectionId, subjectId: p.subjectId ?? "", date, periodNo: p.periodNo ? String(p.periodNo) : "" },
    });

  return (
    <Screen>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      <View style={{ gap: 4 }}>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
          {t("log.title")}
        </Text>
        <Text style={[font.body, { color: c.mutedForeground }]}>{t("log.hint")}</Text>
      </View>

      <View style={styles.dayNav}>
        <Arrow icon="chevron-back" label={t("log.prevDay")} onPress={() => setDate(addDays(date, -1))} />
        <View style={{ flex: 1, alignItems: "center", gap: 2 }}>
          <Text style={[font.heading, { color: c.foreground }]}>{dayTitle(date, locale)}</Text>
          {date === today ? (
            <Text style={[font.small, { color: c.brand, fontWeight: "700" }]}>{t("log.today")}</Text>
          ) : (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setDate(today)}>
              <Text style={[font.small, { color: c.brand, fontWeight: "600" }]}>{t("log.today")}</Text>
            </Pressable>
          )}
        </View>
        <Arrow icon="chevron-forward" label={t("log.nextDay")} disabled={date >= today} onPress={() => setDate(addDays(date, 1))} />
      </View>

      {q.error && !d ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{q.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
        </View>
      ) : !d ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : (
        <>
          {d.closed ? (
            <Box>
              <Empty icon="sunny-outline" title={t("log.closed", { reason: d.closed })} />
            </Box>
          ) : d.periods.length === 0 ? (
            <Box>
              <Empty icon="cafe-outline" title={t("log.none")} />
            </Box>
          ) : (
            <View style={{ gap: 10 }}>
              <SectionLabel>{d.toLog ? t("log.summary", { logged: d.logged, total }) : t("log.allLogged")}</SectionLabel>
              <Box padded={false}>
                {d.periods.map((p, i) => (
                  <PeriodLine
                    key={`${p.section.id}:${p.periodNo}`}
                    p={p}
                    first={i === 0}
                    onPress={p.canLog || p.log ? () => open({ sectionId: p.section.id, subjectId: p.subject?.id ?? null, periodNo: p.periodNo }) : undefined}
                  />
                ))}
              </Box>
            </View>
          )}

          <Button label={t("log.homeworkAlone")} icon="book-outline" variant="secondary" onPress={() => router.push("/homework-new")} />

          {d.extra.length > 0 ? (
            <View style={{ gap: 10 }}>
              <SectionLabel>{t("log.extra")}</SectionLabel>
              <Box padded={false}>
                {d.extra.map((l, i) => (
                  <ExtraLine
                    key={l.id}
                    l={l}
                    first={i === 0}
                    onPress={() => open({ sectionId: l.section.id, subjectId: l.subject?.id ?? null, periodNo: null })}
                  />
                ))}
              </Box>
            </View>
          ) : null}
        </>
      )}
    </Screen>
  );
}

function PeriodLine({ p, first, onPress }: { p: DayPeriod; first: boolean; onPress?: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const name = p.subject?.name ?? p.label ?? "";
  const line = !p.log
    ? t("log.notLogged")
    : [
        p.log.topics === 0 ? t("log.loggedNotes") : p.log.topics === 1 ? t("log.loggedOneTopic") : t("log.loggedTopics", { n: p.log.topics }),
        p.log.homework ? t("log.homework") : null,
        !p.canLog ? t("log.byOther", { name: p.log.teacher }) : null,
      ]
        .filter(Boolean)
        .join(" · ");
  // its teacher is away: taken by the signed-in teacher, or by a colleague
  const cover = !p.cover ? null : p.cover.mine ? t("today.coverFor", { name: p.teacher ?? "" }) : t("today.coveredBy", { name: p.cover.teacher });
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={[t("lesson.period", { n: p.periodNo }), p.section.label, name, cover, line].filter(Boolean).join(". ")}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
        pressed && { backgroundColor: c.muted },
      ]}
    >
      <View style={{ width: 58 }}>
        <Text style={[font.small, { color: c.foreground, fontWeight: "700" }]}>P{p.periodNo}</Text>
        <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{clockLabel(p.starts, locale)}</Text>
      </View>
      <View style={[styles.bar, { backgroundColor: subjectColor(name) }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>
          {p.section.label}
          {name ? <Text style={{ color: c.mutedForeground, fontWeight: "500" }}>{`  ${name}`}</Text> : null}
        </Text>
        {cover ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Ionicons name="swap-horizontal" size={13} color={p.cover?.mine ? c.warning : c.mutedForeground} />
            <Text style={[font.small, { color: p.cover?.mine ? c.warning : c.mutedForeground, fontWeight: p.cover?.mine ? "600" : "400" }]}>{cover}</Text>
          </View>
        ) : null}
        <Text style={[font.small, { color: p.log ? c.mutedForeground : c.warning }]}>{line}</Text>
      </View>
      {p.log ? (
        <View style={[styles.done, { backgroundColor: c.successSoft, borderRadius: radius.lg }]}>
          <Ionicons name="checkmark" size={16} color={c.success} />
        </View>
      ) : p.canLog ? (
        <View style={[styles.pill, { backgroundColor: c.brandFill, borderRadius: radius.lg }]}>
          <Text style={{ color: c.brandForeground, fontWeight: "700", fontSize: 13 }}>{t("today.log")}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function ExtraLine({ l, first, onPress }: { l: LessonView; first: boolean; onPress: () => void }) {
  const t = useT();
  const { c } = useTheme();
  const name = l.subject?.name ?? "";
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
        pressed && { backgroundColor: c.muted },
      ]}
    >
      <View style={{ width: 58 }}>
        <Chip label={t("lesson.extra")} color={c.info} />
      </View>
      <View style={[styles.bar, { backgroundColor: subjectColor(name) }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>
          {l.section.label}
          {name ? <Text style={{ color: c.mutedForeground, fontWeight: "500" }}>{`  ${name}`}</Text> : null}
        </Text>
        <Text numberOfLines={1} style={[font.small, { color: c.mutedForeground }]}>
          {l.topics.map((x) => x.title).join(", ") || l.notes || ""}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
    </Pressable>
  );
}

function Arrow({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.arrow, { backgroundColor: c.card, borderColor: c.border, opacity: disabled ? 0.35 : pressed ? 0.7 : 1 }]}
    >
      <Ionicons name={icon} size={20} color={c.foreground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dayNav: { flexDirection: "row", alignItems: "center", gap: 12 },
  arrow: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 64 },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  done: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  pill: { paddingHorizontal: 12, paddingVertical: 6 },
});
