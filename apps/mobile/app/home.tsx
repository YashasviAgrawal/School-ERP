import Ionicons from "@expo/vector-icons/Ionicons";
import { formatPhone, type Me, type MembershipOption } from "@erp/contracts";
import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Offline, Splash } from "../src/components/session-states";
import { Avatar, Button, Note, RolePill, Screen } from "../src/components/ui";
import { api, errorMessage } from "../src/lib/api";
import { firstName, greeting } from "../src/lib/format";
import { homeKind, upcomingFeatures } from "../src/lib/home-features";
import { useSession } from "../src/lib/session";
import { readableOn } from "@erp/ui/tokens";
import { font, useTheme } from "../src/theme";

const HERO: Record<ReturnType<typeof homeKind>, string> = {
  parent: "Everything about your child's school day will be here: attendance, homework, results and fees.",
  student: "Your timetable, homework and results, all in one place.",
  teacher: "Your registers, daily log, homework and marks, from your phone.",
  staff: "Keep up with the school day from your phone. The full tools are in the admin panel.",
};

/** The signed-in home: who you are, where, and what the app will hold for you. */
export default function Home() {
  const { state, me } = useSession();
  if (state.status === "loading") return <Splash />;
  if (state.status === "offline") return <Offline />;
  if (!me) return <Redirect href="/" />;
  return <HomeFor me={me} />;
}

