import Ionicons from "@expo/vector-icons/Ionicons";
import { type DiaryKind, type HomeworkView, type MyHomework, subjectColor } from "@erp/contracts";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { OfflineBar } from "../components/offline-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { FileRow } from "../components/file-row";
import { Box, Chip, Empty, SectionLabel } from "../components/kit";
import { FamilyHeader, NoChild, useShownChild } from "../components/family-header";
import { HelpButton } from "../components/tour";
import { BackButton, Button, Note } from "../components/ui";
import { useLocale, useT } from "../i18n";
import { api, errorMessage } from "../lib/api";
import { dayTitle, shortDay } from "../lib/format";
import { diaryByDay, dueWords, splitHomework } from "../lib/lessons";
import { useFetch } from "../lib/use-fetch";
import { font, useTheme } from "../theme";

/**
 * A child's diary (or a student's own): the homework still to do, soonest
 * first; then everything posted in the last two weeks by day and by subject,
 * homework, classwork and the class teacher's notes; and what the class was
 * taught on the last few school days, so a parent can ask about it. When the
 * school asks, a parent taps Seen on each post.
 */
/**
 * A child's diary: homework still to do, then the last two weeks by day. A
 * tab for families (the child picked on Home, with the children to switch
 * between), or opened for one child from a link.
 */
