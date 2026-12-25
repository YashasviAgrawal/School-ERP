import Ionicons from "@expo/vector-icons/Ionicons";
import { type AttachFile, type FileRef, type LessonForm, type LessonView, subjectColor } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { DraftNote } from "../src/components/draft";
import { HomeworkFields } from "../src/components/homework-fields";
import { Box, Chip, SectionLabel, TextButton } from "../src/components/kit";
import { BackButton, Button, Field, Note, Screen } from "../src/components/ui";
import { useLocale, useT } from "../src/i18n";
import { api, errorMessage } from "../src/lib/api";
import { useDraft } from "../src/lib/drafts";
import { dayTitle, shortDay } from "../src/lib/format";
import { type LessonDraft, type TopicMark, draftFrom, dueOptions, isDirty, lessonBody, lessonProblem, nextMark, openChapters } from "../src/lib/lessons";
import { type PickedFile, UploadError, uploadFile } from "../src/lib/upload";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

/**
 * Logging one period: tick the topics taught (twice for one the class has
 * finished), a note for the principal, and homework with a due day and
 * files. Homework set today reaches the section's families in the app.
 * Saving again changes the log; a period logged by another teacher is
 * read-only. What is ticked and typed is kept on the phone as a draft until
 * it is saved, unless the log was changed at school meanwhile.
 */
/** What a period's draft keeps: the ticks and words, the log as it was (to tell if it changed since), and how many files were picked (they aren't kept). */
type LogDraft = { draft: LessonDraft; base: string; files: number };

