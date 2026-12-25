import Ionicons from "@expo/vector-icons/Ionicons";
import type { ActOnRequest, CertificateLink, RequestDetail } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { type ReactNode, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Box, SectionLabel } from "../../src/components/kit";
import { StatusChip, rangeWords, schoolDaysWords, toneColor } from "../../src/components/request-row";
import { BackButton, Button, Field, Note, Screen } from "../../src/components/ui";
import { useLocale, useT } from "../../src/i18n";
import { useAgo, useWhen } from "../../src/i18n/time";
import { api, errorMessage } from "../../src/lib/api";
import { addDays, clockLabel, dayParts, firstName, indiaDate } from "../../src/lib/format";
import { homeKind } from "../../src/lib/home-features";
import { openFetched } from "../../src/lib/open-file";
import { KIND_ICON, KIND_KEY, MEETING_TIMES, STATUS_KEY, dobLabel, isOpen } from "../../src/lib/requests";
import { useSession } from "../../src/lib/session";
import { useFetch } from "../../src/lib/use-fetch";
import { font, useTheme } from "../../src/theme";

type Action = "comment" | "withdraw" | ActOnRequest["action"];

/**
 * One request and its conversation. The parent who sent it can reply or
 * withdraw it while it is open; the class teacher (or the office) replies,
 * marks it in review, approves (a meeting with its day and time), rejects
 * with a reason or closes it. Each side hears of the other's step in the app.
 */
