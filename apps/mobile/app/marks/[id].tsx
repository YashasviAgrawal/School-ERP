import Ionicons from "@expo/vector-icons/Ionicons";
import { type MarkSheetView, type SheetDraft, type SheetRow, fmtMarks, mergeTyped, sheetDraft } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Box, Chip, Empty } from "../../src/components/kit";
import { DraftNote } from "../../src/components/draft";
import { CopyNote, SaveOnPhone } from "../../src/components/offline";
import { BackButton, Button, Field, Note, Screen, type TextInputHandle } from "../../src/components/ui";
import { type Key, useLocale, useT } from "../../src/i18n";
import { api, errorMessage } from "../../src/lib/api";
import { useDraft } from "../../src/lib/drafts";
import { dayTitle, formatWhen, indiaDate, shortDay } from "../../src/lib/format";
import { type BoxProblem, SHEET_STATUS, TEST_RELEASE, entriesOf, problemOf, sheetFigures, shownMark } from "../../src/lib/marks";
import { outbox, owner, useOutboxItem, useWhenSent } from "../../src/lib/offline";
import { type SheetSave, sheetWithSave, waitsForNetwork } from "../../src/lib/offline-core";
import { useFetch } from "../../src/lib/use-fetch";
import { font, useTheme } from "../../src/theme";

type Texts = Record<string, string>;
/** phone, phoneSubmit: saved (or sent for checking) with no signal, waiting on the phone */
type Done = "saved" | "submitted" | "checked" | "returned" | "published" | "office" | "phone" | "phoneSubmit";

const textsOf = (v: MarkSheetView): Texts => Object.fromEntries(v.rows.map((r) => [r.student.id, shownMark(r)]));
const dirtyAgainst = (texts: Texts, v: MarkSheetView | null) =>
  Boolean(v && v.rows.some((r) => (texts[r.student.id] ?? "").trim().toUpperCase() !== shownMark(r)));

const PROBLEM: Record<Exclude<BoxProblem, null>, Key> = { bad: "marks.bad", over: "marks.over", decimals: "marks.decimals" };
const DONE: Record<Done, Key> = {
  saved: "marks.saved",
  submitted: "marks.submittedNote",
  checked: "marks.checkedNote",
  returned: "marks.returnedNote",
  published: "tests.publishedNote",
  office: "tests.officeNote",
  phone: "off.queuedMarks",
  phoneSubmit: "off.queuedSubmit",
};
const onPhone = (d: Done) => d === "phone" || d === "phoneSubmit";

/**
 * One mark sheet: a box per student for the mark (or AB for absent, EX for
 * exempt), the class figures as they are typed, and the next step: save,
 * send for checking, or for the class teacher, mark as checked or send back
 * with a note. A class test's sheet follows the school's rule for its marks:
 * the teacher's send, a check, or the office publishing them sends them to
 * families. With no signal the sheet opens from the copy on the phone, and
 * a save (or a send for checking) waits there until it is back online.
 * Marks typed and not saved are kept on the phone as a draft: they come
 * back when the sheet opens again, except where the school's mark changed.
 */
