import Ionicons from "@expo/vector-icons/Ionicons";
import { type ClassTestBody, type ClassTestView, TEST_NAMES, type TestTargets, subjectColor } from "@erp/contracts";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Box, SectionLabel } from "../src/components/kit";
import { BackButton, Button, Field, Note, Screen } from "../src/components/ui";
import { useLocale, useT } from "../src/i18n";
import { api, errorMessage } from "../src/lib/api";
import { shortDay } from "../src/lib/format";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

type Draft = { pick: string | null; name: string; date: string | null; maxMarks: string; passMarks: string; syllabus: string };
type Finished = { message: string; removed: boolean };

/** How many of a section's school days to offer as the test's day. */
const DAYS_SHOWN = 24;

/**
 * Set a class test for a section and subject the teacher teaches (the class
 * teacher, any subject of their section): its name, day, marks and what it
 * covers. With an id, the same form changes a test still to come, or
 * removes it. Families of the section are told in the app when it is set
 * for a day still to come, and when it moves.
 */
export default function NewTestScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const targets = useFetch<TestTargets>("/tests/targets");
  const existing = useFetch<ClassTestView>(id ? `/tests/${id}` : null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [finished, setFinished] = useState<Finished | null>(null);

  const sections = targets.data?.sections ?? [];
  const today = targets.data?.today ?? "";
  const x = existing.data;
  const options = sections.flatMap((s) => s.subjects.map((sub) => ({ key: `${s.id}/${sub.id}`, section: s, subject: sub })));
  const fresh: Draft | null = targets.data
    ? {
        pick: options.length === 1 ? options[0]!.key : null,
        name: "",
        date: null,
        maxMarks: "20",
        passMarks: "",
        syllabus: "",
      }
    : null;
  const fromTest: Draft | null = x
    ? {
        pick: `${x.section.id}/${x.subject.id}`,
        name: x.name,
        date: x.date,
        maxMarks: String(x.maxMarks),
        passMarks: x.passMarks == null ? "" : String(x.passMarks),
        syllabus: x.syllabus ?? "",
      }
    : null;
  const form = draft ?? (id ? fromTest : fresh);
  const chosen = options.find((o) => o.key === form?.pick);
  // the chosen section's school days; a test being changed keeps its own day on offer
  const days = (sections.find((s) => s.id === (chosen?.section.id ?? x?.section.id))?.days ?? []).slice(0, DAYS_SHOWN);
  const day = form?.date ?? days.find((d) => d > today) ?? days[0] ?? null;
  const dayChoices = day && !days.includes(day) ? [day, ...days] : days;
  const loading = !targets.data || (id && !x);
  const failed = targets.error ?? (id ? existing.error : null);

  const change = (patch: Partial<Draft>) => {
    if (!form) return;
    setSaved(false);
    setError(null);
    setDraft({ ...form, ...patch });
  };

  function body(): ClassTestBody | null {
    if (!form) return null;
    if (!id && !chosen) return (void setError(t("tests.form.pick")), null);
    if (form.name.trim().length < 2) return (void setError(t("tests.form.needName")), null);
    const max = Number(form.maxMarks.replace(",", "."));
    if (!form.maxMarks.trim() || !Number.isFinite(max) || max <= 0) return (void setError(t("tests.form.needMarks")), null);
    const pass = form.passMarks.trim() ? Number(form.passMarks.replace(",", ".")) : null;
    if (pass != null && (!Number.isFinite(pass) || pass < 0 || pass > max)) return (void setError(t("tests.form.badPass")), null);
    if (!day) return (void setError(t("tests.form.pick")), null);
    return {
      sectionId: chosen?.section.id ?? x!.section.id,
      subjectId: chosen?.subject.id ?? x!.subject.id,
      name: form.name.trim(),
      date: day,
      maxMarks: max,
      passMarks: pass,
      syllabus: form.syllabus.trim() || null,
    };
  }

  async function save() {
    const b = body();
    if (!b) return;
    setBusy("save");
    setError(null);
    try {
      if (id) {
        const { sectionId: _s, subjectId: _u, ...patch } = b;
        const next = await api.patch<ClassTestView>(`/tests/${id}`, patch);
        existing.setData(next);
        setDraft(null);
        setSaved(true);
      } else {
        const made = await api.post<ClassTestView>("/tests", b);
        const message = t(made.date > today ? "tests.form.setFuture" : "tests.form.setToday", { name: made.name, section: made.section.label });
        setFinished({ message, removed: false });
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!x) return;
    setBusy("remove");
    setError(null);
    try {
      await api.delete(`/tests/${x.id}`);
      setFinished({ message: t("tests.removed", { name: x.name }), removed: true });
    } catch (e) {
      setError(errorMessage(e));
      setRemoving(false);
    } finally {
      setBusy(null);
    }
  }

  function another() {
    setFinished(null);
    setDraft(null);
    setError(null);
  }

  const footer =
    form && !finished && !removing && (id || options.length > 0) ? (
      <View style={[styles.footer, { backgroundColor: c.card, borderTopColor: c.border }]}>
        <View style={{ maxWidth: 560, width: "100%", alignSelf: "center" }}>
          <Button
            label={t(id ? "tests.form.saveChanges" : "tests.form.save")}
            icon={id ? "save-outline" : "checkmark"}
            busy={busy === "save"}
            disabled={Boolean(busy) || (Boolean(id) && !draft)}
            onPress={() => void save()}
          />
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
          {t(id ? "tests.form.edit" : "tests.form.title")}
        </Text>
        <Text style={[font.body, { color: c.mutedForeground }]}>{x ? `${x.section.label} ${x.subject.name}` : t("tests.form.hint")}</Text>
      </View>

      {failed && loading ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{failed}</Note>
          <Button
            label={t("common.tryAgain")}
            variant="secondary"
            onPress={() => {
              void targets.reload();
              if (id) void existing.reload();
            }}
          />
        </View>
      ) : loading || !form ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : finished ? (
        <Box>
          <View style={{ alignItems: "center", gap: 12, paddingVertical: 8 }}>
            <View style={[styles.done, { backgroundColor: finished.removed ? c.muted : c.successSoft }]}>
              <Ionicons name={finished.removed ? "trash-outline" : "checkmark"} size={26} color={finished.removed ? c.mutedForeground : c.success} />
            </View>
            <Text accessibilityRole="alert" style={[font.body, { color: c.foreground, textAlign: "center", fontWeight: "600" }]}>
              {finished.message}
            </Text>
            <View style={{ alignSelf: "stretch", gap: 8, marginTop: 4 }}>
              {finished.removed ? null : <Button label={t("tests.form.another")} icon="add" variant="secondary" onPress={another} />}
              <Button label={t("common.done")} onPress={() => router.back()} />
            </View>
          </View>
        </Box>
      ) : !id && options.length === 0 ? (
        <Note tone="info">{t("tests.form.none")}</Note>
      ) : (
        <>
          {saved && !draft ? <Note tone="success">{t("tests.form.saved")}</Note> : null}
          {error ? <Note tone="danger">{error}</Note> : null}

          {id ? null : (
            <View style={{ gap: 10 }}>
              <SectionLabel>{t("tests.form.for")}</SectionLabel>
              <View style={styles.choices} accessibilityRole="radiogroup">
                {options.map((o) => {
                  const on = form.pick === o.key;
                  return (
                    <Pressable
                      key={o.key}
                      accessibilityRole="radio"
                      accessibilityLabel={`${o.section.label} ${o.subject.name}`}
                      accessibilityState={{ checked: on }}
                      aria-checked={on}
                      onPress={() => change({ pick: o.key, date: form.date && o.section.days.includes(form.date) ? form.date : null })}
                      style={({ pressed }) => [
                        styles.choice,
                        { borderRadius: radius.lg, borderColor: on ? c.brand : c.border, backgroundColor: on ? c.accent : c.card, opacity: pressed ? 0.8 : 1 },
                      ]}
                    >
                      <View style={[styles.dot, { backgroundColor: subjectColor(o.subject.name) }]} />
                      <Text style={{ color: c.foreground, fontWeight: on ? "700" : "500", fontSize: 14 }}>
                        {o.section.label} · {o.subject.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          <Box>
            <View style={{ gap: 14 }}>
              <View style={{ gap: 8 }}>
                <Field
                  label={t("tests.form.name")}
                  value={form.name}
                  onChangeText={(name) => change({ name })}
                  placeholder={t("tests.form.namePlaceholder")}
                  maxLength={60}
                />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
                  {TEST_NAMES.map((n) => (
                    <Pill key={n} label={n} on={form.name === n} onPress={() => change({ name: n })} />
                  ))}
                </ScrollView>
              </View>

              <View style={{ gap: 8 }}>
                <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{t("tests.form.day")}</Text>
                {dayChoices.length ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityRole="radiogroup">
                    {dayChoices.map((d) => (
                      <Pill
                        key={d}
                        radio
                        label={
                          days.includes(d) ? (d === today ? t("exams.today") : shortDay(d, locale)) : t("tests.form.otherDay", { date: shortDay(d, locale) })
                        }
                        on={d === day}
                        onPress={() => change({ date: d })}
                      />
                    ))}
                  </ScrollView>
                ) : (
                  <Text style={[font.small, { color: c.mutedForeground }]}>{t("tests.form.pick")}</Text>
                )}
              </View>

              <View style={{ flexDirection: "row", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Field
                    label={t("tests.form.outOf")}
                    value={form.maxMarks}
                    onChangeText={(maxMarks) => change({ maxMarks })}
                    keyboardType="decimal-pad"
                    maxLength={6}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Field
                    label={t("tests.form.pass")}
                    value={form.passMarks}
                    onChangeText={(passMarks) => change({ passMarks })}
                    keyboardType="decimal-pad"
                    maxLength={6}
                  />
                </View>
              </View>

              <Field
                label={t("tests.form.covers")}
                hint={t("tests.form.coversHint")}
                value={form.syllabus}
                onChangeText={(syllabus) => change({ syllabus })}
                placeholder={t("tests.form.coversPlaceholder")}
                multiline
                maxLength={500}
                style={{ minHeight: 64, textAlignVertical: "top", paddingTop: 10 }}
              />
            </View>
          </Box>

          {x?.can.remove ? (
            removing ? (
              <Box>
                <View style={{ gap: 12 }}>
                  <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>
                    {t("tests.removeSure", { name: x.name, section: x.section.label, subject: x.subject.name })}
                  </Text>
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Button label={t("common.cancel")} variant="ghost" disabled={busy === "remove"} onPress={() => setRemoving(false)} />
                    </View>
                    <View style={{ flex: 1.4 }}>
                      <Button label={t("tests.removeYes")} icon="trash-outline" variant="danger" busy={busy === "remove"} onPress={() => void remove()} />
                    </View>
                  </View>
                </View>
              </Box>
            ) : (
              <Button label={t("tests.remove")} icon="trash-outline" variant="ghost" disabled={Boolean(busy)} onPress={() => setRemoving(true)} />
            )
          ) : null}
        </>
      )}
    </Screen>
  );
}

function Pill({ label, on, onPress, radio }: { label: string; on: boolean; onPress: () => void; radio?: boolean }) {
  const { c, radius } = useTheme();
  return (
    <Pressable
      accessibilityRole={radio ? "radio" : "button"}
      accessibilityLabel={label}
      accessibilityState={radio ? { checked: on } : undefined}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        { borderRadius: radius.lg, borderColor: on ? c.brandFill : c.border, backgroundColor: on ? c.brandFill : c.card, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <Text style={{ color: on ? c.brandForeground : c.foreground, fontWeight: "600", fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1.5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pill: { paddingHorizontal: 14, paddingVertical: 9, borderWidth: 1 },
  done: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
});
