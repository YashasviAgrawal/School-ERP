import { type AttachFile, type DiaryKind, type FileRef, type HomeworkBody, type HomeworkView, type MyLessonDay, subjectColor } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { DraftNote } from "../src/components/draft";
import { HomeworkFields } from "../src/components/homework-fields";
import { Box, SectionLabel } from "../src/components/kit";
import { BackButton, Button, Note, Screen, Segmented } from "../src/components/ui";
import { useT } from "../src/i18n";
import { api, errorMessage } from "../src/lib/api";
import { useDraft } from "../src/lib/drafts";
import { type HomeworkDraft, dueOptions } from "../src/lib/lessons";
import { type PickedFile, UploadError, uploadFile } from "../src/lib/upload";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

/**
 * A post to the diary outside a logged lesson: homework, classwork or a note,
 * for any section and subject the teacher teaches. A class teacher can also
 * write a note to the whole section. Families see it in the app at once and
 * hear about it in the school's daily digest. What is typed is kept on the
 * phone as a draft until it is posted (photos and files aren't).
 */
export default function NewHomeworkScreen() {
  const t = useT();
  const { c, radius } = useTheme();
  const q = useFetch<MyLessonDay>("/daily-log/mine");
  const today = q.data?.today ?? "";
  const [kind, setKind] = useState<DiaryKind>("homework");
  // My classes opens the form on one section and subject
  const { target } = useLocalSearchParams<{ target?: string }>();
  const [pick, setPick] = useState<string | null>(target ?? null);
  const [draft, setDraft] = useState<HomeworkDraft | null>(null);
  const [added, setAdded] = useState<PickedFile[]>([]);
  const [kept] = useState<FileRef[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // a note can also go to a whole section the teacher is class teacher of
  const targets: Target[] = [
    ...(kind === "note" ? (q.data?.classTeacherOf ?? []).map((section) => ({ key: `${section.id}/`, section, subject: null })) : []),
    ...(q.data?.teaches ?? []).map((x) => ({ key: `${x.section.id}/${x.subject.id}`, section: x.section, subject: x.subject })),
  ];
  const anything = (q.data?.teaches.length ?? 0) + (q.data?.classTeacherOf.length ?? 0) > 0;
  const chosen = targets.find((x) => x.key === pick) ?? (targets.length === 1 ? targets[0] : undefined);
  const form = draft ?? (today ? { title: "", details: "", dueOn: dueOptions(today)[0] ?? null } : null);

  // the draft on the phone, brought back once the day is known
  const drafted = useDraft<DiaryDraft>(`diary:${target ?? ""}`);
  const [took, setTook] = useState(false);
  const [back, setBack] = useState<{ savedAt: string; files: number; json: string } | null>(null);
  if (drafted.ready && !took && today) {
    setTook(true);
    const d = drafted.found;
    if (d) {
      const due = d.data.form.dueOn && dueOptions(today).includes(d.data.form.dueOn) ? d.data.form.dueOn : (dueOptions(today)[0] ?? null);
      setKind(d.data.kind);
      if (d.data.pick && !target) setPick(d.data.pick);
      setDraft({ ...d.data.form, dueOn: due });
      setBack({ savedAt: d.savedAt, files: d.data.files, json: JSON.stringify(d.data) });
    }
  }
  const typed = Boolean(draft && (draft.title.trim() || draft.details.trim()));
  const keepDraft = drafted.save;
  useEffect(() => {
    if (!took) return;
    const data: DiaryDraft | null = draft && typed ? { kind, pick, form: draft, files: added.length } : null;
    // just opening the form doesn't count as typing it again
    if (data && back && JSON.stringify(data) === back.json) return;
    keepDraft(data);
  }, [took, typed, draft, kind, pick, added.length, back, keepDraft]);

  const discard = () => {
    drafted.drop();
    setBack(null);
    setDraft(null);
    setAdded([]);
    setKind("homework");
    setPick(target ?? null);
  };

  async function save() {
    if (!form || !chosen) return setError(t("hwNew.pick"));
    if (!form.title.trim()) return setError(t("lesson.needHomeworkTitle"));
    setBusy(true);
    setError(null);
    try {
      const attachments: AttachFile[] = [];
      for (const f of added) attachments.push(await uploadFile("homework-attachment", f));
      const body: HomeworkBody = {
        kind,
        sectionId: chosen.section.id,
        subjectId: chosen.subject?.id ?? null,
        title: form.title.trim(),
        details: form.details.trim() || null,
        dueOn: kind === "homework" ? form.dueOn : null,
        attachments,
      };
      const hw = await api.post<HomeworkView>("/homework", body);
      setDone(t("hwNew.saved", { section: hw.section.label }));
      drafted.drop();
      setBack(null);
      setDraft(null);
      setAdded([]);
    } catch (e) {
      setError(e instanceof UploadError ? t("lesson.uploadFailed", { name: e.message }) : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const footer =
    q.data && anything ? (
      <View style={[styles.footer, { backgroundColor: c.card, borderTopColor: c.border }]}>
        <View style={{ maxWidth: 560, width: "100%", alignSelf: "center" }}>
          <Button label={t("hwNew.save")} icon="send" busy={busy} onPress={save} />
          {typed ? <Text style={[font.small, { color: c.mutedForeground, textAlign: "center", marginTop: 6 }]}>{t("draft.kept")}</Text> : null}
        </View>
      </View>
    ) : null;

  return (
    <Screen footer={footer}>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      <View style={{ gap: 4 }}>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
          {t("hwNew.title")}
        </Text>
        <Text style={[font.body, { color: c.mutedForeground }]}>{t("hwNew.hint")}</Text>
      </View>

      {q.error && !q.data ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{q.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
        </View>
      ) : !q.data || !form ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : !anything ? (
        <Note tone="info">{t("hwNew.none")}</Note>
      ) : (
        <>
          {done ? <Note tone="success">{done}</Note> : null}
          {error ? <Note tone="danger">{error}</Note> : null}
          {back ? <DraftNote savedAt={back.savedAt} files={back.files} onDiscard={discard} /> : null}
          <View style={{ gap: 10 }}>
            <SectionLabel>{t("hwNew.what")}</SectionLabel>
            <Segmented
              value={kind}
              onChange={(k) => {
                setDone(null);
                setKind(k);
              }}
              options={KINDS.map((k) => ({ value: k, label: t(`diary.${k}`) }))}
            />
          </View>
          <View style={{ gap: 10 }}>
            <SectionLabel>{t("hwNew.for")}</SectionLabel>
            <View style={styles.choices} accessibilityRole="radiogroup">
              {targets.map((x) => {
                const key = x.key;
                const on = chosen?.key === key;
                const name = x.subject?.name ?? t("hwNew.whole");
                const color = x.subject ? subjectColor(x.subject.name) : c.brand;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="radio"
                    accessibilityLabel={`${x.section.label} ${name}`}
                    accessibilityState={{ checked: on }}
                    aria-checked={on}
                    onPress={() => {
                      setDone(null);
                      setPick(key);
                    }}
                    style={({ pressed }) => [
                      styles.choice,
                      { borderRadius: radius.lg, borderColor: on ? c.brand : c.border, backgroundColor: on ? c.accent : c.card, opacity: pressed ? 0.8 : 1 },
                    ]}
                  >
                    <View style={[styles.dot, { backgroundColor: color }]} />
                    <Text style={{ color: c.foreground, fontWeight: on ? "700" : "500", fontSize: 14 }}>
                      {x.section.label} · {name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          {chosen && !chosen.subject ? <Note tone="info">{t("hwNew.wholeHint", { section: chosen.section.label })}</Note> : null}
          <Box>
            <HomeworkFields
              kind={kind}
              value={form}
              onChange={(v) => {
                setDone(null);
                setDraft(v);
              }}
              setOn={today}
              kept={kept}
              added={added}
              onKept={() => undefined}
              onAdded={setAdded}
              onError={setError}
            />
          </Box>
        </>
      )}
    </Screen>
  );
}

const KINDS: DiaryKind[] = ["homework", "classwork", "note"];
type Target = { key: string; section: { id: string; label: string }; subject: { id: string; name: string } | null };
/** What a diary post's draft keeps: the words and choices, and how many files were picked (they aren't kept). */
type DiaryDraft = { kind: DiaryKind; pick: string | null; form: HomeworkDraft; files: number };

const styles = StyleSheet.create({
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1.5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