export default function LessonScreen() {
  const p = useLocalSearchParams<{ sectionId: string; subjectId?: string; date: string; periodNo?: string }>();
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const q = useFetch<LessonForm>("/daily-log/form", {
    sectionId: p.sectionId,
    subjectId: p.subjectId || undefined,
    date: p.date,
    periodNo: p.periodNo || undefined,
  });
  const [seen, setSeen] = useState<LessonForm | null>(null);
  const [base, setBase] = useState<LessonDraft | null>(null);
  const [draft, setDraft] = useState<LessonDraft | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [showDone, setShowDone] = useState(false);
  const [kept, setKept] = useState<FileRef[]>([]);
  const [added, setAdded] = useState<PickedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<"plain" | "homework" | null>(null);

  const form = q.data;
  const filesChanged = added.length > 0 || kept.length !== (form?.log?.homework?.files.length ?? 0);
  const dirty = Boolean(draft && base && (isDirty(draft, base) || filesChanged));

  // a fresh form from the server sets the draft, unless it is being changed
  if (form && form !== seen) {
    setSeen(form);
    const fresh = draftFrom(form);
    setBase(fresh);
    if (!draft || !dirty) {
      setDraft(fresh);
      setKept(form.log?.homework?.files ?? []);
      setAdded([]);
      if (!seen) setOpen(openChapters(form, fresh.marks));
    }
  }

  // the draft on the phone, brought back over the log only if the log is as it was then
  const drafted = useDraft<LogDraft>(p.sectionId && p.date ? `lesson:${p.date}:${p.sectionId}:${p.subjectId ?? ""}:${p.periodNo ?? ""}` : null);
  const [took, setTook] = useState(false);
  const [back, setBack] = useState<{ savedAt: string; files: number; json: string } | null>(null);
  if (drafted.ready && !took && form && base) {
    setTook(true);
    const d = drafted.found;
    if (d && form.canLog && d.data.base === JSON.stringify(base)) {
      setDraft(d.data.draft);
      setOpen(openChapters(form, d.data.draft.marks));
      setBack({ savedAt: d.savedAt, files: d.data.files, json: JSON.stringify(d.data) });
    } else if (d) drafted.drop();
  }
  const keepDraft = drafted.save;
  const canLog = Boolean(form?.canLog);
  useEffect(() => {
    if (!took || !draft || !base || !canLog) return;
    const data: LogDraft | null = isDirty(draft, base) ? { draft, base: JSON.stringify(base), files: added.length } : null;
    if (data && back && JSON.stringify(data) === back.json) return;
    keepDraft(data);
  }, [took, draft, base, canLog, added.length, back, keepDraft]);

  const edit = (patch: Partial<LessonDraft>) => {
    setSaved(null);
    setError(null);
    setDraft((d) => (d ? { ...d, ...patch } : d));
  };

  async function save() {
    if (!form || !draft) return;
    const problem = lessonProblem(draft);
    if (problem) return setError(t(problem));
    setBusy(true);
    setError(null);
    try {
      const uploads: AttachFile[] = [];
      if (draft.homework) for (const f of added) uploads.push(await uploadFile("homework-attachment", f));
      const files = draft.homework ? [...kept.map((f) => ({ fileId: f.id })), ...uploads] : [];
      const body = lessonBody(form, draft, files);
      const log = form.log ? await api.put<LessonView>(`/daily-log/${form.log.id}`, body) : await api.post<LessonView>("/daily-log", body);
      drafted.drop();
      setBack(null);
      setSaved(log.homework ? "homework" : "plain");
      setAdded([]);
      setKept(log.homework?.files ?? []);
      setDraft(null);
      await q.reload();
    } catch (e) {
      setError(e instanceof UploadError ? t("lesson.uploadFailed", { name: e.message }) : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const readOnly = Boolean(form && !form.canLog);
  // chapters the section has finished, folded away so the one being taught comes first
  const finishedChapters = new Set(
    (form?.chapters ?? [])
      .filter((ch) => ch.topics.length > 0 && ch.topics.every((x) => x.finishedOn) && !ch.topics.some((x) => draft?.marks[x.id]))
      .map((ch) => ch.id),
  );
  const title = form ? [form.section.label, form.subject?.name].filter(Boolean).join(" · ") : "";
  const when = form ? `${dayTitle(form.date, locale)} · ${form.periodNo ? t("lesson.period", { n: form.periodNo }) : t("lesson.extra")}` : "";

  const footer =
    form && draft && !readOnly ? (
      <View style={[styles.footer, { backgroundColor: c.card, borderTopColor: c.border }]}>
        <View style={{ maxWidth: 560, width: "100%", alignSelf: "center", gap: 6 }}>
          {dirty ? <Text style={[font.small, { color: c.warning, textAlign: "center", fontWeight: "600" }]}>{t("lesson.unsaved")}</Text> : null}
          <Button
            label={saved && !dirty ? t("lesson.saved") : form.log ? t("lesson.saveChanges") : t("lesson.save")}
            icon={saved && !dirty ? "checkmark-circle" : "save-outline"}
            busy={busy}
            disabled={Boolean(form.log) && !dirty}
            onPress={save}
          />
        </View>
      </View>
    ) : null;

  return (
    <Screen footer={footer}>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      {q.error && !form ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{q.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
        </View>
      ) : !form || !draft ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : (
        <>
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={[styles.dot, { backgroundColor: subjectColor(form.subject?.name ?? "") }]} />
              <Text accessibilityRole="header" style={[font.title, { color: c.foreground, flexShrink: 1 }]}>
                {title}
              </Text>
            </View>
            <Text style={[font.body, { color: c.mutedForeground }]}>{when}</Text>
          </View>

          {readOnly ? <Note tone="info">{form.log ? t("lesson.readOnly", { name: form.log.teacher }) : t("lesson.cantLog")}</Note> : null}
          {saved && !dirty ? <Note tone="success">{t(saved === "homework" ? "lesson.savedHomework" : "lesson.saved")}</Note> : null}
          {error ? <Note tone="danger">{error}</Note> : null}
          {back && dirty ? (
            <DraftNote
              savedAt={back.savedAt}
              files={back.files}
              onDiscard={() => {
                drafted.drop();
                setBack(null);
                setDraft(base);
              }}
            />
          ) : null}

          {form.chapters.length === 0 ? (
            <Note tone="info">{t("lesson.noSyllabus")}</Note>
          ) : (
            <View style={{ gap: 10 }}>
              <SectionLabel>{t("lesson.topics")}</SectionLabel>
              {!readOnly ? <Text style={[font.small, { color: c.mutedForeground, marginTop: -4 }]}>{t("lesson.topicsHint")}</Text> : null}
              <Box padded={false}>
                {finishedChapters.size > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showDone }}
                    onPress={() => setShowDone((v) => !v)}
                    style={({ pressed }) => [styles.chapter, pressed && { backgroundColor: c.muted }]}
                  >
                    <Ionicons name="checkmark-done-circle" size={20} color={c.success} />
                    <Text style={[font.small, { color: c.mutedForeground, fontWeight: "600", flex: 1 }]}>
                      {showDone ? t("lesson.hideFinished") : t("lesson.showFinished", { n: finishedChapters.size })}
                    </Text>
                    <Ionicons name={showDone ? "chevron-up" : "chevron-down"} size={18} color={c.mutedForeground} />
                  </Pressable>
                ) : null}
                {form.chapters
                  .filter((ch) => showDone || !finishedChapters.has(ch.id))
                  .map((ch, i) => {
                    const isOpen = open.has(ch.id);
                    const done = ch.topics.filter((x) => x.finishedOn || draft.marks[x.id] === "finished").length;
                    const marked = ch.topics.filter((x) => draft.marks[x.id]).length;
                    return (
                      <View key={ch.id} style={(i > 0 || finishedChapters.size > 0) && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ expanded: isOpen }}
                          onPress={() =>
                            setOpen((o) => {
                              const n = new Set(o);
                              if (n.has(ch.id)) n.delete(ch.id);
                              else n.add(ch.id);
                              return n;
                            })
                          }
                          style={({ pressed }) => [styles.chapter, pressed && { backgroundColor: c.muted }]}
                        >
                          <View style={{ flex: 1, gap: 2 }}>
                            {ch.unit ? <Text style={[font.tiny, { color: c.mutedForeground }]}>{ch.unit}</Text> : null}
                            <Text style={[font.body, { color: c.foreground, fontWeight: "700" }]}>{ch.title}</Text>
                            <Text style={[font.small, { color: c.mutedForeground }]}>{t("lesson.chapterDone", { done, total: ch.topics.length })}</Text>
                          </View>
                          {marked > 0 ? <Chip label={String(marked)} color={c.brand} solid /> : null}
                          <Ionicons name={isOpen ? "chevron-up" : "chevron-down"} size={18} color={c.mutedForeground} />
                        </Pressable>
                        {isOpen
                          ? ch.topics.map((x) => (
                              <TopicRow
                                key={x.id}
                                title={x.title}
                                mark={draft.marks[x.id]}
                                finishedOn={x.finishedOn}
                                upNext={form.next.includes(x.id)}
                                disabled={readOnly}
                                onPress={() => {
                                  const m = nextMark(draft.marks[x.id]);
                                  const marks = { ...draft.marks };
                                  if (m) marks[x.id] = m;
                                  else delete marks[x.id];
                                  edit({ marks });
                                }}
                              />
                            ))
                          : null}
                      </View>
                    );
                  })}
              </Box>
            </View>
          )}

          <Field
            label={t("lesson.notes")}
            value={draft.notes}
            onChangeText={(notes) => edit({ notes })}
            placeholder={t("lesson.notesPlaceholder")}
            editable={!readOnly}
            multiline
            maxLength={1000}
            style={{ minHeight: 72, textAlignVertical: "top" }}
          />

          <View style={{ gap: 10 }}>
            <SectionLabel
              right={
                draft.homework && !readOnly ? (
                  <TextButton label={t("lesson.removeHomework")} icon="trash-outline" onPress={() => edit({ homework: null })} />
                ) : undefined
              }
            >
              {t("lesson.homework")}
            </SectionLabel>
            {!draft.homework ? (
              !readOnly ? (
                <Button
                  label={t("lesson.addHomework")}
                  icon="add-circle-outline"
                  variant="secondary"
                  onPress={() => edit({ homework: { title: "", details: "", dueOn: dueOptions(form.date)[0] ?? null } })}
                />
              ) : null
            ) : (
              <Box>
                <HomeworkFields
                  value={draft.homework}
                  onChange={(homework) => edit({ homework })}
                  setOn={form.date}
                  kept={kept}
                  added={added}
                  onKept={(k) => {
                    setSaved(null);
                    setKept(k);
                  }}
                  onAdded={(f) => {
                    setSaved(null);
                    setAdded(f);
                  }}
                  onError={setError}
                  readOnly={readOnly}
                />
              </Box>
            )}
          </View>
        </>
      )}
    </Screen>
  );
}

