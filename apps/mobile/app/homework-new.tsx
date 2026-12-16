import { type AttachFile, type FileRef, type HomeworkBody, type HomeworkView, type MyLessonDay, subjectColor } from "@erp/contracts";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { HomeworkFields } from "../src/components/homework-fields";
import { Box, SectionLabel } from "../src/components/kit";
import { BackButton, Button, Note, Screen } from "../src/components/ui";
import { useT } from "../src/i18n";
import { api, errorMessage } from "../src/lib/api";
import { type HomeworkDraft, dueOptions } from "../src/lib/lessons";
import { type PickedFile, UploadError, uploadFile } from "../src/lib/upload";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

/**
 * Homework set outside a logged lesson (a project over a holiday, revision
 * before a test) for any section and subject the teacher teaches. It reaches
 * the section's families in the app at once.
 */
export default function NewHomeworkScreen() {
  const t = useT();
  const { c, radius } = useTheme();
  const q = useFetch<MyLessonDay>("/daily-log/mine");
  const today = q.data?.today ?? "";
  const [pick, setPick] = useState<string | null>(null);
  const [draft, setDraft] = useState<HomeworkDraft | null>(null);
  const [added, setAdded] = useState<PickedFile[]>([]);
  const [kept] = useState<FileRef[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const teaches = q.data?.teaches ?? [];
  const chosen = teaches.find((x) => `${x.section.id}/${x.subject.id}` === pick) ?? (teaches.length === 1 ? teaches[0] : undefined);
  const form = draft ?? (today ? { title: "", details: "", dueOn: dueOptions(today)[0] ?? null } : null);

  async function save() {
    if (!form || !chosen) return setError(t("hwNew.pick"));
    if (!form.title.trim()) return setError(t("lesson.needHomeworkTitle"));
    setBusy(true);
    setError(null);
    try {
      const attachments: AttachFile[] = [];
      for (const f of added) attachments.push(await uploadFile("homework-attachment", f));
      const body: HomeworkBody = {
        sectionId: chosen.section.id,
        subjectId: chosen.subject.id,
        title: form.title.trim(),
        details: form.details.trim() || null,
        dueOn: form.dueOn,
        attachments,
      };
      const hw = await api.post<HomeworkView>("/homework", body);
      setDone(t("hwNew.saved", { section: hw.section.label }));
      setDraft(null);
      setAdded([]);
    } catch (e) {
      setError(e instanceof UploadError ? t("lesson.uploadFailed", { name: e.message }) : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const footer =
    q.data && teaches.length > 0 ? (
      <View style={[styles.footer, { backgroundColor: c.card, borderTopColor: c.border }]}>
        <View style={{ maxWidth: 560, width: "100%", alignSelf: "center" }}>
          <Button label={t("hwNew.save")} icon="send" busy={busy} onPress={save} />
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
      ) : teaches.length === 0 ? (
        <Note tone="info">{t("hwNew.none")}</Note>
      ) : (
        <>
          {done ? <Note tone="success">{done}</Note> : null}
          {error ? <Note tone="danger">{error}</Note> : null}
          <View style={{ gap: 10 }}>
            <SectionLabel>{t("hwNew.for")}</SectionLabel>
            <View style={styles.choices} accessibilityRole="radiogroup">
              {teaches.map((x) => {
                const key = `${x.section.id}/${x.subject.id}`;
                const on = chosen ? `${chosen.section.id}/${chosen.subject.id}` === key : false;
                const color = subjectColor(x.subject.name);
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="radio"
                    accessibilityLabel={`${x.section.label} ${x.subject.name}`}
                    accessibilityState={{ checked: on }}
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
                      {x.section.label} · {x.subject.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <Box>
            <HomeworkFields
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

const styles = StyleSheet.create({
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1.5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
