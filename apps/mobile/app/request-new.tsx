import Ionicons from "@expo/vector-icons/Ionicons";
import {
  BLOOD_GROUPS,
  type CertificateKind,
  type CorrectionField,
  type MyRequests,
  type RaiseRequest,
  type RequestKind,
  type RequestView,
} from "@erp/contracts";
import { router, useLocalSearchParams } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { DraftNote } from "../src/components/draft";
import { SectionLabel } from "../src/components/kit";
import { rangeWords } from "../src/components/request-row";
import { BackButton, Button, Field, Note, Screen } from "../src/components/ui";
import { useLocale, useT } from "../src/i18n";
import { api, errorMessage } from "../src/lib/api";
import { useDraft } from "../src/lib/drafts";
import { dayParts, firstName, indiaDate } from "../src/lib/format";
import { KIND_HINT, KIND_ICON, KIND_KEY, clampDays, leaveStarts, leaveTo, newClientKey, parseDob } from "../src/lib/requests";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

const CERTS: CertificateKind[] = ["bonafide", "transfer", "character"];
const FIELDS: CorrectionField[] = ["name", "dateOfBirth", "gender", "bloodGroup", "address", "other"];
const GENDERS = ["male", "female", "other"] as const;
const DAY_W = 58;

/** What a request's draft keeps, with the request's id for a send that may already have gone through. */
type RequestDraft = {
  kind: RequestKind;
  from: string;
  days: number;
  details: string;
  cert: CertificateKind;
  field: CorrectionField;
  value: string;
  key: string;
};

/**
 * A parent's request for one child: leave (the first day and how many),
 * a meeting with the class teacher, a question, a certificate, or a detail
 * on the child's record put right. It says who it goes to before it is sent.
 * What is typed is kept on the phone as a draft until it is sent, with the
 * request's id, so a send that went through just before the app closed
 * can't make a second request.
 */
