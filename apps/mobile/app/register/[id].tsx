import Ionicons from "@expo/vector-icons/Ionicons";
import type { AttendanceStatus, Register, RegisterStudent, SaveRegister } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Box, Chip, Empty, TextButton } from "../../src/components/kit";
import { CopyNote, SaveOnPhone } from "../../src/components/offline";
import { BackButton, Button, Note, Screen } from "../../src/components/ui";
import { useLocale, useT } from "../../src/i18n";
import { api, errorMessage } from "../../src/lib/api";
import { STATUSES, STATUS_KEY, STATUS_LETTER, statusColor, statusSoft } from "../../src/lib/attendance";
import { dayTitle, indiaDate, timeLabel } from "../../src/lib/format";
import { outbox, owner, useOutboxItem, useWhenSent } from "../../src/lib/offline";
import { offlineRegister, registerWithSave, waitsForNetwork } from "../../src/lib/offline-core";
import { useFetch } from "../../src/lib/use-fetch";
import { font, useTheme } from "../../src/theme";

type Mark = { status: AttendanceStatus; note: string };
type Marks = Record<string, Mark>;

/** Where a pupil starts: what was marked, else Leave for approved leave (with its reason), else Present. */
const startMark = (s: RegisterStudent): Mark =>
  s.status
    ? { status: s.status, note: s.note ?? "" }
    : s.onLeave
      ? { status: "leave", note: s.onLeave.reason?.slice(0, 120) ?? "" }
      : { status: "present", note: "" };
const fromRegister = (r: Register): Marks => Object.fromEntries(r.students.map((s) => [s.studentId, startMark(s)]));

/**
 * Today's register for one section, as the class teacher marks it: everyone
 * starts present and a tap marks who is absent, late or on leave. Saving
 * again replaces the day's marks; parents hear of an absence a few minutes
 * after it is saved. With no signal it opens from the copy on the phone and
 * the save waits there until the phone is back online.
 */