export function Diary({ studentId: linked, tab = false }: { studentId?: string; tab?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  // the child on screen: the one a link names, then the one picked in the switcher
  const { kids, child, studentId, ready } = useShownChild(linked);
  const q = useFetch<MyHomework>(ready ? "/my/homework" : null, { studentId });
  const d = q.data;
  const due = d ? splitHomework(d.items, d.today).due : [];
  const days = d ? diaryByDay(d.items) : [];

  const markSeen = (h: HomeworkView) => {
    if (!d) return Promise.resolve();
    return api
      .post(`/my/homework/${h.id}/seen`, { studentId: d.student.id })
      .then(() => q.setData((cur) => (cur ? { ...cur, items: cur.items.map((x) => (x.id === h.id ? { ...x, seenByMe: true } : x)) } : cur)));
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={q.refreshing} onRefresh={() => void q.refresh()} tintColor={c.brand} colors={[c.brand]} />}
      >
        <OfflineBar />
        {tab ? (
          <FamilyHeader kids={kids} child={child} right={<HelpButton topic="diary" />} />
        ) : (
          <View style={{ flexDirection: "row" }}>
            <BackButton />
          </View>
        )}
        {tab ? null : (
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
            <View style={{ gap: 4, flex: 1 }}>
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
            <HelpButton topic="diary" />
          </View>
        )}
        <NoChild kids={kids} />

        {!ready ? null : q.error && !d ? (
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
                <Box padded={false}>
                  {due.map((h, i) => (
                    <ToDoLine key={h.id} h={h} today={d.today} first={i === 0} />
                  ))}
                </Box>
              </View>
            ) : null}

            {days.length > 0 ? (
              <View style={{ gap: 10 }}>
                {due.length > 0 ? <SectionLabel>{t("hw.diary")}</SectionLabel> : null}
                {days.map((day) => (
                  <View key={day.date} style={{ gap: 8 }}>
                    <Text style={[font.small, { color: c.mutedForeground, fontWeight: "700" }]}>{dayTitle(day.date, locale)}</Text>
                    <Box padded={false}>
                      {day.groups.map((g, i) => (
                        <View
                          key={g.subject ?? "class-teacher"}
                          style={[styles.group, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}
                        >
                          <View style={styles.groupHead}>
                            <View style={[styles.dot, { backgroundColor: g.subject ? subjectColor(g.subject) : c.brand }]} />
                            <Text style={[font.small, { color: g.subject ? subjectColor(g.subject) : c.brand, fontWeight: "700" }]}>
                              {g.subject ?? t("diary.classTeacher")}
                            </Text>
                          </View>
                          {g.items.map((h) => (
                            <Post key={h.id} h={h} today={d.today} onSeen={markSeen} />
                          ))}
                        </View>
                      ))}
                    </Box>
                  </View>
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
                          <View style={[styles.dot, { marginTop: 6, backgroundColor: subjectColor(l.subject ?? "") }]} />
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

/** One line of what is still to do: subject, what, and when it is due. */
function ToDoLine({ h, today, first }: { h: HomeworkView; today: string; first: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const when = dueWords(h.dueOn, today);
  const urgent = when?.key === "hw.dueToday" || when?.key === "hw.dueTomorrow";
  const color = subjectColor(h.subject?.name ?? "");
  return (
    <View style={[styles.todo, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
      <View style={[styles.bar, { backgroundColor: color }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[font.small, { color, fontWeight: "700" }]}>{h.subject?.name ?? t("hw.general")}</Text>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]} numberOfLines={2}>
          {h.title}
        </Text>
      </View>
      {when ? (
        <Chip
          label={t(when.key, { date: when.date ? shortDay(when.date, locale) : "" })}
          color={urgent ? c.warning : c.info}
          solid={urgent}
          icon={urgent ? "alarm-outline" : undefined}
        />
      ) : null}
    </View>
  );
}

const KIND_ICON: Record<DiaryKind, "book-outline" | "easel-outline" | "megaphone-outline"> = {
  homework: "book-outline",
  classwork: "easel-outline",
  note: "megaphone-outline",
};

/** A post in the diary, with Seen when the school asks for it. */
function Post({ h, today, onSeen }: { h: HomeworkView; today: string; onSeen: (h: HomeworkView) => Promise<void> }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const when = h.kind === "homework" ? dueWords(h.dueOn, today) : null;
  const tint = h.kind === "note" ? c.warning : h.kind === "classwork" ? c.brand : c.info;

  const seen = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSeen(h);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.post}>
      <View style={styles.postTop}>
        <Chip label={t(`diary.${h.kind}`)} color={tint} icon={KIND_ICON[h.kind]} />
        {when ? (
          <Text style={[font.small, { color: when.key === "hw.wasDue" ? c.mutedForeground : c.foreground, fontWeight: "600" }]}>
            {t(when.key, { date: when.date ? shortDay(when.date, locale) : "" })}
          </Text>
        ) : null}
      </View>
      <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{h.title}</Text>
      {h.details ? <Text style={[font.body, { color: c.foreground, opacity: 0.85 }]}>{h.details}</Text> : null}
      {h.files.length > 0 ? (
        <View style={[styles.files, { borderColor: c.border, borderRadius: radius.lg }]}>
          {h.files.map((f, i) => (
            <FileRow key={f.id} name={f.name} contentType={f.contentType} size={f.size} url={f.url} first={i === 0} />
          ))}
        </View>
      ) : null}
      <View style={styles.postFoot}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
          <Ionicons name="person-circle-outline" size={14} color={c.mutedForeground} />
          <Text style={[font.small, { color: c.mutedForeground }]} numberOfLines={1}>
            {h.setBy}
          </Text>
        </View>
        {h.seenByMe === true ? (
          <View style={styles.seen} accessibilityLabel={t("diary.seenSaid")}>
            <Ionicons name="checkmark-done" size={16} color={c.success} />
            <Text style={[font.small, { color: c.success, fontWeight: "700" }]}>{t("diary.seen")}</Text>
          </View>
        ) : h.seenByMe === false ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t("diary.markSeen")}: ${h.title}`}
            disabled={busy}
            onPress={() => void seen()}
            hitSlop={8}
            style={({ pressed }) => [styles.seenButton, { borderColor: c.brand, borderRadius: radius.full, opacity: pressed || busy ? 0.7 : 1 }]}
          >
            {busy ? <ActivityIndicator size="small" color={c.brand} /> : <Ionicons name="eye-outline" size={15} color={c.brand} />}
            <Text style={{ color: c.brand, fontWeight: "700", fontSize: 13 }}>{t("diary.markSeen")}</Text>
          </Pressable>
        ) : null}
      </View>
      {error ? <Note tone="danger">{error}</Note> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 16, paddingTop: 12, gap: 16, maxWidth: 520, width: "100%", alignSelf: "center", paddingBottom: 32 },
  todo: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  group: { paddingVertical: 12, paddingHorizontal: 14, gap: 4 },
  groupHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 2 },
  post: { gap: 6, paddingVertical: 8 },
  postTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  postFoot: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 2 },
  seen: { flexDirection: "row", alignItems: "center", gap: 4 },
  seenButton: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1.5, paddingHorizontal: 12, paddingVertical: 6 },
  files: { borderWidth: 1, overflow: "hidden", marginTop: 4 },
  day: { padding: 14, gap: 10 },
  lesson: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
