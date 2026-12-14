import Ionicons from "@expo/vector-icons/Ionicons";
import { formatPhone, normalizePhone, type MembershipChoice, type OtpSent, type SignInResult } from "@erp/contracts";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { OtpInput } from "../../src/components/otp-input";
import { Avatar, BackButton, Button, Field, Note, PasswordField, RolePill, Screen, Segmented, type TextInputHandle } from "../../src/components/ui";
import { api, errorMessage, session } from "../../src/lib/api";
import { brand } from "../../src/lib/brand";
import { ROLES, type RoleKey } from "../../src/lib/roles";
import { useSession } from "../../src/lib/session";
import { font, useTheme } from "../../src/theme";

type Method = "otp" | "password";
type Step = { kind: "form" } | { kind: "code"; phone: string; resendAt: number } | { kind: "choose"; selectionToken: string; choices: MembershipChoice[] };

/** Home becomes the only screen, so Back from home closes the app instead of returning to sign-in. */
function goHome() {
  if (router.canDismiss()) router.dismissAll();
  router.replace("/home");
}

/** The branded app signs in to its own school only; the common app lets people pick. */
const schoolHint = brand.schoolCode?.toLowerCase();
const common = { surface: "app" as const, client: session.client, device: session.device };

/** Each role's sign-in: parents by SMS code, teachers by code or password, students by admission number, staff by password. */
export default function SignIn() {
  const { role } = useLocalSearchParams<{ role: string }>();
  const { c, radius } = useTheme();
  const { state, signedIn } = useSession();
  const r = ROLES.find((x) => x.key === role) ?? ROLES[0];
  const [method, setMethod] = useState<Method>(r.key === "parent" || r.key === "teacher" ? "otp" : "password");
  const [step, setStep] = useState<Step>({ kind: "form" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.status === "signed_in" && !busy) return <Redirect href="/home" />;

  /** Run one sign-in step; a person with more than one school or role picks next. */
  async function attempt(fn: () => Promise<SignInResult>) {
    setBusy(true);
    setError(null);
    try {
      const result = await fn();
      if (result.status === "choose") {
        setStep({ kind: "choose", selectionToken: result.selectionToken, choices: result.choices });
      } else {
        await signedIn(result);
        goHome();
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function sendCode(phone: string) {
    setBusy(true);
    setError(null);
    try {
      const sent = await api.post<OtpSent>("/auth/otp/request", { phone, surface: "app" });
      setStep({ kind: "code", phone, resendAt: Date.now() + sent.resendIn * 1000 });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const back = () => {
    setError(null);
    if (step.kind === "form") return router.canGoBack() ? router.back() : router.replace("/");
    setStep({ kind: "form" });
  };

  return (
    <Screen>
      <BackButton onPress={back} />

      {step.kind === "choose" ? (
        <Choose
          choices={step.choices}
          busy={busy}
          error={error}
          onPick={(m) =>
            attempt(async () => {
              try {
                return await api.post<SignInResult>("/auth/select", {
                  selectionToken: step.selectionToken,
                  membershipId: m.membershipId,
                  client: session.client,
                  device: session.device,
                });
              } catch (e) {
                setStep({ kind: "form" });
                throw e;
              }
            })
          }
        />
      ) : step.kind === "code" ? (
        <EnterCode
          phone={step.phone}
          resendAt={step.resendAt}
          busy={busy}
          error={error}
          onVerify={(code) => attempt(() => api.post<SignInResult>("/auth/otp/verify", { phone: step.phone, code, school: schoolHint, ...common }))}
          onResend={() => sendCode(step.phone)}
          onChangeNumber={() => setStep({ kind: "form" })}
        />
      ) : (
        <>
          <View style={{ gap: 10, marginTop: 4 }}>
            <View style={[styles.icon, { backgroundColor: c.brand, borderRadius: radius.xl }]}>
              <Ionicons name={r.icon} size={26} color={c.brandForeground} />
            </View>
            <Text style={[font.tiny, { color: c.brand }]}>Sign in as</Text>
            <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
              {r.title}
            </Text>
            <Text style={[font.body, { color: c.mutedForeground }]}>{r.method}</Text>
          </View>

          {r.key === "teacher" ? (
            <Segmented
              value={method}
              onChange={(m) => {
                setMethod(m);
                setError(null);
              }}
              options={[
                { value: "otp", label: "SMS code" },
                { value: "password", label: "Password" },
              ]}
            />
          ) : null}

          {r.key === "student" ? (
            <StudentForm
              busy={busy}
              error={error}
              onSubmit={(v) => attempt(() => api.post<SignInResult>("/auth/student", { ...v, client: session.client, device: session.device }))}
            />
          ) : method === "otp" && (r.key === "parent" || r.key === "teacher") ? (
            <PhoneForm role={r.key} busy={busy} error={error} onSubmit={sendCode} />
          ) : (
            <PasswordForm
              role={r.key}
              busy={busy}
              error={error}
              onSubmit={(v) => attempt(() => api.post<SignInResult>("/auth/password", { ...v, school: schoolHint, ...common }))}
            />
          )}
        </>
      )}
    </Screen>
  );
}

function PhoneForm({ role, busy, error, onSubmit }: { role: RoleKey; busy: boolean; error: string | null; onSubmit: (phone: string) => void }) {
  const [phone, setPhone] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);
  const submit = () => {
    const p = normalizePhone(phone);
    if (!p) return setInvalid("Enter the 10-digit mobile number the school has for you.");
    setInvalid(null);
    onSubmit(p);
  };
  return (
    <View style={{ gap: 16 }}>
      <Field
        label="Mobile number"
        prefix="+91"
        value={phone}
        onChangeText={setPhone}
        placeholder="98100 00000"
        keyboardType="phone-pad"
        inputMode="tel"
        autoComplete="tel-national"
        textContentType="telephoneNumber"
        returnKeyType="send"
        onSubmitEditing={submit}
        error={invalid}
        hint={role === "parent" ? "The number you gave the school at admission." : "The number the school has for you."}
        autoFocus
      />
      {error ? <Note tone="danger">{error}</Note> : null}
      <Button label="Send code" icon="chatbubble-ellipses-outline" busy={busy} onPress={submit} />
    </View>
  );
}

function PasswordForm({
  role,
  busy,
  error,
  onSubmit,
}: {
  role: RoleKey;
  busy: boolean;
  error: string | null;
  onSubmit: (v: { identifier: string; password: string }) => void;
}) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [invalid, setInvalid] = useState<{ identifier?: string; password?: string }>({});
  const passwordRef = useRef<TextInputHandle>(null);
  const submit = () => {
    const id = identifier.trim();
    const problems = {
      identifier: id.length < 3 ? (role === "teacher" ? "Enter your mobile number or email." : "Enter your work email or mobile number.") : undefined,
      password: password ? undefined : "Enter your password.",
    };
    setInvalid(problems);
    if (problems.identifier || problems.password) return;
    // a phone typed the Indian way ("98100 00002") is sent as +91…; anything else (an email) as typed
    onSubmit({ identifier: id.includes("@") ? id : (normalizePhone(id) ?? id), password });
  };
  return (
    <View style={{ gap: 16 }}>
      <Field
        label={role === "teacher" ? "Mobile number or email" : "Work email or mobile number"}
        value={identifier}
        onChangeText={setIdentifier}
        placeholder={role === "teacher" ? "98100 00000" : "name@school.in"}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="username"
        textContentType="username"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        error={invalid.identifier}
        autoFocus
      />
      <PasswordField
        ref={passwordRef}
        label="Password"
        value={password}
        onChangeText={setPassword}
        returnKeyType="go"
        onSubmitEditing={submit}
        error={invalid.password}
        hint={role === "teacher" ? "Forgot it? Sign in with an SMS code instead." : "Forgot it? The school admin can set a new one for you."}
      />
      {error ? <Note tone="danger">{error}</Note> : null}
      <Button label="Sign in" icon="log-in-outline" busy={busy} onPress={submit} />
    </View>
  );
}

function StudentForm({
  busy,
  error,
  onSubmit,
}: {
  busy: boolean;
  error: string | null;
  onSubmit: (v: { school: string; admissionNo: string; password: string }) => void;
}) {
  const { c, radius } = useTheme();
  const [school, setSchool] = useState(brand.schoolCode ?? "");
  const [admissionNo, setAdmissionNo] = useState("");
  const [password, setPassword] = useState("");
  const [invalid, setInvalid] = useState<{ school?: string; admissionNo?: string; password?: string }>({});
  const admissionRef = useRef<TextInputHandle>(null);
  const passwordRef = useRef<TextInputHandle>(null);
  const submit = () => {
    const problems = {
      school: school.trim().length < 2 ? "Enter your school code. It's on your ID card." : undefined,
      admissionNo: admissionNo.trim() ? undefined : "Enter your admission number.",
      password: password ? undefined : "Enter your password.",
    };
    setInvalid(problems);
    if (problems.school || problems.admissionNo || problems.password) return;
    onSubmit({ school: school.trim().toLowerCase(), admissionNo: admissionNo.trim(), password });
  };
  return (
    <View style={{ gap: 16 }}>
      {brand.schoolCode ? (
        <View style={[styles.schoolChip, { backgroundColor: c.accent, borderRadius: radius.lg }]}>
          <Ionicons name="business-outline" size={18} color={c.brand} />
          <Text style={[font.small, { color: c.foreground, flex: 1 }]}>
            Signing in to <Text style={{ fontWeight: "700" }}>{brand.appName}</Text>
          </Text>
        </View>
      ) : (
        <Field
          label="School code"
          value={school}
          onChangeText={setSchool}
          placeholder="e.g. STANTHONY"
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="next"
          onSubmitEditing={() => admissionRef.current?.focus()}
          error={invalid.school}
          hint="It's on your ID card or the slip the school gave you."
          autoFocus
        />
      )}
      <Field
        ref={admissionRef}
        label="Admission number"
        value={admissionNo}
        onChangeText={setAdmissionNo}
        placeholder="e.g. SA-2026-001"
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        error={invalid.admissionNo}
        autoFocus={Boolean(brand.schoolCode)}
      />
      <PasswordField
        ref={passwordRef}
        label="Password"
        value={password}
        onChangeText={setPassword}
        returnKeyType="go"
        onSubmitEditing={submit}
        error={invalid.password}
        hint="Forgot it? Your parent or class teacher can ask the school for a new one."
      />
      {error ? <Note tone="danger">{error}</Note> : null}
      <Button label="Sign in" icon="log-in-outline" busy={busy} onPress={submit} />
    </View>
  );
}

/** A clock that ticks once a second while the screen is open. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function EnterCode({
  phone,
  resendAt,
  busy,
  error,
  onVerify,
  onResend,
  onChangeNumber,
}: {
  phone: string;
  resendAt: number;
  busy: boolean;
  error: string | null;
  onVerify: (code: string) => void;
  onResend: () => void;
  onChangeNumber: () => void;
}) {
  const { c, radius } = useTheme();
  const [code, setCode] = useState("");
  const now = useNow();
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const submit = (v = code) => {
    if (v.length === 6) onVerify(v);
  };
  return (
    <View style={{ gap: 20, marginTop: 4 }}>
      <View style={{ gap: 10 }}>
        <View style={[styles.icon, { backgroundColor: c.accent, borderRadius: radius.xl }]}>
          <Ionicons name="chatbubble-ellipses" size={26} color={c.brand} />
        </View>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
          Enter the code
        </Text>
        <Text style={[font.body, { color: c.mutedForeground }]}>
          We sent a 6-digit code by SMS to <Text style={{ color: c.foreground, fontWeight: "600" }}>+91 {formatPhone(phone)}</Text>. It works for 10 minutes.
        </Text>
      </View>

      <OtpInput value={code} onChange={setCode} onComplete={(v) => !busy && submit(v)} error={Boolean(error)} autoFocus />
      {error ? <Note tone="danger">{error}</Note> : null}
      <Button label="Sign in" icon="log-in-outline" busy={busy} disabled={code.length !== 6} onPress={() => submit()} />

      <View style={styles.codeLinks}>
        <Pressable accessibilityRole="button" onPress={onChangeNumber} hitSlop={8}>
          <Text style={[font.small, { color: c.brand, fontWeight: "600" }]}>Change number</Text>
        </Pressable>
        {wait > 0 ? (
          <Text style={[font.small, { color: c.mutedForeground }]}>Send again in {wait}s</Text>
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => {
              setCode("");
              onResend();
            }}
            hitSlop={8}
          >
            <Text style={[font.small, { color: c.brand, fontWeight: "600" }]}>Send a new code</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

/** More than one school or role on this number: which one now? */
function Choose({ choices, busy, error, onPick }: { choices: MembershipChoice[]; busy: boolean; error: string | null; onPick: (m: MembershipChoice) => void }) {
  const { c, radius } = useTheme();
  return (
    <View style={{ gap: 18, marginTop: 4 }}>
      <View style={{ gap: 8 }}>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
          Choose a school
        </Text>
        <Text style={[font.body, { color: c.mutedForeground }]}>You have access to more than one. You can switch later from the home screen.</Text>
      </View>
      {error ? <Note tone="danger">{error}</Note> : null}
      <View style={{ gap: 10 }}>
        {choices.map((m) => (
          <Pressable
            key={m.membershipId}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={`${m.school.name}, ${m.role.name}`}
            onPress={() => onPick(m)}
            style={({ pressed }) => [
              styles.choice,
              { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl, opacity: busy ? 0.6 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
            ]}
          >
            <Avatar name={m.school.name} color={m.school.color ?? c.brand} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[font.heading, { color: c.foreground }]}>{m.school.name}</Text>
              <RolePill name={m.role.name} color={m.role.color} />
            </View>
            <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { width: 56, height: 56, alignItems: "center", justifyContent: "center" },
  schoolChip: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14 },
  codeLinks: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  choice: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderWidth: 1 },
});
