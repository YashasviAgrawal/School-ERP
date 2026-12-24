import Ionicons from "@expo/vector-icons/Ionicons";
import { GuardianRelation, type LinkSchool, type LinkStarted, type LinkedChild } from "@erp/contracts";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Box } from "../src/components/kit";
import { OtpInput } from "../src/components/otp-input";
import { BackButton, Button, Field, Note, Screen } from "../src/components/ui";
import { useT } from "../src/i18n";
import { api, errorMessage } from "../src/lib/api";
import { brand } from "../src/lib/brand";
import { useChildren } from "../src/lib/children";
import { firstName } from "../src/lib/format";
import { linkBody, linkProblem, schoolLine, searchable, type LinkForm } from "../src/lib/link-child";
import { useSession } from "../src/lib/session";
import { font, useTheme } from "../src/theme";

type Step = { kind: "form" } | { kind: "code"; started: LinkStarted } | { kind: "done"; linked: LinkedChild };

/**
 * Link a child (the design's edge cases): a parent whose child's record has
 * the other parent's number adds themselves. The school, admission number and
 * date of birth find the child; a code sent to the parent on record proves
 * the family agrees.
 */
export default function LinkChildScreen() {
  const { c } = useTheme();
  const t = useT();
  const { me } = useSession();
  // a school's own app links children at its own school only (the server holds it to that too)
  const fixed: LinkSchool | null = brand.schoolCode && me ? { code: me.school.code, name: me.school.name, city: null } : null;
  const [step, setStep] = useState<Step>({ kind: "form" });
  const [entered, setForm] = useState<LinkForm>({ school: null, admissionNo: "", dob: "", relation: "father" });
  // the app's school whenever the session is there (opened from a link, it arrives after the first render)
  const form = fixed ? { ...entered, school: fixed } : entered;

  return (
    <Screen>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
        {step.kind === "code"
          ? t("link.codeTitle")
          : step.kind === "done"
            ? t("link.doneTitle", { name: firstName(step.linked.student.name) })
            : t("link.title")}
      </Text>
      {step.kind === "form" ? (
        <Details form={form} setForm={setForm} fixed={Boolean(fixed)} onStarted={(started) => setStep({ kind: "code", started })} />
      ) : step.kind === "code" ? (
        <Code
          form={form}
          started={step.started}
          onRestarted={(started) => setStep({ kind: "code", started })}
          onBack={() => setStep({ kind: "form" })}
          onLinked={(linked) => setStep({ kind: "done", linked })}
        />
      ) : (
        <Done
          linked={step.linked}
          onAnother={() => {
            setForm({ school: null, admissionNo: "", dob: "", relation: form.relation });
            setStep({ kind: "form" });
          }}
        />
      )}
    </Screen>
  );
}

