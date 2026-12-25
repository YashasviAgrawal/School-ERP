import Ionicons from "@expo/vector-icons/Ionicons";
import { type AttendanceStatus, type PeriodRoll, type SavePeriodRoll, clock } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Box, Chip, Empty } from "../src/components/kit";
import { CopyNote, SaveOnPhone } from "../src/components/offline";
import { BackButton, Button, Note, Screen } from "../src/components/ui";
import { useLocale, useT } from "../src/i18n";
import { api, errorMessage } from "../src/lib/api";
import { STATUSES, STATUS_KEY, STATUS_LETTER, statusColor, statusSoft } from "../src/lib/attendance";
import { dayTitle, indiaDate, timeLabel } from "../src/lib/format";
import { outbox, owner, useOutboxItem, useWhenSent } from "../src/lib/offline";
import { rollWithSave, waitsForNetwork } from "../src/lib/offline-core";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

type Marks = Record<string, AttendanceStatus>;
const fromRoll = (r: PeriodRoll): Marks => Object.fromEntries(r.students.map((s) => [s.studentId, s.status ?? s.start]));
const changed = (marks: Marks, r: PeriodRoll) => r.students.some((s) => marks[s.studentId] !== (s.status ?? s.start));
const wasHere = (s: PeriodRoll["students"][number]) => s.morning === "present" || s.morning === "late";

/**
 * One period's roll call, as the teacher taking the period takes it: it
 * starts from the morning register (absent and on leave stay so, everyone
 * else is here) and a tap marks the few who aren't. A child who was here
 * this morning but not now has missed the period; the parents hear of it a
 * few minutes after the roll is saved. Opened earlier today, it opens again
 * with no signal, and a save waits on the phone until it is back online.
 */