export default function RegisterScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const date = indiaDate();
  const path = `/attendance/sections/${id}/${date}`;
  // one copy per section, whatever the day: offline on a new morning, the class list is still there
  const reg = useFetch<Register>(path, undefined, { keep: `register:${id}` });
  const queued = useOutboxItem(path);
  const [marks, setMarks] = useState<Marks | null>(null);
  const [seen, setSeen] = useState<Register | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<"plain" | "absent" | "phone" | null>(null);
  // the save on the phone reached the school: its register, and the usual "saved" in place of "on this phone"
  useWhenSent(path, (item) => {
    void reg.reload();
    const absent = ((item.body as SaveRegister).marks ?? []).some((m) => m.status === "absent");
    setSaved((s) => (s === "phone" ? (absent ? "absent" : "plain") : s));
  });

  // the register shown: the school's, or the copy on the phone (blank for today if it's an older day's), with any save still waiting
  const blank = Boolean(reg.data && reg.savedAt && reg.data.date !== date);
  const shown = useMemo(() => {
    const base = reg.data && reg.savedAt ? offlineRegister(reg.data, date) : reg.data;
    return base && queued ? registerWithSave(base, queued.body as SaveRegister) : base;
  }, [reg.data, reg.savedAt, date, queued]);

  // a fresh register replaces the marks unless some are being changed
  if (shown && shown !== seen) {
    setSeen(shown);
    if (!marks || !dirtyAgainst(marks, seen)) setMarks(fromRegister(shown));
  }

  const r = shown;
  const dirty = Boolean(r && marks && dirtyAgainst(marks, r));
  const counts = { present: 0, absent: 0, late: 0, leave: 0 };
  for (const m of Object.values(marks ?? {})) counts[m.status] += 1;

  const set = (studentId: string, patch: Partial<Mark>) => {
    setSaved(null);
    setMarks((m) => (m ? { ...m, [studentId]: { ...m[studentId]!, ...patch } } : m));
  };

  async function save() {
    if (!r || !marks) return;
    setBusy(true);
    setError(null);
    try {
      const body = {
        marks: Object.entries(marks)
          .filter(([, m]) => m.status !== "present")
          .map(([studentId, m]) => ({ studentId, status: m.status, note: m.note.trim() || null })),
      };
      const who = owner();
      try {
        const next = await api.put<Register>(path, body);
        // saved straight to the school: an older save still on the phone must not follow it
        if (who && queued) await outbox.drop(who, path);
        setMarks(fromRegister(next));
        setSeen(next);
        reg.setData(next);
        setSaved(body.marks.some((m) => m.status === "absent") ? "absent" : "plain");
      } catch (e) {
        if (!who || !waitsForNetwork(e)) throw e;
        await outbox.put({ owner: who, path, kind: "register", body, title: r.section.label, date });
        setSaved("phone");
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const footer =
    r && r.canEdit && r.students.length > 0 ? (
      <View style={[styles.footer, { backgroundColor: c.card, borderTopColor: c.border }]}>
        <View style={{ maxWidth: 560, width: "100%", alignSelf: "center", gap: 6 }}>
          {dirty ? <Text style={[font.small, { color: c.warning, textAlign: "center", fontWeight: "600" }]}>{t("reg.unsaved")}</Text> : null}
          <Button
            label={saved === "phone" && !dirty ? t("off.savedPhone") : saved && !dirty ? t("reg.saved") : r.marked ? t("reg.saveChanges") : t("reg.save")}
            icon={saved === "phone" && !dirty ? "phone-portrait-outline" : saved && !dirty ? "checkmark-circle" : "save-outline"}
            busy={busy}
            disabled={Boolean(r.marked) && !dirty}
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
      {reg.error && !r ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{reg.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void reg.reload()} />
        </View>
      ) : !r || !marks ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : (
        <>
          <View style={{ gap: 4 }}>
            <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
              {t("reg.title", { section: r.section.label })}
            </Text>
            <Text style={[font.body, { color: c.mutedForeground }]}>{dayTitle(r.date, locale)}</Text>
            {r.marked ? (
              <Text style={[font.small, { color: c.mutedForeground }]}>
                {t("reg.markedBy", { name: r.marked.by ?? "", time: timeLabel(r.marked.changedAt ?? r.marked.at, locale) })}
              </Text>
            ) : null}
          </View>

          {r.state !== "open" ? (
            <Note tone="warning">{t("reg.closed", { reason: r.reason ?? "" })}</Note>
          ) : !r.canEdit ? (
            <Note tone="info">{r.section.classTeacher ? t("reg.readOnly", { name: r.section.classTeacher }) : t("reg.readOnlyNone")}</Note>
          ) : null}
          {reg.savedAt ? <CopyNote savedAt={reg.savedAt} blank={blank} /> : null}
          {saved === "phone" && !dirty ? (
            <Note tone="warning">{t("off.queuedRegister")}</Note>
          ) : queued ? (
            <SaveOnPhone item={queued} onDiscarded={reg.reload} />
          ) : saved && !dirty ? (
            <Note tone="success">{t(saved === "absent" ? "reg.savedAbsent" : "reg.saved")}</Note>
          ) : null}
          {error ? <Note tone="danger">{error}</Note> : null}

          {r.students.length === 0 ? (
            <Empty icon="people-outline" title={t("reg.empty")} />
          ) : (
            <>
              <View style={styles.summary}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, flex: 1 }}>
                  {STATUSES.map((s) => (
                    <Chip key={s} label={`${t(STATUS_KEY[s])} ${counts[s]}`} color={statusColor(c, s)} solid={s !== "present" && counts[s] > 0} />
                  ))}
                </View>
                {r.canEdit && (counts.absent || counts.late || counts.leave) ? (
                  <TextButton
                    label={t("reg.allPresent")}
                    icon="refresh"
                    onPress={() => {
                      setSaved(null);
                      // approved leave stays: the class teacher doesn't mark a child present who is away with leave
                      setMarks(
                        Object.fromEntries(
                          r.students.map((s) => [s.studentId, s.onLeave ? startMark({ ...s, status: null }) : { status: "present" as const, note: "" }]),
                        ),
                      );
                    }}
                  />
                ) : null}
              </View>
              <Box padded={false}>
                {r.students.map((s, i) => (
                  <StudentRow key={s.studentId} s={s} mark={marks[s.studentId]!} first={i === 0} editable={r.canEdit} onChange={(p) => set(s.studentId, p)} />
                ))}
              </Box>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

function dirtyAgainst(marks: Marks, r: Register | null) {
  if (!r) return false;
  return r.students.some((s) => {
    const m = marks[s.studentId];
    const start = startMark(s);
    return m && (m.status !== start.status || m.note.trim() !== start.note);
  });
}

function StudentRow({
  s,
  mark,
  first,
  editable,
  onChange,
}: {
  s: RegisterStudent;
  mark: Mark;
  first: boolean;
  editable: boolean;
  onChange: (p: Partial<Mark>) => void;
}) {
  const t = useT();
  const { c, radius } = useTheme();
  const away = mark.status !== "present";
  return (
    <View
      style={[
        styles.student,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
        away && { backgroundColor: statusSoft(c, mark.status) + "80" },
      ]}
    >
      <View style={styles.studentTop}>
        <View style={[styles.roll, { backgroundColor: c.muted, borderRadius: radius.md }]}>
          <Text style={{ color: c.mutedForeground, fontWeight: "700", fontSize: 13 }}>{s.rollNo ?? "–"}</Text>
        </View>
        <View style={{ flex: 1, gap: 1 }}>
          <Text numberOfLines={2} style={[font.body, { color: c.foreground, fontWeight: "600" }]}>
            {s.name}
          </Text>
          {s.onLeave ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Ionicons name="airplane-outline" size={12} color={c.info} />
              <Text style={[font.small, { color: c.info, fontSize: 12, fontWeight: "600" }]}>{t("reg.leaveApproved")}</Text>
            </View>
          ) : null}
          {s.alerted && mark.status === "absent" ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Ionicons name="notifications" size={12} color={c.mutedForeground} />
              <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{t("reg.told")}</Text>
            </View>
          ) : null}
        </View>
        <View style={{ flexDirection: "row", gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={s.name}>
          {STATUSES.map((st) => {
            const on = mark.status === st;
            const color = statusColor(c, st);
            return (
              <Pressable
                key={st}
                accessibilityRole="radio"
                accessibilityLabel={t(STATUS_KEY[st])}
                accessibilityState={{ checked: on, disabled: !editable }}
                aria-checked={on}
                aria-disabled={!editable}
                disabled={!editable}
                hitSlop={4}
                onPress={() => onChange({ status: st, ...(st === "present" ? { note: "" } : {}) })}
                style={({ pressed }) => [
                  styles.mark,
                  { borderColor: on ? color : c.border, backgroundColor: on ? color : c.card, opacity: !editable && !on ? 0.45 : pressed ? 0.8 : 1 },
                ]}
              >
                <Text style={{ color: on ? "#fff" : c.mutedForeground, fontWeight: "800", fontSize: 12 }}>{t(STATUS_LETTER[st])}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {away && (editable || mark.note) ? (
        <TextInput
          value={mark.note}
          editable={editable}
          onChangeText={(note) => onChange({ note })}
          placeholder={t("reg.notePlaceholder")}
          placeholderTextColor={c.mutedForeground}
          maxLength={120}
          accessibilityLabel={`${s.name}: ${t("reg.notePlaceholder")}`}
          style={[styles.note, { color: c.foreground, borderColor: c.border, backgroundColor: c.card, borderRadius: radius.md }]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
  summary: { flexDirection: "row", alignItems: "center", gap: 10 },
  student: { paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  studentTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  roll: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  mark: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  note: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, marginLeft: 42 },
});