export default function RequestScreen() {
  const { id, sent } = useLocalSearchParams<{ id: string; sent?: string }>();
  const { me } = useSession();
  const family = me ? homeKind(me) === "parent" : true;
  const base = family ? `/my/requests/${id}` : `/requests/${id}`;
  const t = useT();
  const locale = useLocale();
  const when = useWhen();
  const ago = useAgo();
  const { c, radius } = useTheme();
  const q = useFetch<RequestDetail>(me ? base : null);
  const r = q.data;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<Action | "download" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(sent ? t("req.form.sent") : null);
  const [confirm, setConfirm] = useState(false);
  const today = indiaDate();
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);

  if (q.error && !r)
    return (
      <Screen>
        <View style={{ flexDirection: "row" }}>
          <BackButton />
        </View>
        <Note tone="danger">{q.error}</Note>
        <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
      </Screen>
    );
  if (!r)
    return (
      <Screen>
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      </Screen>
    );

  const open = isOpen(r);
  const child = firstName(r.student.name);
  const acts = !family && (r.can.approve || r.can.reject || r.can.resolve || r.can.review);
  const tone = toneColor(c, r.status);
  // each kind closes one way besides reject: approve (leave, meeting, correction) or resolve (question, certificate)
  const closer = r.can.approve
    ? {
        action: "approve" as const,
        label: t(r.kind === "leave" ? "req.act.approveLeave" : r.kind === "meeting" ? "req.act.fixMeeting" : "req.act.approve"),
      }
    : r.can.resolve
      ? { action: "resolve" as const, label: t(r.kind === "query" ? "req.act.answer" : "req.act.resolve") }
      : null;

  async function go(action: Action) {
    if (!r) return;
    setError(null);
    setDone(null);
    const text = note.trim();
    if (action === "comment" && !text) return setError(t("req.form.needDetails"));
    if (action === "reject" && text.length < 3) return setError(t("req.act.needReason"));
    if (action === "approve" && r.kind === "meeting" && !(day && time)) return setError(t("req.act.needTime"));
    setBusy(action);
    try {
      let next: RequestDetail;
      if (action === "comment") next = await api.post<RequestDetail>(`${base}/comments`, { body: text });
      else if (action === "withdraw") next = await api.post<RequestDetail>(`${base}/withdraw`, {});
      else {
        const body: ActOnRequest =
          action === "approve"
            ? { action, note: text || undefined, ...(r.kind === "meeting" ? { meetingAt: `${day}T${time}:00+05:30` } : {}) }
            : action === "reject"
              ? { action, note: text }
              : { action, note: text || undefined };
        next = await api.patch<RequestDetail>(base, body);
      }
      q.setData(next);
      setNote("");
      setConfirm(false);
      setDone(
        action === "comment"
          ? t("req.detail.replied")
          : action === "withdraw"
            ? t("req.detail.withdrawn")
            : action === "approve" && r.kind === "leave"
              ? t("req.act.leaveDone")
              : t("req.act.done"),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  // the certificate the office issued for the request: a short link to its PDF, fetched on the tap
  async function download() {
    setError(null);
    setBusy("download");
    try {
      await openFetched(async () => (await api.get<CertificateLink>(`${base}/certificate`)).url);
    } catch (e) {
      setError(errorMessage(e));
      void q.reload();
    } finally {
      setBusy(null);
    }
  }

  const facts: [string, ReactNode][] = [];
  if (r.kind === "leave" && r.from && r.to)
    facts.push([t("req.detail.away"), `${rangeWords(t, locale, r.from, r.to)}${r.days !== null ? ` · ${schoolDaysWords(t, r.days)}` : ""}`]);
  if (r.kind === "certificate" && r.certificate) facts.push([t("req.form.which"), t(`req.cert.${r.certificate}`)]);
  if (r.issued && !family) facts.push([t("req.issued.label"), r.issued.number]);
  if (r.kind === "profile" && r.field) {
    facts.push([t("req.form.field"), t(`req.field.${r.field}`)]);
    const shown = (v: string) =>
      r.field === "dateOfBirth" ? dobLabel(v) : r.field === "gender" && ["male", "female", "other"].includes(v) ? t(`req.gender.${v as "male"}`) : v;
    if (!family && r.current) facts.push([t("req.detail.onRecord"), shown(r.current)]);
    if (r.value) facts.push([t("req.detail.should"), shown(r.value)]);
  }
  if (r.details)
    facts.push([
      t(
        r.kind === "leave"
          ? "req.detail.reason"
          : r.kind === "meeting"
            ? "req.detail.about"
            : r.kind === "query"
              ? "req.detail.question"
              : r.kind === "certificate"
                ? "req.detail.purpose"
                : "req.form.note",
      ),
      r.details,
    ]);
  if (r.meetingAt) facts.push([t("req.detail.meeting"), when(r.meetingAt)]);

  const footer =
    open && (r.can.comment || acts) ? (
      <View style={[styles.footer, { backgroundColor: c.card, borderTopColor: c.border }]}>
        <View style={{ maxWidth: 560, width: "100%", alignSelf: "center", gap: 10 }}>
          {r.kind === "meeting" && r.can.approve ? (
            <View style={{ gap: 8 }}>
              <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{t("req.act.when")}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {Array.from({ length: 14 }, (_, i) => addDays(today, i)).map((d) => {
                  const on = d === day;
                  const p = dayParts(d, locale);
                  return (
                    <Pressable
                      key={d}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      aria-checked={on}
                      accessibilityLabel={rangeWords(t, locale, d, d)}
                      onPress={() => setDay(d)}
                      style={[styles.pill, { borderRadius: radius.lg, borderColor: on ? c.brandFill : c.border, backgroundColor: on ? c.brandFill : c.card }]}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "600", color: on ? c.brandForeground : c.foreground }}>{`${p.weekday} ${p.day}`}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {MEETING_TIMES.map((h) => {
                  const on = h === time;
                  return (
                    <Pressable
                      key={h}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      aria-checked={on}
                      onPress={() => setTime(h)}
                      style={[styles.pill, { borderRadius: radius.lg, borderColor: on ? c.brandFill : c.border, backgroundColor: on ? c.brandFill : c.card }]}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "600", color: on ? c.brandForeground : c.foreground }}>{clockLabel(h, locale)}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}
          <Field
            label={family ? t("req.detail.replyPh") : t("req.detail.notePh")}
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={1000}
            style={{ minHeight: 48, textAlignVertical: "top" }}
          />
          {/* two rows at most: talk (reply, in review), then decide (reject, the closing step) */}
          {r.can.comment || r.can.review ? (
            <View style={styles.buttons}>
              {r.can.comment ? (
                <View style={{ flex: 1 }}>
                  <Button
                    label={t("req.detail.send")}
                    icon="send"
                    variant={acts ? "secondary" : "primary"}
                    busy={busy === "comment"}
                    disabled={!!busy}
                    onPress={() => void go("comment")}
                  />
                </View>
              ) : null}
              {r.can.review ? (
                <View style={{ flex: 1 }}>
                  <Button
                    label={t("req.act.review")}
                    icon="eye-outline"
                    variant="secondary"
                    busy={busy === "review"}
                    disabled={!!busy}
                    onPress={() => void go("review")}
                  />
                </View>
              ) : null}
            </View>
          ) : null}
          {r.can.reject || closer ? (
            <View style={styles.buttons}>
              {r.can.reject ? (
                <View style={{ flex: 1 }}>
                  <Button
                    label={t("req.act.reject")}
                    icon="close"
                    variant="danger"
                    busy={busy === "reject"}
                    disabled={!!busy}
                    onPress={() => void go("reject")}
                  />
                </View>
              ) : null}
              {closer ? (
                <View style={{ flex: r.can.reject ? 1.4 : 1 }}>
                  <Button label={closer.label} icon="checkmark" busy={busy === closer.action} disabled={!!busy} onPress={() => void go(closer.action)} />
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    ) : null;

  return (
    <Screen footer={footer}>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
        <View style={[styles.icon, { backgroundColor: tone + "1f", borderRadius: radius.lg }]}>
          <Ionicons name={KIND_ICON[r.kind]} size={22} color={tone} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text accessibilityRole="header" style={[font.heading, { color: c.foreground }]}>
            {t(KIND_KEY[r.kind])}
          </Text>
          <Text style={[font.small, { color: c.mutedForeground }]}>{`${r.student.name} · ${r.student.section}`}</Text>
        </View>
        <StatusChip status={r.status} />
      </View>

      {done ? <Note tone="success">{done}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}

      <Box padded={false}>
        {[[t("req.detail.sentBy"), `${r.raisedBy} · ${when(r.raisedAt)}`] as [string, ReactNode], ...facts].map(([label, value], i) => (
          <View key={i} style={[styles.fact, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
            <Text style={[font.small, { color: c.mutedForeground, width: 110 }]}>{label}</Text>
            <Text style={[font.body, { color: c.foreground, flex: 1 }]}>{value}</Text>
          </View>
        ))}
        <View style={[styles.fact, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
          <Ionicons name={r.routedTo === "office" ? "business-outline" : "person-outline"} size={16} color={c.mutedForeground} />
          <Text style={[font.small, { color: c.mutedForeground, flex: 1 }]}>
            {r.handler === "The office" ? t("req.withOffice") : t("req.with", { name: r.handler })}
          </Text>
        </View>
      </Box>

      {family && r.issued ? (
        <Box>
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
              <View style={[styles.icon, { backgroundColor: (r.issued.state === "cancelled" ? c.mutedForeground : c.brand) + "1f", borderRadius: radius.lg }]}>
                <Ionicons name="ribbon-outline" size={22} color={r.issued.state === "cancelled" ? c.mutedForeground : c.brand} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{t(`req.cert.${r.issued.kind}`)}</Text>
                <Text style={[font.small, { color: c.mutedForeground }]}>
                  {`${r.issued.number} · ${t(r.issued.state === "ready" ? "req.issued.ready" : r.issued.state === "making" ? "req.issued.making" : r.issued.state === "failed" ? "req.issued.failed" : "req.issued.cancelled")}`}
                </Text>
              </View>
            </View>
            {r.issued.state === "ready" ? (
              <Button label={t("req.issued.download")} icon="download-outline" busy={busy === "download"} disabled={!!busy} onPress={() => void download()} />
            ) : r.issued.state === "making" || r.issued.state === "failed" ? (
              <Button label={t("req.issued.check")} icon="refresh" variant="secondary" onPress={() => void q.reload()} />
            ) : null}
          </View>
        </Box>
      ) : null}
      {family && r.kind === "leave" && open ? <Note tone="info">{t("req.detail.leaveNote", { name: child })}</Note> : null}
      {!family && open && !acts && r.can.comment ? <Note tone="info">{t("req.act.office")}</Note> : null}

      <View style={{ gap: 10 }}>
        <SectionLabel>{t("req.detail.thread")}</SectionLabel>
        <View style={{ gap: 14 }}>
          {r.thread.map((e) => {
            const mine = family ? !e.fromSchool : e.fromSchool;
            return (
              <View key={e.id} style={{ gap: 6, alignItems: mine ? "flex-end" : "flex-start" }}>
                <Text style={[font.small, { color: c.mutedForeground }]}>
                  <Text style={{ color: c.foreground, fontWeight: "600" }}>{e.who}</Text>
                  {e.status
                    ? ` ${e.status === "submitted" ? t("req.detail.sent") : t("req.detail.marked", { status: t(STATUS_KEY[e.status]).toLowerCase() })}`
                    : ""}
                  {` · ${ago(e.at)}`}
                </Text>
                {e.body ? (
                  <View style={[styles.bubble, { borderRadius: radius.xl, backgroundColor: e.fromSchool ? c.accent : c.muted, maxWidth: "88%" }]}>
                    <Text style={[font.body, { color: c.foreground }]}>{e.body}</Text>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      </View>

      {family && r.can.withdraw ? (
        confirm ? (
          <Box>
            <View style={{ gap: 10 }}>
              <Text style={[font.body, { color: c.foreground }]}>{t("req.detail.withdrawSure")}</Text>
              <View style={styles.buttons}>
                <View style={{ flex: 1 }}>
                  <Button label={t("common.cancel")} variant="secondary" onPress={() => setConfirm(false)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button label={t("req.detail.withdrawYes")} variant="danger" busy={busy === "withdraw"} onPress={() => void go("withdraw")} />
                </View>
              </View>
            </View>
          </Box>
        ) : (
          <Button label={t("req.detail.withdraw")} icon="arrow-undo-outline" variant="ghost" onPress={() => setConfirm(true)} />
        )
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14 },
  icon: { width: 46, height: 46, alignItems: "center", justifyContent: "center" },
  fact: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  bubble: { paddingHorizontal: 14, paddingVertical: 10 },
  pill: { paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1 },
  buttons: { flexDirection: "row", gap: 10 },
});
