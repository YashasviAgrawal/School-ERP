import Ionicons from "@expo/vector-icons/Ionicons";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Box, Header, Toggle } from "../../src/components/kit";
import { PinPad } from "../../src/components/lock";
import { Offline, Splash } from "../../src/components/session-states";
import { BackButton, Button, Note, Screen } from "../../src/components/ui";
import { useT } from "../../src/i18n";
import { appLock, useAppLock } from "../../src/lib/lock";
import { weakPin, type PinResult } from "../../src/lib/lock-core";
import { useSession } from "../../src/lib/session";
import { font, useTheme } from "../../src/theme";

type Step = "home" | "current" | "new" | "confirm" | "bio";
type Purpose = "set" | "change" | "off";

/**
 * Account > App lock: set a PIN, change it, open with a fingerprint, or turn
 * the lock off. Changing it or turning it off asks for the current PIN first,
 * and wrong ones count as they do on the lock screen.
 */
export default function LockSettings() {
  const { c, radius } = useTheme();
  const t = useT();
  const { me, state } = useSession();
  const st = useAppLock();
  const params = useLocalSearchParams<{ step?: string }>();
  const fromOffer = params.step === "new" && !st.rec;
  const [step, setStep] = useState<Step>(fromOffer ? "new" : "home");
  const [purpose, setPurpose] = useState<Purpose>("set");
  const [first, setFirst] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const [done, setDone] = useState<string | null>(null);
  const [bioError, setBioError] = useState<string | null>(null);
  const [bioBusy, setBioBusy] = useState(false);

  if (state.status === "signed_out") return <Redirect href="/" />;
  if (state.status === "offline") return <Offline />;
  if (!me) return <Splash />;

  const bioWord = st.bio === "face" ? "face" : "fingerprint";
  const fail = (message: string) => {
    setError(message);
    setErrorKey((k) => k + 1);
  };
  const go = (next: Step, p: Purpose = purpose) => {
    setPurpose(p);
    setStep(next);
    setError(null);
    setDone(null);
    setBioError(null);
  };
  const wrong = (r: Extract<PinResult, { ok: false }>) => fail(r.left === 1 ? t("lock.lastTry") : t("lock.wrong", { n: r.left }));

  async function onCurrent(pin: string) {
    const r = await appLock.checkPin(pin);
    if (!r.ok) return wrong(r);
    if (purpose === "off") {
      await appLock.turnOff();
      go("home");
      setDone(t("lock.offDone"));
    } else go("new");
  }

  function onNew(pin: string) {
    const why = weakPin(pin);
    if (why) return fail(t("lock.weak"));
    setFirst(pin);
    go("confirm");
  }

  async function onConfirm(pin: string) {
    if (pin !== first) {
      setFirst("");
      setStep("new");
      return fail(t("lock.mismatch"));
    }
    await appLock.setPin(pin);
    setFirst("");
    if (purpose === "set" && st.bio) return go("bio");
    go("home");
    setDone(purpose === "change" ? t("lock.changed") : t("lock.onDone"));
  }

  async function setBio(on: boolean) {
    setBioBusy(true);
    setBioError(null);
    const ok = await appLock.setBiometrics(on);
    setBioBusy(false);
    if (!ok) setBioError(t(st.bio === "face" ? "lock.faceFailed" : "lock.fingerprintFailed"));
    return ok;
  }

  const cancel = () => (fromOffer && step !== "home" ? router.back() : go("home"));

  if (step !== "home") {
    const pad =
      step === "bio" ? null : (
        <PinPad
          title={t(step === "current" ? "lock.currentTitle" : step === "new" ? "lock.newTitle" : "lock.confirmTitle")}
          subtitle={step === "new" ? t("lock.newBody") : undefined}
          error={error}
          errorKey={errorKey}
          onPin={step === "current" ? onCurrent : step === "new" ? onNew : onConfirm}
          footer={
            <Pressable accessibilityRole="button" onPress={cancel} hitSlop={8} style={{ paddingVertical: 10 }}>
              <Text style={[font.body, { color: c.brand, fontWeight: "600" }]}>{t("common.cancel")}</Text>
            </Pressable>
          }
        />
      );
    return (
      <Screen>
        <View style={{ flexDirection: "row" }}>
          <BackButton onPress={cancel} />
        </View>
        {pad ?? (
          <View style={{ gap: 18, alignItems: "center", paddingTop: 12 }}>
            <View style={[styles.icon, { backgroundColor: c.accent, borderRadius: radius["2xl"] }]}>
              <Ionicons name={st.bio === "face" ? "scan" : "finger-print"} size={34} color={c.brand} />
            </View>
            <Text accessibilityRole="header" style={[font.heading, { color: c.foreground, fontSize: 20, textAlign: "center" }]}>
              {t(bioWord === "face" ? "lock.bioOfferFace" : "lock.bioOfferFingerprint")}
            </Text>
            <Text style={[font.body, { color: c.mutedForeground, textAlign: "center" }]}>{t("lock.bioOfferBody")}</Text>
            {bioError ? <Note tone="warning">{bioError}</Note> : null}
            <View style={{ gap: 8, alignSelf: "stretch" }}>
              <Button
                label={t(bioWord === "face" ? "lock.useFace" : "lock.useFingerprint")}
                busy={bioBusy}
                onPress={() =>
                  void setBio(true).then((ok) => {
                    if (!ok) return;
                    go("home");
                    setDone(t("lock.onDone"));
                  })
                }
              />
              <Button
                label={t("lock.offerLater")}
                variant="ghost"
                onPress={() => {
                  go("home");
                  setDone(t("lock.onDone"));
                }}
              />
            </View>
          </View>
        )}
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      <Header title={t("lock.settingsTitle")} subtitle={t(st.bio ? "lock.settingsBody" : "lock.settingsBodyPin")} />
      {done ? <Note tone="success">{done}</Note> : null}

      <Box>
        <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
          <View style={[styles.state, { backgroundColor: st.rec ? c.successSoft : c.muted, borderRadius: radius.lg }]}>
            <Ionicons name={st.rec ? "lock-closed" : "lock-open-outline"} size={22} color={st.rec ? c.success : c.mutedForeground} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[font.heading, { color: c.foreground }]}>{t(st.rec ? "lock.isOn" : "lock.isOff")}</Text>
            <Text style={[font.small, { color: c.mutedForeground }]}>{t(st.rec ? "lock.isOnBody" : "lock.isOffBody")}</Text>
          </View>
        </View>
      </Box>

      {st.rec ? (
        <>
          {st.bio ? (
            <Box>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Ionicons name={st.bio === "face" ? "scan-outline" : "finger-print-outline"} size={22} color={c.brand} />
                <Text style={[font.body, { color: c.foreground, flex: 1, fontWeight: "600" }]}>
                  {t(st.bio === "face" ? "lock.faceToggle" : "lock.fingerprintToggle")}
                </Text>
                <Toggle
                  label={t(st.bio === "face" ? "lock.faceToggle" : "lock.fingerprintToggle")}
                  value={st.rec.biometrics}
                  onChange={(on) => void setBio(on)}
                />
              </View>
              {bioError ? (
                <View style={{ marginTop: 12 }}>
                  <Note tone="warning">{bioError}</Note>
                </View>
              ) : null}
            </Box>
          ) : null}
          <View style={{ gap: 8 }}>
            <Button label={t("lock.change")} icon="keypad-outline" variant="secondary" onPress={() => go("current", "change")} />
            <Button label={t("lock.turnOff")} variant="danger" onPress={() => go("current", "off")} />
          </View>
        </>
      ) : (
        <Button label={t("lock.set")} icon="lock-closed" onPress={() => go("new", "set")} />
      )}

      <Note tone="info">{t("lock.howItWorks")}</Note>
    </Screen>
  );
}

const styles = StyleSheet.create({
  icon: { width: 72, height: 72, alignItems: "center", justifyContent: "center" },
  state: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
