import Ionicons from "@expo/vector-icons/Ionicons";
import { type AttendanceToday, type Me, type MyClass, subjectColor } from "@erp/contracts";
import { router } from "expo-router";
import { type ComponentProps, useMemo } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { OfflineBar } from "../../src/components/offline-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Box, Chip, Empty, Header } from "../../src/components/kit";
import { CopyNote } from "../../src/components/offline";
import { HelpButton } from "../../src/components/tour";
import { Note } from "../../src/components/ui";
import { useLocale, useT } from "../../src/i18n";
import { classCards } from "../../src/lib/classes";
import { indiaDate, timeLabel } from "../../src/lib/format";
import { useRegistersOnPhone, useWhenAnySent } from "../../src/lib/offline";
import { offlineToday } from "../../src/lib/offline-core";
import { useSession } from "../../src/lib/session";
import { useFetch } from "../../src/lib/use-fetch";
import { font, useTheme } from "../../src/theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

/**
 * The design's "My classes" tab for teachers: each section they teach, with
 * today's register and the things they do for it (attendance, homework,
 * marks, class tests), each where their role and the school's plan allow.
 */
export default function ClassesTab() {
  const { me } = useSession();
  return me ? <ClassesFor me={me} /> : null;
}

function ClassesFor({ me }: { me: Me }) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const marks = me.modules.includes("attendance") && Boolean(me.permissions["attendance.mark"]);
  const homework = me.modules.includes("homework") && Boolean(me.permissions["homework.post"]);
  const examMarks = me.modules.includes("exams") && Boolean(me.permissions["marks.enter"]);
  const tests = me.modules.includes("exams") && Boolean(me.permissions["tests.manage"]);
  // copies on the phone: with no signal the classes and their registers still open
  const q = useFetch<MyClass[]>("/academics/my-classes", undefined, { keep: true });
  const day = useFetch<AttendanceToday>(marks ? "/attendance/today" : null, undefined, { keep: true });
  const todayDate = indiaDate();
  const dayData = useMemo(() => (day.data && day.savedAt ? offlineToday(day.data, todayDate) : day.data), [day.data, day.savedAt, todayDate]);
  const onPhone = useRegistersOnPhone(todayDate);
  useWhenAnySent(["register"], () => void day.reload());
  const cards = q.data ? classCards(q.data) : null;
  const dayOf = new Map((dayData?.sections ?? []).map((s) => [s.section.id, s]));
  const refreshing = q.refreshing || day.refreshing;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void Promise.all([q.refresh(), day.refresh()])} tintColor={c.brand} colors={[c.brand]} />
        }
      >
        <OfflineBar />
        <Header
          title={t("classes.title")}
          subtitle={cards && cards.length > 0 ? t(cards.length === 1 ? "classes.one" : "classes.count", { n: cards.length }) : undefined}
          right={<HelpButton topic="classes" />}
        />
        {q.error ? <Note tone="danger">{q.error}</Note> : null}
        {q.savedAt ? <CopyNote savedAt={q.savedAt} /> : null}
        {cards && cards.length === 0 ? <Empty icon="people-outline" title={t("classes.none")} body={t("classes.noneBody")} /> : null}
        {(cards ?? []).map((k) => {
          const today = dayOf.get(k.sectionId);
          const canMark = Boolean(today?.canMark);
          const open = today?.state === "open";
          const phone = Boolean(today && !today.marked && onPhone.has(k.sectionId));
          const register = !today
            ? null
            : phone
              ? t("off.classWaiting")
              : today.marked
                ? `${t("today.markedAt", { time: today.markedAt ? timeLabel(today.markedAt, locale) : "" })} · ${t("today.counts", { present: today.counts.present + today.counts.late, absent: today.counts.absent })}`
                : open
                  ? t("today.notMarked")
                  : (today.reason ?? "");
          const one = k.subjects.length === 1 ? k.subjects[0]! : null;
          return (
            <Box key={k.sectionId}>
              <View style={{ gap: 6 }}>
                <View style={styles.titleRow}>
                  <Text accessibilityRole="header" style={[font.heading, { color: c.foreground, fontSize: 19 }]}>
                    {k.label}
                  </Text>
                  {k.classTeacher ? <Chip label={t("classes.classTeacher")} color={c.brand} icon="star" /> : null}
                  <Text style={[font.small, { color: c.mutedForeground, marginLeft: "auto" }]}>{t("classes.students", { n: k.students })}</Text>
                </View>
                {k.subjects.length > 0 ? (
                  <View style={styles.subjects}>
                    {k.subjects.map((s) => (
                      <Chip key={s.id} label={s.name} color={subjectColor(s.name)} />
                    ))}
                  </View>
                ) : null}
                {register && canMark ? (
                  <View style={styles.register}>
                    <Ionicons
                      name={today?.marked ? "checkmark-circle" : phone ? "phone-portrait-outline" : open ? "alert-circle" : "moon-outline"}
                      size={16}
                      color={today?.marked ? c.success : phone ? c.warning : open ? c.warning : c.mutedForeground}
                    />
                    <Text style={[font.small, { color: c.mutedForeground, flexShrink: 1 }]}>{register}</Text>
                  </View>
                ) : null}
              </View>
              <View style={[styles.actions, { borderTopColor: c.border }]}>
                {marks && canMark ? (
                  <Action
                    icon="clipboard-outline"
                    label={t("classes.attendance")}
                    strong={open && !today?.marked && !phone}
                    onPress={() => router.push(`/register/${k.sectionId}`)}
                  />
                ) : null}
                {homework && (one || k.classTeacher || k.subjects.length > 0) ? (
                  <Action
                    icon="create-outline"
                    label={t("classes.homework")}
                    onPress={() => router.push(one ? { pathname: "/homework-new", params: { target: `${k.sectionId}/${one.id}` } } : "/homework-new")}
                  />
                ) : null}
                {examMarks && k.subjects.length > 0 ? <Action icon="ribbon-outline" label={t("classes.marks")} onPress={() => router.push("/marks")} /> : null}
                {tests && k.subjects.length > 0 ? (
                  <Action icon="document-text-outline" label={t("classes.tests")} onPress={() => router.push("/tests")} />
                ) : null}
              </View>
            </Box>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

function Action({ icon, label, onPress, strong }: { icon: IconName; label: string; onPress: () => void; strong?: boolean }) {
  const { c, radius } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.action, { borderRadius: radius.lg, backgroundColor: strong ? c.brand : c.accent, opacity: pressed ? 0.75 : 1 }]}
    >
      <Ionicons name={icon} size={16} color={strong ? c.brandForeground : c.brand} />
      <Text style={{ fontSize: 13, fontWeight: "700", color: strong ? c.brandForeground : c.brand }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 40, gap: 14 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  subjects: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  register: { flexDirection: "row", alignItems: "center", gap: 6 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 12, paddingTop: 12 },
  action: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8 },
});