function Details({ form, setForm, fixed, onStarted }: { form: LinkForm; setForm: (f: LinkForm) => void; fixed: boolean; onStarted: (s: LinkStarted) => void }) {
  const { c, radius } = useTheme();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const problem = linkProblem(form);
  const set = (patch: Partial<LinkForm>) => {
    setForm({ ...form, ...patch });
    setError(null);
  };

  async function send() {
    setTried(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    try {
      onStarted(await api.post<LinkStarted>("/my/link-child", linkBody(form)));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Text style={[font.body, { color: c.mutedForeground }]}>{t("link.intro")}</Text>

      <SchoolPicker
        value={form.school}
        fixed={fixed}
        onChange={(school) => set({ school })}
        error={tried && problem === "link.needSchool" ? t(problem) : null}
      />

      <Field
        label={t("link.admissionNo")}
        hint={t("link.admissionNoHint")}
        value={form.admissionNo}
        onChangeText={(admissionNo) => set({ admissionNo })}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={40}
        error={tried && problem === "link.needAdmission" ? t(problem) : null}
      />
      <Field
        label={t("link.dob")}
        value={form.dob}
        onChangeText={(dob) => set({ dob })}
        placeholder={t("req.form.dobPh")}
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        error={tried && problem === "link.needDob" ? t(problem) : null}
      />

      <View style={{ gap: 8 }}>
        <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{t("link.relation")}</Text>
        <View style={styles.wrap} accessibilityRole="radiogroup">
          {GuardianRelation.options.map((r) => {
            const on = form.relation === r;
            return (
              <Pressable
                key={r}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                aria-checked={on}
                onPress={() => set({ relation: r })}
                style={[styles.chip, { borderRadius: radius.lg, borderColor: on ? c.brand : c.border, backgroundColor: on ? c.accent : c.card }]}
              >
                <Text style={[font.small, { color: on ? c.brand : c.foreground, fontWeight: "600" }]}>{t(`relation.${r}`)}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Note tone="info">{t("link.howItWorks")}</Note>
      {error ? <Note tone="danger">{error}</Note> : null}
      <Button label={t("link.send")} icon="chatbubble-ellipses-outline" busy={busy} onPress={() => void send()} />
    </>
  );
}

function SchoolPicker({
  value,
  fixed,
  onChange,
  error,
}: {
  value: LinkSchool | null;
  /** a school's own app: its school, with no other to pick */
  fixed: boolean;
  onChange: (s: LinkSchool | null) => void;
  error: string | null;
}) {
  const { c, radius } = useTheme();
  const t = useT();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<LinkSchool[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (value || !searchable(q)) {
      setFound(null);
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      api.get<LinkSchool[]>("/my/link-child/schools", { query: { q: q.trim() } }).then(
        (l) => {
          if (stale) return;
          setFound(l);
          setFailed(null);
        },
        (e: unknown) => !stale && setFailed(errorMessage(e)),
      );
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q, value]);

  if (value)
    return (
      <View style={{ gap: 6 }}>
        <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{t("link.school")}</Text>
        <View style={[styles.picked, { borderRadius: radius.lg, borderColor: c.brand, backgroundColor: c.accent }]}>
          <Ionicons name="school" size={18} color={c.brand} />
          <Text style={[font.body, { color: c.foreground, fontWeight: "600", flex: 1 }]}>{schoolLine(value)}</Text>
          {fixed ? null : (
            <Pressable accessibilityRole="button" accessibilityLabel={t("link.change")} hitSlop={8} onPress={() => onChange(null)}>
              <Text style={[font.small, { color: c.brand, fontWeight: "700" }]}>{t("link.change")}</Text>
            </Pressable>
          )}
        </View>
      </View>
    );

  return (
    <View style={{ gap: 8 }}>
      <Field label={t("link.school")} value={q} onChangeText={setQ} placeholder={t("link.schoolPh")} autoCorrect={false} maxLength={80} error={error} />
      {failed ? <Note tone="danger">{failed}</Note> : null}
      {searchable(q) && found === null && !failed ? <ActivityIndicator color={c.brand} /> : null}
      {found && found.length === 0 ? <Text style={[font.small, { color: c.mutedForeground }]}>{t("link.schoolNone")}</Text> : null}
      {found && found.length > 0 ? (
        <Box padded={false}>
          {found.map((s, i) => (
            <Pressable
              key={s.code}
              accessibilityRole="button"
              onPress={() => {
                onChange(s);
                setQ("");
              }}
              style={[styles.school, i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border } : null]}
            >
              <Ionicons name="school-outline" size={18} color={c.mutedForeground} />
              <View style={{ flex: 1 }}>
                <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{s.name}</Text>
                {s.city ? <Text style={[font.small, { color: c.mutedForeground }]}>{s.city}</Text> : null}
              </View>
              <Ionicons name="chevron-forward" size={16} color={c.mutedForeground} />
            </Pressable>
          ))}
        </Box>
      ) : null}
    </View>
  );
}

function Code({
  form,
  started,
  onRestarted,
  onBack,
  onLinked,
}: {
  form: LinkForm;
  started: LinkStarted;
  onRestarted: (s: LinkStarted) => void;
  onBack: () => void;
  onLinked: (l: LinkedChild) => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"link" | "again" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(started.resendIn);
  const sending = useRef(false);

  useEffect(() => {
    setWait(started.resendIn);
    const timer = setInterval(() => setWait((w) => Math.max(0, w - 1)), 1000);
    return () => clearInterval(timer);
  }, [started]);

  async function link(value = code) {
    if (sending.current || value.length !== 6) return;
    sending.current = true;
    setBusy("link");
    setError(null);
    try {
      onLinked(await api.post<LinkedChild>(`/my/link-child/${started.id}/confirm`, { code: value }));
    } catch (e) {
      setError(errorMessage(e));
      setCode("");
    } finally {
      sending.current = false;
      setBusy(null);
    }
  }

  async function again() {
    setBusy("again");
    setError(null);
    try {
      onRestarted(await api.post<LinkStarted>("/my/link-child", linkBody(form)));
      setCode("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Text style={[font.body, { color: c.mutedForeground }]}>{t("link.codeSent", { school: started.school, phone: started.sentTo })}</Text>
      <OtpInput value={code} onChange={setCode} onComplete={(v) => void link(v)} error={Boolean(error)} autoFocus />
      {error ? <Note tone="danger">{error}</Note> : <Text style={[font.small, { color: c.mutedForeground }]}>{t("link.codeHint")}</Text>}
      <Button label={t("link.confirm")} icon="link" busy={busy === "link"} disabled={code.length !== 6} onPress={() => void link()} />
      <View style={styles.links}>
        <Button
          label={wait > 0 ? t("link.resendIn", { s: wait }) : t("link.resend")}
          variant="ghost"
          busy={busy === "again"}
          disabled={wait > 0}
          onPress={() => void again()}
        />
        <Button label={t("link.startOver")} variant="ghost" onPress={onBack} />
      </View>
    </>
  );
}

function Done({ linked, onAnother }: { linked: LinkedChild; onAnother: () => void }) {
  const { c, radius } = useTheme();
  const t = useT();
  const { me, switchTo } = useSession();
  const kids = useChildren(me?.membershipId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = firstName(linked.student.name);

  async function open() {
    setBusy(true);
    setError(null);
    try {
      if (linked.membershipId) await switchTo(linked.membershipId);
      else kids.retry();
      router.replace("/home");
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <>
      <Box>
        <View style={{ alignItems: "center", gap: 10, paddingVertical: 8 }}>
          <View style={[styles.tick, { borderRadius: radius.full, backgroundColor: c.success + "1f" }]}>
            <Ionicons name="checkmark" size={30} color={c.success} />
          </View>
          <Text style={[font.heading, { color: c.foreground, textAlign: "center" }]}>{linked.student.name}</Text>
          <Text style={[font.body, { color: c.mutedForeground, textAlign: "center" }]}>
            {linked.student.classLabel ? `${linked.school.name} · ${linked.student.classLabel}` : linked.school.name}
          </Text>
        </View>
      </Box>
      <Text style={[font.body, { color: c.mutedForeground }]}>
        {t(linked.membershipId ? "link.doneOther" : "link.doneHere", { name: first, school: linked.school.name })}
      </Text>
      {linked.told > 0 ? <Note tone="info">{t("link.told")}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}
      <Button
        label={linked.membershipId ? t("link.open", { school: linked.school.name }) : t("link.see", { name: first })}
        icon="arrow-forward"
        busy={busy}
        onPress={() => void open()}
      />
      <Button label={t("link.another")} variant="ghost" onPress={onAnother} />
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderWidth: 1 },
  picked: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 2, paddingHorizontal: 13, paddingVertical: 12 },
  school: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  tick: { width: 56, height: 56, alignItems: "center", justifyContent: "center" },
});