export default function RollScreen() {
  const { sectionId, periodNo } = useLocalSearchParams<{ sectionId: string; periodNo: string }>();
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const date = indiaDate();
  const path = `/attendance/sections/${sectionId}/${date}/periods/${periodNo}`;
  const roll = useFetch<PeriodRoll>(path, undefined, { keep: true });
  const queued = useOutboxItem(path);
  const [marks, setMarks] = useState<Marks | null>(null);
  const [seen, setSeen] = useState<PeriodRoll | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<"plain" | "missed" | "phone" | null>(null);
  useWhenSent(path, () => {
    void roll.reload();
    setSaved((s) => (s === "phone" ? "plain" : s));
  });
  // the school's roll, or today's copy on the phone, with any save still waiting
  const shown = useMemo(() => (roll.data && queued ? rollWithSave(roll.data, queued.body as SavePeriodRoll) : roll.data), [roll.data, queued]);

  if (shown && shown !== seen) {
    setSeen(shown);
    if (!marks || !seen || !changed(marks, seen)) setMarks(fromRoll(shown));
  }

  const r = shown;
  const dirty = Boolean(r && marks && (!r.period.taken || changed(marks, r)));
  const counts = { present: 0, absent: 0, late: 0, leave: 0 };
  for (const m of Object.values(marks ?? {})) counts[m] += 1;
  const editable = Boolean(r?.period.canTake && r.state === "open");

  async function save() {
    if (!r || !marks) return;
    setBusy(true);
    setError(null);
    try {
      const body = { marks: Object.entries(marks).flatMap(([studentId, status]) => (status === "present" ? [] : [{ studentId, status }])) };
      const who = owner();
      try {
        const next = await api.put<PeriodRoll>(path, body);
        if (who && queued) await outbox.drop(who, path);
        setMarks(fromRoll(next));
        setSeen(next);
        roll.setData(next);
        setSaved(next.students.some((s) => s.status === "absent" && wasHere(s)) ? "missed" : "plain");
      } catch (e) {
        if (!who || !waitsForNetwork(e)) throw e;
        await outbox.put({ owner: who, path, kind: "roll", body, title: t("roll.title", { section: r.section.label, no: r.period.periodNo }), date });
        setSaved("phone");
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const footer =
    r && editable && r.students.length > 0 ? (
      <View style={[styles.footer, { backgroundColor: c.card, borderTopColor: c.border }]}>
        <View style={{ maxWidth: 560, width: "100%", alignSelf: "center", gap: 6 }}>
          {dirty && r.period.taken ? <Text style={[font.small, { color: c.warning, textAlign: "center", fontWeight: "600" }]}>{t("reg.unsaved")}</Text> : null}
          <Button
            label={saved === "phone" ? t("off.savedPhone") : saved && !dirty ? t("roll.saved") : r.period.taken ? t("reg.saveChanges") : t("roll.save")}
            icon={saved === "phone" ? "phone-portrait-outline" : saved && !dirty ? "checkmark-circle" : "save-outline"}
            busy={busy}
            disabled={!dirty || saved === "phone"}
            onPress={save}
          />
        </View>
      </View>
    ) : null;

  const p = r?.period;
  return (
    <Screen footer={footer}>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      {roll.error && !r ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{roll.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void roll.reload()} />
        </View>
      ) : !r || !marks || !p ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : (
        <>
          <View style={{ gap: 4 }}>
            <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
              {t("roll.title", { section: r.section.label, no: p.periodNo })}
            </Text>
            <Text style={[font.body, { color: c.mutedForeground }]}>
              {[p.subject, p.starts && clock(p.starts), dayTitle(r.date, locale)].filter(Boolean).join(" · ")}
            </Text>
            {p.cover && p.teacher ? <Text style={[font.small, { color: c.mutedForeground }]}>{t("roll.coverFor", { name: p.teacher })}</Text> : null}
            {p.taken ? (
              <Text style={[font.small, { color: c.mutedForeground }]}>
                {t("roll.takenBy", { name: p.taken.by ?? "", time: timeLabel(p.taken.changedAt ?? p.taken.at, locale) })}
              </Text>
            ) : null}
          </View>

          {r.state !== "open" ? (
            <Note tone="warning">{t("roll.closed", { reason: r.reason ?? "" })}</Note>
          ) : !editable ? (
            <Note tone="info">{t("roll.readOnly")}</Note>
          ) : !p.taken ? (
            <Note tone="info">{t(r.registerMarked ? "roll.startsFromRegister" : "roll.noRegister")}</Note>
          ) : null}
          {roll.savedAt ? <CopyNote savedAt={roll.savedAt} /> : null}
          {saved === "phone" ? (
            <Note tone="warning">{t("off.queuedMarks")}</Note>
          ) : queued ? (
            <SaveOnPhone item={queued} onDiscarded={roll.reload} />
          ) : saved && !dirty ? (
            <Note tone="success">{t(saved === "missed" ? "roll.savedMissed" : "roll.saved")}</Note>
          ) : null}
          {error ? <Note tone="danger">{error}</Note> : null}

          {r.students.length === 0 ? (
            <Empty icon="people-outline" title={t("reg.empty")} />
          ) : (
            <>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {STATUSES.map((s) => (
                  <Chip key={s} label={`${t(STATUS_KEY[s])} ${counts[s]}`} color={statusColor(c, s)} solid={s !== "present" && counts[s] > 0} />
                ))}
              </View>
              <Box padded={false}>
                {r.students.map((s, i) => (
                  <Pupil
                    key={s.studentId}
                    s={s}
                    mark={marks[s.studentId]!}
                    first={i === 0}
                    editable={editable}
                    onChange={(st) => {
                      setSaved(null);
                      setMarks((m) => (m ? { ...m, [s.studentId]: st } : m));
                    }}
                  />
                ))}
              </Box>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

function Pupil({
  s,
  mark,
  first,
  editable,
  onChange,
}: {
  s: PeriodRoll["students"][number];
  mark: AttendanceStatus;
  first: boolean;
  editable: boolean;
  onChange: (s: AttendanceStatus) => void;
}) {
  const t = useT();
  const { c, radius } = useTheme();
  const missed = mark === "absent" && wasHere(s);
  return (
    <View
      style={[
        styles.student,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
        mark !== "present" && { backgroundColor: statusSoft(c, mark) + "80" },
      ]}
    >
      <View style={[styles.roll, { backgroundColor: c.muted, borderRadius: radius.md }]}>
        <Text style={{ color: c.mutedForeground, fontWeight: "700", fontSize: 13 }}>{s.rollNo ?? "–"}</Text>
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={2} style={[font.body, { color: c.foreground, fontWeight: "600" }]}>
          {s.name}
        </Text>
        {missed ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Ionicons name={s.alerted ? "notifications" : "alert-circle-outline"} size={12} color={c.danger} />
            <Text style={[font.small, { color: c.danger, fontSize: 12, fontWeight: "600" }]}>{s.alerted ? t("reg.told") : t("roll.missed")}</Text>
          </View>
        ) : (
          <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>
            {s.morning ? t("roll.morning", { status: t(STATUS_KEY[s.morning]).toLowerCase() }) : t("roll.morningNone")}
          </Text>
        )}
      </View>
      <View style={{ flexDirection: "row", gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={s.name}>
        {STATUSES.map((st) => {
          const on = mark === st;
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
              onPress={() => onChange(st)}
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
  );
}

const styles = StyleSheet.create({
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
  student: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  roll: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  mark: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
});