function TopicRow({
  title,
  mark,
  finishedOn,
  upNext,
  disabled,
  onPress,
}: {
  title: string;
  mark: TopicMark | undefined;
  finishedOn: string | null;
  upNext: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const tint = mark === "finished" ? c.success : mark === "covered" ? c.brand : c.mutedForeground;
  const state = mark === "finished" ? t("lesson.finished") : mark === "covered" ? t("lesson.taught") : null;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={[title, state, finishedOn && !mark ? t("lesson.finishedOn", { date: shortDay(finishedOn, locale) }) : null]
        .filter(Boolean)
        .join(". ")}
      accessibilityState={{ checked: mark === "finished" ? true : mark === "covered" ? "mixed" : false, disabled }}
      aria-checked={mark === "finished" ? true : mark === "covered" ? "mixed" : false}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.topic,
        { borderTopColor: c.border },
        mark && { backgroundColor: (mark === "finished" ? c.successSoft : c.accent) + "aa" },
        pressed && { opacity: 0.75 },
      ]}
    >
      <Ionicons name={mark === "finished" ? "checkmark-circle" : mark === "covered" ? "radio-button-on" : "ellipse-outline"} size={22} color={tint} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: mark ? "600" : "400" }]}>{title}</Text>
        {finishedOn && !mark ? <Text style={[font.small, { color: c.success }]}>{t("lesson.finishedOn", { date: shortDay(finishedOn, locale) })}</Text> : null}
      </View>
      {state ? (
        <Chip label={state} color={tint} solid={mark === "finished"} />
      ) : upNext && !finishedOn ? (
        <Chip label={t("lesson.upNext")} color={c.info} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  chapter: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  topic: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingLeft: 18,
    paddingRight: 14,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