export default function NewRequestScreen() {
  const params = useLocalSearchParams<{ studentId: string; kind?: string }>();
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const q = useFetch<MyRequests>("/my/requests", { studentId: params.studentId });
  const d = q.data;
  const today = indiaDate();
  const [kind, setKind] = useState<RequestKind | null>((params.kind as RequestKind) ?? null);
  const [from, setFrom] = useState(today);
  const [days, setDays] = useState(1);
  const [details, setDetails] = useState("");
  const [cert, setCert] = useState<CertificateKind>("bonafide");
  const [field, setField] = useState<CorrectionField>("dateOfBirth");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // one id per request: a send repeated on a weak signal makes one request
  const key = useRef(newClientKey());
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  const starts = leaveStarts(today);

  // the draft on the phone for this child, unless the form opened on another kind
  const drafted = useDraft<RequestDraft>(params.studentId ? `request:${params.studentId}` : null);
  const [took, setTook] = useState(false);
  const [back, setBack] = useState<{ savedAt: string; json: string } | null>(null);
  if (drafted.ready && !took) {
    setTook(true);
    const x = drafted.found?.data;
    if (x && (!params.kind || params.kind === x.kind)) {
      setKind(x.kind);
      setFrom(starts.includes(x.from) ? x.from : today);
      setDays(clampDays(x.days));
      setDetails(x.details);
      setCert(x.cert);
      setField(x.field);
      setValue(x.value);
      key.current = x.key;
      setBack({ savedAt: drafted.found!.savedAt, json: JSON.stringify(x) });
    }
  }
  const typed = Boolean(details.trim() || value.trim());
  const keepDraft = drafted.save;
  useEffect(() => {
    if (!took) return;
    const data: RequestDraft | null = typed && kind ? { kind, from, days, details, cert, field, value, key: key.current } : null;
    if (data && back && JSON.stringify(data) === back.json) return;
    keepDraft(data);
  }, [took, typed, kind, from, days, details, cert, field, value, back, keepDraft]);

  const discard = () => {
    drafted.drop();
    setBack(null);
    setDetails("");
    setValue("");
    setFrom(today);
    setDays(1);
    key.current = newClientKey();
  };

  // the one kind the school takes needs no choosing
  useEffect(() => {
    if (d && !kind && d.kinds.length === 1) setKind(d.kinds[0]!);
  }, [d, kind]);

  const name = d ? firstName(d.student.name) : "";
  const allowed = !kind || !d || d.kinds.includes(kind);
  const routeLine = kind
    ? kind === "certificate" || kind === "profile" || !d?.classTeacher
      ? t("req.form.goesOffice")
      : t("req.form.goesTo", { name: d.classTeacher })
    : null;

  async function send() {
    if (!d || !kind) return;
    setError(null);
    let body: RaiseRequest;
    const text = details.trim();
    if (kind === "profile") {
      let v = value.trim();
      if (field === "dateOfBirth") {
        const iso = parseDob(v);
        if (!iso) return setError(t("req.form.dobBad"));
        v = iso;
      }
      if (!v) return setError(t("req.form.needValue"));
      body = { kind, studentId: d.student.id, clientKey: key.current, field, value: v, details: text };
    } else {
      if (text.length < 3) return setError(t("req.form.needDetails"));
      body =
        kind === "leave"
          ? { kind, studentId: d.student.id, clientKey: key.current, from, to: leaveTo(from, days), details: text }
          : kind === "certificate"
            ? { kind, studentId: d.student.id, clientKey: key.current, certificate: cert, details: text }
            : { kind, studentId: d.student.id, clientKey: key.current, details: text };
    }
    setBusy(true);
    try {
      const r = await api.post<RequestView>("/my/requests", body);
      drafted.drop();
      key.current = newClientKey();
      router.replace({ pathname: "/request/[id]", params: { id: r.id, sent: "1" } });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const footer =
    d && kind && allowed ? (
      <View style={[styles.footer, { backgroundColor: c.card, borderTopColor: c.border }]}>
        <View style={{ maxWidth: 560, width: "100%", alignSelf: "center", gap: 8 }}>
          {routeLine ? (
            <View style={styles.route}>
              <Ionicons name="paper-plane-outline" size={14} color={c.mutedForeground} />
              <Text style={[font.small, { color: c.mutedForeground }]}>{routeLine}</Text>
            </View>
          ) : null}
          <Button label={t("req.form.send")} icon="send" busy={busy} onPress={() => void send()} />
          {typed ? <Text style={[font.small, { color: c.mutedForeground, textAlign: "center" }]}>{t("draft.kept")}</Text> : null}
        </View>
      </View>
    ) : null;

  const chip = (on: boolean, label: string, onPress: () => void, k?: string) => (
    <Pressable
      key={k ?? label}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      aria-checked={on}
      onPress={onPress}
      style={[styles.chip, { borderRadius: radius.lg, borderColor: on ? c.brand : c.border, backgroundColor: on ? c.accent : c.card }]}
    >
      <Text style={[font.small, { color: on ? c.brand : c.foreground, fontWeight: "600" }]}>{label}</Text>
    </Pressable>
  );

  return (
    <Screen footer={footer}>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      <View style={{ gap: 4 }}>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
          {t("req.form.title")}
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
      ) : !d.student.section ? (
        <Note tone="info">{t("req.form.noClass", { name })}</Note>
      ) : (
        <>
          {back ? <DraftNote savedAt={back.savedAt} onDiscard={discard} /> : null}
          <View style={{ gap: 10 }}>
            <SectionLabel>{t("req.form.what")}</SectionLabel>
            <View style={{ gap: 8 }} accessibilityRole="radiogroup">
              {d.kinds.map((k) => {
                const on = kind === k;
                return (
                  <Pressable
                    key={k}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    aria-checked={on}
                    accessibilityLabel={`${t(KIND_KEY[k])}. ${t(KIND_HINT[k])}`}
                    onPress={() => {
                      setKind(k);
                      setError(null);
                    }}
                    style={[
                      styles.kind,
                      { borderRadius: radius.xl, borderColor: on ? c.brand : c.border, backgroundColor: on ? c.accent : c.card, borderWidth: on ? 2 : 1 },
                    ]}
                  >
                    <View style={[styles.kindIcon, { borderRadius: radius.md, backgroundColor: on ? c.brandFill : c.muted }]}>
                      <Ionicons name={KIND_ICON[k]} size={18} color={on ? c.brandForeground : c.foreground} />
                    </View>
                    <View style={{ flex: 1, gap: 1 }}>
                      <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{t(KIND_KEY[k])}</Text>
                      <Text style={[font.small, { color: c.mutedForeground }]}>{t(KIND_HINT[k])}</Text>
                    </View>
                    <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={20} color={on ? c.brand : c.mutedForeground} />
                  </Pressable>
                );
              })}
            </View>
          </View>

          {kind && !allowed ? <Note tone="warning">{t("req.form.notTaken")}</Note> : null}

          {kind === "leave" && allowed ? (
            <>
              <View style={{ gap: 10 }}>
                <SectionLabel>{t("req.form.from")}</SectionLabel>
                <ScrollView
                  ref={strip}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 6 }}
                  onLayout={() => strip.current?.scrollTo({ x: Math.max(0, starts.indexOf(today) - 1) * (DAY_W + 6), animated: false })}
                >
                  {starts.map((day) => {
                    const on = day === from;
                    const p = dayParts(day, locale);
                    return (
                      <Pressable
                        key={day}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on }}
                        aria-checked={on}
                        accessibilityLabel={rangeWords(t, locale, day, day)}
                        onPress={() => setFrom(day)}
                        style={[styles.day, { borderRadius: radius.lg, borderColor: on ? c.brandFill : c.border, backgroundColor: on ? c.brandFill : c.card }]}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "600", color: on ? c.brandForeground : c.mutedForeground }}>{p.weekday}</Text>
                        <Text style={{ fontSize: 18, fontWeight: "700", color: on ? c.brandForeground : c.foreground }}>{p.day}</Text>
                        <Text
                          style={{
                            fontSize: 11,
                            color: on ? c.brandForeground : day === today ? c.brand : c.mutedForeground,
                            fontWeight: day === today ? "700" : "400",
                          }}
                        >
                          {day === today ? t("home.today") : p.month}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
              <View style={{ gap: 10 }}>
                <SectionLabel>{t("req.form.howLong")}</SectionLabel>
                <View style={[styles.stepper, { borderRadius: radius.xl, borderColor: c.border, backgroundColor: c.card }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="-1"
                    onPress={() => setDays((n) => clampDays(n - 1))}
                    style={[styles.step, { backgroundColor: c.muted, borderRadius: radius.lg }]}
                  >
                    <Ionicons name="remove" size={20} color={c.foreground} />
                  </Pressable>
                  <View style={{ flex: 1, alignItems: "center", gap: 2 }}>
                    <Text style={[font.heading, { color: c.foreground }]}>{days === 1 ? t("req.oneDay") : t("req.days", { n: days })}</Text>
                    <Text style={[font.small, { color: c.mutedForeground }]}>{rangeWords(t, locale, from, leaveTo(from, days))}</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="+1"
                    onPress={() => setDays((n) => clampDays(n + 1))}
                    style={[styles.step, { backgroundColor: c.muted, borderRadius: radius.lg }]}
                  >
                    <Ionicons name="add" size={20} color={c.foreground} />
                  </Pressable>
                </View>
              </View>
              <Field
                label={t("req.form.reason")}
                value={details}
                onChangeText={setDetails}
                multiline
                maxLength={1000}
                placeholder={t("req.form.reasonPh")}
                style={styles.area}
              />
            </>
          ) : null}

          {kind === "meeting" && allowed ? (
            <Field
              label={t("req.form.about")}
              value={details}
              onChangeText={setDetails}
              multiline
              maxLength={1000}
              placeholder={t("req.form.aboutPh")}
              style={styles.area}
            />
          ) : null}

          {kind === "query" && allowed ? (
            <Field label={t("req.form.question")} value={details} onChangeText={setDetails} multiline maxLength={1000} style={styles.area} />
          ) : null}

          {kind === "certificate" && allowed ? (
            <>
              <View style={{ gap: 10 }}>
                <SectionLabel>{t("req.form.which")}</SectionLabel>
                <View style={styles.wrap} accessibilityRole="radiogroup">
                  {CERTS.map((k) => chip(cert === k, t(`req.cert.${k}`), () => setCert(k), k))}
                </View>
              </View>
              <Field label={t("req.form.purpose")} value={details} onChangeText={setDetails} maxLength={1000} placeholder={t("req.form.purposePh")} />
            </>
          ) : null}

          {kind === "profile" && allowed ? (
            <>
              <View style={{ gap: 10 }}>
                <SectionLabel>{t("req.form.field")}</SectionLabel>
                <View style={styles.wrap} accessibilityRole="radiogroup">
                  {FIELDS.map((f) =>
                    chip(
                      field === f,
                      t(`req.field.${f}`),
                      () => {
                        setField(f);
                        setValue("");
                      },
                      f,
                    ),
                  )}
                </View>
              </View>
              {field === "gender" ? (
                <View style={{ gap: 10 }}>
                  <SectionLabel>{t("req.form.should")}</SectionLabel>
                  <View style={styles.wrap}>{GENDERS.map((g) => chip(value === g, t(`req.gender.${g}`), () => setValue(g), g))}</View>
                </View>
              ) : field === "bloodGroup" ? (
                <View style={{ gap: 10 }}>
                  <SectionLabel>{t("req.form.should")}</SectionLabel>
                  <View style={styles.wrap}>{BLOOD_GROUPS.map((g) => chip(value === g, g, () => setValue(g), g))}</View>
                </View>
              ) : (
                <Field
                  label={t("req.form.should")}
                  value={value}
                  onChangeText={setValue}
                  maxLength={field === "dateOfBirth" ? 10 : 500}
                  multiline={field === "address" || field === "other"}
                  keyboardType={field === "dateOfBirth" ? "numbers-and-punctuation" : "default"}
                  placeholder={field === "dateOfBirth" ? t("req.form.dobPh") : undefined}
                  style={field === "address" || field === "other" ? styles.area : undefined}
                />
              )}
              <Field label={t("req.form.note")} value={details} onChangeText={setDetails} maxLength={1000} placeholder={t("req.form.notePh")} />
            </>
          ) : null}

          {error ? <Note tone="danger">{error}</Note> : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16 },
  route: { flexDirection: "row", alignItems: "center", gap: 6, justifyContent: "center" },
  kind: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  kindIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderWidth: 1 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  day: { width: DAY_W, paddingVertical: 8, alignItems: "center", gap: 1, borderWidth: 1 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderWidth: 1 },
  step: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  area: { minHeight: 84, textAlignVertical: "top" },
});