export default function MarkSheetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const path = `/marks/sheets/${id}`;
  const q = useFetch<MarkSheetView>(path, undefined, { keep: true });
  const queued = useOutboxItem(path);
  const [texts, setTexts] = useState<Texts | null>(null);
  const [seen, setSeen] = useState<MarkSheetView | null>(null);
  const [busy, setBusy] = useState<"save" | "submit" | "check" | "return" | "publish" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const boxes = useRef<(TextInputHandle | null)[]>([]);
  // the save on the phone reached the school: the school's sheet (which shows a send for checking), and "saved"
  useWhenSent(path, () => {
    void q.reload();
    setDone((d) => (d === "phone" ? "saved" : d === "phoneSubmit" ? null : d));
  });

  // the school's sheet, or the copy on the phone, with any save still waiting
  const shown = useMemo(() => (q.data && queued ? sheetWithSave(q.data, queued.body as SheetSave) : q.data), [q.data, queued]);

  // fresh marks replace the boxes unless some are being changed
  if (shown && shown !== seen) {
    setSeen(shown);
    if (!texts || !dirtyAgainst(texts, seen)) setTexts(textsOf(shown));
  }

  // the draft on the phone, over the sheet as it is now, once both are here
  const drafted = useDraft<SheetDraft>(`marks:${id}`);
  const [took, setTook] = useState(false);
  const [back, setBack] = useState<{ savedAt: string; skipped: number; json: string } | null>(null);
  if (drafted.ready && !took && shown && texts) {
    setTook(true);
    const d = drafted.found;
    const merged = d && shown.can.edit ? mergeTyped(d.data, textsOf(shown)) : null;
    if (d && merged && merged.kept > 0) {
      setTexts(merged.texts);
      setBack({ savedAt: d.savedAt, skipped: merged.skipped, json: JSON.stringify(sheetDraft(textsOf(shown), merged.texts)) });
    } else if (d) drafted.drop();
  }

  const v = shown;
  const dirty = Boolean(v && texts && dirtyAgainst(texts, v));
  const keepDraft = drafted.save;
  const editable = Boolean(v?.can.edit);
  useEffect(() => {
    if (!took || !v || !texts || !editable) return;
    const data = sheetDraft(textsOf(v), texts);
    if (data && back && JSON.stringify(data) === back.json) return;
    keepDraft(data);
  }, [took, v, texts, editable, back, keepDraft]);
  const ordered = v && texts ? v.rows.map((r) => texts[r.student.id] ?? "") : [];
  const figures = sheetFigures(ordered, v?.paper.passMarks ?? null);
  const problems = v ? ordered.filter((x) => problemOf(x, v.paper.maxMarks)).length : 0;

  const accept = (next: MarkSheetView, what: Done) => {
    drafted.drop();
    setBack(null);
    setTexts(textsOf(next));
    setSeen(next);
    q.setData(next);
    setDone(what);
  };

  const set = (studentId: string, text: string) => {
    setDone(null);
    setError(null);
    setTexts((m) => (m ? { ...m, [studentId]: text } : m));
  };

  async function save(submit: boolean) {
    if (!v || !texts) return;
    if (problems) return setError(t("marks.fixFirst", { n: problems }));
    if (submit && figures.filled < v.rows.length) return setError(t("marks.missing", { n: v.rows.length - figures.filled }));
    setBusy(submit ? "submit" : "save");
    setError(null);
    try {
      const body: SheetSave = { marks: entriesOf(v.rows, texts), submit };
      const who = owner();
      try {
        const next = await api.put<MarkSheetView>(path, body);
        // saved straight to the school: an older save still on the phone must not follow it
        if (who && queued) await outbox.drop(who, path);
        accept(next, !submit ? "saved" : next.status === "published" ? "published" : next.release === "office" ? "office" : "submitted");
      } catch (e) {
        if (!who || !waitsForNetwork(e)) throw e;
        await outbox.put({ owner: who, path, kind: "marks", body, title: `${v.subject.name} · ${v.exam.name} · ${v.section.label}`, date: null });
        setDone(submit ? "phoneSubmit" : "phone");
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function check() {
    setBusy("check");
    setError(null);
    try {
      const next = await api.post<MarkSheetView>(`/marks/sheets/${id}/check`);
      accept(next, next.status === "published" ? "published" : "checked");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function publish() {
    setBusy("publish");
    setError(null);
    try {
      accept(await api.post<MarkSheetView>(`/marks/sheets/${id}/publish`), "published");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function sendBack() {
    const text = note.trim();
    if (text.length < 3) return setNoteError(t("marks.noteShort"));
    setBusy("return");
    setNoteError(null);
    setError(null);
    try {
      accept(await api.post<MarkSheetView>(`/marks/sheets/${id}/return`, { note: text }), "returned");
      setReturning(false);
      setNote("");
    } catch (e) {
      setNoteError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  let footer = null;
  if (v && v.rows.length > 0 && v.can.edit) {
    footer = (
      <Footer>
        {dirty ? <Text style={[font.small, { color: c.warning, textAlign: "center", fontWeight: "600" }]}>{t("marks.unsaved")}</Text> : null}
        {v.can.submit ? (
          <View style={styles.buttons}>
            <View style={{ flex: 1 }}>
              <Button
                label={t("marks.save")}
                icon="save-outline"
                variant="secondary"
                busy={busy === "save"}
                disabled={Boolean(busy) || !dirty}
                onPress={() => void save(false)}
              />
            </View>
            <View style={{ flex: 1.6 }}>
              <Button
                label={t(v.release === "teacher" ? "tests.sendFamilies" : v.release === "office" ? "tests.sendOffice" : "marks.submit")}
                icon="paper-plane-outline"
                busy={busy === "submit"}
                disabled={Boolean(busy)}
                onPress={() => void save(true)}
              />
            </View>
          </View>
        ) : (
          <Button
            label={t("marks.saveChanges")}
            icon="save-outline"
            busy={busy === "save"}
            disabled={Boolean(busy) || !dirty}
            onPress={() => void save(false)}
          />
        )}
      </Footer>
    );
  } else if (v && (v.can.check || v.can.reopen || v.can.publish)) {
    footer = (
      <Footer>
        {returning ? (
          <>
            <Field
              label={t("marks.sendBackTitle")}
              hint={t("marks.sendBackHint")}
              error={noteError}
              value={note}
              onChangeText={(x) => {
                setNote(x);
                setNoteError(null);
              }}
              multiline
              maxLength={300}
              autoFocus
              placeholder={t("marks.sendBackPlaceholder")}
              style={{ minHeight: 64, textAlignVertical: "top", paddingTop: 10 }}
            />
            <View style={styles.buttons}>
              <View style={{ flex: 1 }}>
                <Button label={t("common.cancel")} variant="ghost" disabled={busy === "return"} onPress={() => setReturning(false)} />
              </View>
              <View style={{ flex: 1.6 }}>
                <Button label={t("marks.sendBack")} icon="arrow-undo" variant="danger" busy={busy === "return"} onPress={() => void sendBack()} />
              </View>
            </View>
          </>
        ) : (
          <View style={styles.buttons}>
            {v.can.reopen ? (
              <View style={{ flex: 1 }}>
                <Button
                  label={t("marks.sendBack")}
                  icon="arrow-undo"
                  variant="secondary"
                  disabled={Boolean(busy)}
                  onPress={() => {
                    setDone(null);
                    setReturning(true);
                  }}
                />
              </View>
            ) : null}
            {v.can.check ? (
              <View style={{ flex: 1.6 }}>
                <Button
                  label={t(v.release === "checked" ? "tests.checkSend" : "marks.markChecked")}
                  icon="checkmark-done"
                  busy={busy === "check"}
                  disabled={Boolean(busy)}
                  onPress={() => void check()}
                />
              </View>
            ) : v.can.publish ? (
              <View style={{ flex: 1.6 }}>
                <Button label={t("tests.publish")} icon="paper-plane" busy={busy === "publish"} disabled={Boolean(busy)} onPress={() => void publish()} />
              </View>
            ) : null}
          </View>
        )}
      </Footer>
    );
  }

  // once sent or checked the buttons go, and what happened shows where they were
  const doneBelow = !footer && Boolean(done);
  if (doneBelow && done)
    footer = (
      <Footer>
        <Note tone={onPhone(done) ? "warning" : "success"}>{t(DONE[done])}</Note>
      </Footer>
    );

  const lock = v ? lockOf(v) : null;
  const when = v
    ? v.status === "published" && v.publishedAt
      ? t("marks.publishedAt", { date: formatWhen(v.publishedAt, locale) })
      : v.status === "checked" && v.checked
        ? t("marks.checkedBy", { name: v.checked.by ?? "", time: formatWhen(v.checked.at, locale) })
        : v.status === "submitted" && v.submitted
          ? t("marks.submittedBy", { name: v.submitted.by ?? "", time: formatWhen(v.submitted.at, locale) })
          : null
    : null;

  return (
    <Screen footer={footer}>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      {q.error && !v ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{q.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
        </View>
      ) : !v || !texts ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : (
        <>
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <Text accessibilityRole="header" style={[font.title, { color: c.foreground, flexShrink: 1 }]}>
                {`${v.section.label} ${v.subject.name}`}
              </Text>
              <Chip
                label={t(v.release === "office" && v.status === "submitted" ? "tests.status.office" : SHEET_STATUS[v.status])}
                color={v.status === "published" ? c.success : v.status === "checked" ? c.info : v.status === "submitted" ? c.warning : c.mutedForeground}
              />
            </View>
            <Text style={[font.body, { color: c.mutedForeground }]}>
              {`${v.kind === "test" ? t("tests.named", { name: v.exam.name }) : v.exam.name} · ${dayTitle(v.paper.date, locale)}`}
            </Text>
            <Text style={[font.small, { color: c.mutedForeground }]}>
              {[
                t("marks.outOf", { n: fmtMarks(v.paper.maxMarks) }),
                v.paper.passMarks != null ? t("marks.passAt", { n: fmtMarks(v.paper.passMarks) }) : null,
                when,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            {v.paper.syllabus ? (
              <Text numberOfLines={3} style={[font.small, { color: c.mutedForeground }]}>
                {`${t("marks.syllabus")}: ${v.paper.syllabus}`}
              </Text>
            ) : null}
            {v.release && v.status !== "published" ? (
              <View style={{ flexDirection: "row", gap: 6, alignItems: "flex-start", marginTop: 2 }}>
                <Ionicons name="people-outline" size={14} color={c.info} style={{ marginTop: 2 }} />
                <Text style={[font.small, { color: c.info, flex: 1, fontWeight: "600" }]}>{t(TEST_RELEASE[v.release])}</Text>
              </View>
            ) : null}
          </View>

          {v.status === "open" && v.returnNote ? <Note tone="warning">{t("marks.sentBack", { note: v.returnNote })}</Note> : null}
          {lock && !done ? <Note tone="info">{t(lock.key, lock.params)}</Note> : null}
          {v.status === "published" && v.can.edit ? <Note tone="warning">{t("marks.editPublished")}</Note> : null}
          {q.savedAt ? <CopyNote savedAt={q.savedAt} /> : null}
          {queued && !(done && onPhone(done)) ? <SaveOnPhone item={queued} onDiscarded={q.reload} /> : null}
          {done && !dirty && !doneBelow ? <Note tone={onPhone(done) ? "warning" : "success"}>{t(DONE[done])}</Note> : null}
          {error ? <Note tone="danger">{error}</Note> : null}
          {back && dirty ? (
            <DraftNote
              savedAt={back.savedAt}
              skipped={back.skipped}
              onDiscard={() => {
                drafted.drop();
                setBack(null);
                if (v) setTexts(textsOf(v));
              }}
            />
          ) : null}

          {v.rows.length === 0 ? (
            <Box>
              <Empty icon="people-outline" title={t("marks.noStudents")} />
            </Box>
          ) : (
            <>
              <Box>
                <View style={styles.figures}>
                  <Figure
                    label={t("marks.filled")}
                    value={`${figures.filled}/${v.rows.length}`}
                    tone={figures.filled === v.rows.length ? c.success : undefined}
                  />
                  <Figure label={t("marks.average")} value={figures.average == null ? "–" : fmtMarks(figures.average)} />
                  <Figure label={t("marks.highest")} value={figures.highest == null ? "–" : fmtMarks(figures.highest)} />
                  {v.paper.passMarks != null ? (
                    <Figure label={t("marks.passed")} value={figures.counted ? `${figures.passed}/${figures.counted}` : "–"} />
                  ) : null}
                </View>
              </Box>
              {v.can.edit ? <Text style={[font.small, { color: c.mutedForeground }]}>{t("marks.howTo")}</Text> : null}
              <Box padded={false}>
                {v.rows.map((r, i) => (
                  <MarkRow
                    key={r.student.id}
                    row={r}
                    text={texts[r.student.id] ?? ""}
                    max={v.paper.maxMarks}
                    first={i === 0}
                    editable={v.can.edit}
                    onChange={(x) => set(r.student.id, x)}
                    boxes={boxes}
                    index={i}
                    last={i === v.rows.length - 1}
                  />
                ))}
              </Box>
            </>
          )}
        </>
      )}
    </Screen>
  );

  /** Why this person can't change the marks, in their language, when they can't. */
  function lockOf(s: MarkSheetView): { key: Key; params?: Record<string, string> } | null {
    if (s.can.edit) return null;
    if (s.status === "published") return { key: "marks.lock.published" };
    if (s.status === "checked") return { key: "marks.lock.checked" };
    if (s.status === "submitted") return s.can.check || s.can.publish ? null : { key: s.release === "office" ? "tests.lock.office" : "marks.lock.submitted" };
    if (s.paper.date > indiaDate())
      return { key: s.kind === "test" ? "tests.lock.future" : "marks.lock.future", params: { date: shortDay(s.paper.date, locale) } };
    return { key: "marks.lock.notYours" };
  }
}

function Footer({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={[styles.footer, { backgroundColor: c.card, borderTopColor: c.border }]}>
      <View style={{ maxWidth: 560, width: "100%", alignSelf: "center", gap: 8 }}>{children}</View>
    </View>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: string }) {
  const { c } = useTheme();
  return (
    <View style={styles.figure} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={{ color: tone ?? c.foreground, fontSize: 20, fontWeight: "800" }}>{value}</Text>
      <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{label}</Text>
    </View>
  );
}

const FLAGS = [
  { text: "AB", label: "marks.absent" },
  { text: "EX", label: "marks.exempt" },
] as const;

function MarkRow({
  row,
  text,
  max,
  first,
  last,
  editable,
  onChange,
  boxes,
  index,
}: {
  row: SheetRow;
  text: string;
  max: number;
  first: boolean;
  last: boolean;
  editable: boolean;
  onChange: (text: string) => void;
  boxes: RefObject<(TextInputHandle | null)[]>;
  index: number;
}) {
  const t = useT();
  const { c, radius } = useTheme();
  const [focused, setFocused] = useState(false);
  const problem = problemOf(text, max);
  const shown = text.trim().toUpperCase();
  const flagged = shown === "AB" || shown === "A" ? "AB" : shown === "EX" || shown === "E" ? "EX" : null;
  const s = row.student;
  return (
    <View
      style={[
        styles.student,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
        problem && { backgroundColor: c.dangerSoft + "80" },
      ]}
    >
      <View style={[styles.roll, { backgroundColor: c.muted, borderRadius: radius.md }]}>
        <Text style={{ color: c.mutedForeground, fontWeight: "700", fontSize: 13 }}>{s.rollNo ?? "–"}</Text>
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={2} style={[font.body, { color: c.foreground, fontWeight: "600" }]}>
          {s.name}
        </Text>
        {problem ? (
          <Text accessibilityLiveRegion="polite" style={[font.small, { color: c.danger, fontSize: 12, fontWeight: "600" }]}>
            {t(PROBLEM[problem], { max: fmtMarks(max) })}
          </Text>
        ) : flagged ? (
          <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{t(flagged === "AB" ? "marks.absent" : "marks.exempt")}</Text>
        ) : null}
      </View>
      <TextInput
        ref={(el) => {
          boxes.current[index] = el;
        }}
        value={text}
        editable={editable}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        selectTextOnFocus
        maxLength={6}
        keyboardType={Platform.select({ ios: "numbers-and-punctuation", default: "decimal-pad" })}
        inputMode={Platform.OS === "web" ? "decimal" : undefined}
        autoCapitalize="characters"
        autoCorrect={false}
        returnKeyType={last ? "done" : "next"}
        submitBehavior={last ? "blurAndSubmit" : "submit"}
        onSubmitEditing={() => boxes.current[index + 1]?.focus()}
        placeholder={editable ? "–" : ""}
        placeholderTextColor={c.mutedForeground}
        accessibilityLabel={t("marks.boxLabel", { name: s.name, max: fmtMarks(max) })}
        aria-invalid={Boolean(problem)}
        style={[
          styles.box,
          {
            color: flagged ? c.mutedForeground : c.foreground,
            borderColor: problem ? c.danger : focused ? c.brand : c.input,
            borderWidth: focused || problem ? 2 : 1,
            backgroundColor: editable ? c.card : c.muted,
            borderRadius: radius.md,
          },
          Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null,
        ]}
      />
      {editable ? (
        <View style={{ flexDirection: "row", gap: 6 }}>
          {FLAGS.map((f) => {
            const on = flagged === f.text;
            const color = f.text === "AB" ? c.danger : c.info;
            return (
              <Pressable
                key={f.text}
                accessibilityRole="switch"
                accessibilityLabel={`${s.name}: ${t(f.label)}`}
                accessibilityState={{ checked: on }}
                aria-checked={on}
                hitSlop={4}
                onPress={() => onChange(on ? "" : f.text)}
                style={({ pressed }) => [styles.flag, { borderColor: on ? color : c.border, backgroundColor: on ? color : c.card, opacity: pressed ? 0.8 : 1 }]}
              >
                <Text style={{ color: on ? "#fff" : c.mutedForeground, fontWeight: "800", fontSize: 11 }}>{f.text}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Ionicons name="lock-closed-outline" size={14} color={c.mutedForeground} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
  buttons: { flexDirection: "row", gap: 10 },
  figures: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  figure: { flex: 1, alignItems: "center", gap: 2 },
  student: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 9 },
  roll: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  box: { width: 64, height: 40, textAlign: "center", fontSize: 17, fontWeight: "700", paddingHorizontal: 4 },
  flag: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
});