function HomeFor({ me }: { me: Me }) {
  const { c, radius } = useTheme();
  const [switching, setSwitching] = useState(false);
  // the school's own colour, so the common app still feels like their school
  const schoolColor = me.school.color ?? c.brand;
  const onSchool = readableOn(schoolColor);
  const features = upcomingFeatures(me);
  const kind = homeKind(me);

  return (
    <Screen>
      <View style={styles.top}>
        <Pressable
          disabled={me.otherMemberships === 0}
          onPress={() => setSwitching(true)}
          accessibilityRole="button"
          accessibilityLabel={me.otherMemberships > 0 ? `${me.school.name}. Switch school` : me.school.name}
          style={styles.school}
        >
          <View style={[styles.schoolMark, { backgroundColor: schoolColor, borderRadius: radius.md }]}>
            <Ionicons name="school" size={18} color={onSchool} />
          </View>
          <Text numberOfLines={1} style={[font.heading, { color: c.foreground, flexShrink: 1 }]}>
            {me.school.name}
          </Text>
          {me.otherMemberships > 0 ? <Ionicons name="chevron-down" size={16} color={c.mutedForeground} /> : null}
        </Pressable>
        <Avatar name={me.user.name} color={me.role.color} size={38} />
      </View>

      <View style={{ gap: 8 }}>
        <Text style={[font.body, { color: c.mutedForeground }]}>{greeting()},</Text>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
          {firstName(me.user.name)}
        </Text>
        <RolePill name={me.role.name} color={me.role.color} />
      </View>

      <View style={[styles.hero, { backgroundColor: schoolColor, borderRadius: radius["2xl"] }]}>
        <View style={[styles.heroIcon, { backgroundColor: "rgba(255,255,255,0.18)", borderRadius: radius.lg }]}>
          <Ionicons name="sparkles" size={20} color={onSchool} />
        </View>
        <Text style={[font.heading, { color: onSchool }]}>You&apos;re all set</Text>
        <Text style={[font.body, { color: onSchool, opacity: 0.9 }]}>{HERO[kind]}</Text>
      </View>

      {features.length > 0 ? (
        <View style={{ gap: 12 }}>
          <Text style={[font.tiny, { color: c.mutedForeground }]}>Coming to your app</Text>
          <View style={[styles.list, { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl }]}>
            {features.map((f, i) => (
              <View key={f.module} style={[styles.feature, i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border } : null]}>
                <View style={[styles.featureIcon, { backgroundColor: c.accent, borderRadius: radius.md }]}>
                  <Ionicons name={f.icon} size={18} color={c.brand} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{f.title}</Text>
                  <Text style={[font.small, { color: c.mutedForeground }]}>{f.blurb}</Text>
                </View>
                <View style={[styles.soon, { backgroundColor: c.muted }]}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: c.mutedForeground }}>Soon</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <Account me={me} onSwitch={() => setSwitching(true)} />

      <SwitchSchool open={switching} onClose={() => setSwitching(false)} />
    </Screen>
  );
}

function Account({ me, onSwitch }: { me: Me; onSwitch: () => void }) {
  const { c, radius } = useTheme();
  const { signOut, signOutEverywhere } = useSession();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"out" | "everywhere" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const contact = [me.user.phone ? `+91 ${formatPhone(me.user.phone)}` : null, me.user.email].filter((v): v is string => Boolean(v));

  async function run(kind: "out" | "everywhere") {
    setBusy(kind);
    setError(null);
    try {
      await (kind === "out" ? signOut() : signOutEverywhere());
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <Text style={[font.tiny, { color: c.mutedForeground }]}>Your account</Text>
      <View style={[styles.account, { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl }]}>
        <View style={styles.row}>
          <Avatar name={me.user.name} color={me.role.color} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[font.heading, { color: c.foreground }]}>{me.user.name}</Text>
            {contact.map((line) => (
              <Text key={line} style={[font.small, { color: c.mutedForeground }]}>
                {line}
              </Text>
            ))}
          </View>
        </View>

        {me.otherMemberships > 0 ? (
          <Button label={`Switch school (${me.otherMemberships + 1})`} icon="swap-horizontal" variant="secondary" onPress={onSwitch} />
        ) : null}

        {error ? <Note tone="danger">{error}</Note> : null}

        {confirming ? (
          <View style={{ gap: 10 }}>
            <Note tone="warning">This signs you out on every phone and computer, including this one.</Note>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Button label="Cancel" variant="secondary" onPress={() => setConfirming(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label="Sign out all" variant="danger" busy={busy === "everywhere"} onPress={() => void run("everywhere")} />
              </View>
            </View>
          </View>
        ) : (
          <View style={{ gap: 4 }}>
            <Button label="Sign out" icon="log-out-outline" variant="secondary" busy={busy === "out"} onPress={() => void run("out")} />
            <Button label="Sign out on every device" variant="ghost" onPress={() => setConfirming(true)} />
          </View>
        )}
      </View>
    </View>
  );
}

/** The person's other schools and roles. Switching starts a new session there. */
function SwitchSchool({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { c, radius } = useTheme();
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" style={styles.scrim} onPress={onClose} />
      <SafeAreaView
        edges={["bottom"]}
        style={[styles.sheet, { backgroundColor: c.background, borderTopLeftRadius: radius["2xl"], borderTopRightRadius: radius["2xl"] }]}
      >
        <View style={[styles.grabber, { backgroundColor: c.border }]} />
        <Text accessibilityRole="header" style={[font.heading, { color: c.foreground, fontSize: 20 }]}>
          Switch school
        </Text>
        {open ? <Choices onDone={onClose} /> : null}
      </SafeAreaView>
    </Modal>
  );
}

function Choices({ onDone }: { onDone: () => void }) {
  const { c, radius } = useTheme();
  const { switchTo } = useSession();
  const [list, setList] = useState<MembershipOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // the sheet mounts this list fresh each time it opens
  useEffect(() => {
    let stale = false;
    api.get<MembershipOption[]>("/auth/memberships", { query: { surface: "app" } }).then(
      (l) => !stale && setList(l),
      (e: unknown) => !stale && setError(errorMessage(e)),
    );
    return () => {
      stale = true;
    };
  }, []);

  async function pick(m: MembershipOption) {
    if (m.current) return onDone();
    setBusy(m.membershipId);
    setError(null);
    try {
      await switchTo(m.membershipId);
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  if (error && !list) return <Note tone="danger">{error}</Note>;
  if (!list) return <ActivityIndicator color={c.brand} style={{ padding: 24 }} />;
  return (
    <View style={{ gap: 10 }}>
      {error ? <Note tone="danger">{error}</Note> : null}
      {list.map((m) => (
        <Pressable
          key={m.membershipId}
          disabled={busy !== null}
          onPress={() => void pick(m)}
          accessibilityRole="button"
          accessibilityState={{ selected: m.current }}
          accessibilityLabel={`${m.school.name}, ${m.role.name}${m.current ? ", current" : ""}`}
          style={({ pressed }) => [
            styles.choice,
            {
              backgroundColor: c.card,
              borderColor: m.current ? c.brand : c.border,
              borderWidth: m.current ? 2 : 1,
              borderRadius: radius.xl,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Avatar name={m.school.name} color={m.school.color ?? c.brand} size={40} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{m.school.name}</Text>
            <RolePill name={m.role.name} color={m.role.color} />
          </View>
          {busy === m.membershipId ? (
            <ActivityIndicator color={c.brand} />
          ) : m.current ? (
            <Ionicons name="checkmark-circle" size={22} color={c.brand} />
          ) : (
            <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
          )}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  school: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1, minHeight: 44 },
  schoolMark: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  hero: { padding: 20, gap: 8 },
  heroIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  list: { borderWidth: 1, overflow: "hidden" },
  feature: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  featureIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  soon: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  account: { borderWidth: 1, padding: 16, gap: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: { padding: 20, gap: 16, maxWidth: 560, width: "100%", alignSelf: "center" },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: "center" },
  choice: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
});
