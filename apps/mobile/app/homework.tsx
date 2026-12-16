import Ionicons from "@expo/vector-icons/Ionicons";
import { type HomeworkView, type MyHomework, subjectColor } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FileRow } from "../src/components/file-row";
import { Box, Chip, Empty, SectionLabel } from "../src/components/kit";
import { BackButton, Button, Note } from "../src/components/ui";
import { useLocale, useT } from "../src/i18n";
import { dayTitle, shortDay } from "../src/lib/format";
import { dueWords, splitHomework } from "../src/lib/lessons";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

/**
 * A child's homework (or a student's own): what is still to do, soonest
 * first, then what was set in the last two weeks; and what the class was
 * taught on the last few school days, so a parent can ask about it.
 */
export default function HomeworkScreen() {
  const { studentId } = useLocalSearchParams<{ studentId?: string }>();
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const q = useFetch<MyHomework>("/my/homework", { studentId });
  const d = q.data;
  const { due, earlier } = d ? splitHomework(d.items, d.today) : { due: [], earlier: [] };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={q.refreshing} onRefresh={() => void q.refresh()} tintColor={c.brand} colors={[c.brand]} />}
      >
        <View style={{ flexDirection: "row" }}>
          <BackButton />
        </View>
        <View style={{ gap: 4 }}>
          <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
            {t("hw.title")}
          </Text>
          {d ? (
            <Text style={[font.body, { color: c.mutedForeground }]}>
              {d.student.name}
              {d.student.section ? ` · ${d.student.section}` : ""}
            </Text>
          ) : null}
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
            {d.items.length === 0 ? (
              <Box>
                <Empty icon="book-outline" title={t("hw.none")} body={t("hw.noneBody")} />
              </Box>
            ) : null}

            {due.length > 0 ? (
              <View style={{ gap: 10 }}>
                <SectionLabel>{`${t("hw.toDo")} · ${due.length}`}</SectionLabel>
                {due.map((h) => (
                  <HomeworkCard key={h.id} h={h} today={d.today} />
                ))}
              </View>
            ) : null}

            {earlier.length > 0 ? (
              <View style={{ gap: 10 }}>
                <SectionLabel>{t("hw.earlier")}</SectionLabel>
                {earlier.map((h) => (
                  <HomeworkCard key={h.id} h={h} today={d.today} quiet />
                ))}
              </View>
            ) : null}

            <View style={{ gap: 10 }}>
              <SectionLabel>{t("hw.taught")}</SectionLabel>
              {d.taught.length === 0 ? (
                <Box>
                  <Text style={[font.body, { color: c.mutedForeground }]}>{t("hw.taughtNone")}</Text>
                </Box>
              ) : (
                <Box padded={false}>
                  {d.taught.map((day, i) => (
                    <View key={day.date} style={[styles.day, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
                      <Text style={[font.small, { color: c.foreground, fontWeight: "700" }]}>{dayTitle(day.date, locale)}</Text>
                      {day.lessons.map((l, j) => (
                        <View key={j} style={styles.lesson}>
                          <View style={[styles.dot, { backgroundColor: subjectColor(l.subject ?? "") }]} />
                          <View style={{ flex: 1 }}>
                            <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{l.subject ?? t("hw.general")}</Text>
                            <Text style={[font.small, { color: c.mutedForeground }]}>{l.topics.length ? l.topics.join(", ") : t("hw.taughtNotes")}</Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  ))}
                </Box>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function HomeworkCard({ h, today, quiet }: { h: HomeworkView; today: string; quiet?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const when = dueWords(h.dueOn, today);
  const urgent = when?.key === "hw.dueToday" || when?.key === "hw.dueTomorrow";
  const subject = h.subject?.name ?? t("hw.general");
  const color = subjectColor(h.subject?.name ?? "");
  return (
    <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl, borderLeftColor: color, opacity: quiet ? 0.92 : 1 }]}>
      <View style={styles.cardTop}>
        <Text style={[font.small, { color, fontWeight: "700", flex: 1 }]}>{subject}</Text>
        {when ? (
          <Chip
            label={t(when.key, { date: when.date ? shortDay(when.date, locale) : "" })}
            color={urgent ? c.warning : when.key === "hw.wasDue" ? c.mutedForeground : c.info}
            solid={urgent && !quiet}
            icon={urgent ? "alarm-outline" : undefined}
          />
        ) : null}
      </View>
      <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{h.title}</Text>
      {h.details ? <Text style={[font.body, { color: c.foreground, opacity: 0.85 }]}>{h.details}</Text> : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Ionicons name="person-circle-outline" size={14} color={c.mutedForeground} />
        <Text style={[font.small, { color: c.mutedForeground }]}>{t("hw.setOn", { date: shortDay(h.setOn, locale), name: h.setBy })}</Text>
      </View>
      {h.files.length > 0 ? (
        <View style={[styles.files, { borderColor: c.border, borderRadius: radius.lg }]}>
          {h.files.map((f, i) => (
            <FileRow key={f.id} name={f.name} contentType={f.contentType} size={f.size} url={f.url} first={i === 0} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 20, gap: 22, maxWidth: 560, width: "100%", alignSelf: "center", paddingBottom: 32 },
  card: { padding: 16, gap: 8, borderWidth: 1, borderLeftWidth: 4 },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  files: { borderWidth: 1, overflow: "hidden", marginTop: 4 },
  day: { padding: 14, gap: 10 },
  lesson: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
});
