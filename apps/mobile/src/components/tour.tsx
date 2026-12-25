import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useT } from "../i18n";
import { homeKind, type HomeKind } from "../lib/home-features";
import { useSession } from "../lib/session";
import { tour } from "../lib/tour";
import { TOUR, helpFor, type HelpTopic } from "../lib/tour-core";
import { font, useTheme } from "../theme";
import { Button } from "./ui";

/**
 * The three-screen tour on first launch: what Home holds, where the next most
 * used things are, and how to reach the school. Skip or finish, and it doesn't
 * come back for this kind of person on this phone (More can show it again).
 */
export function Tour({ kind }: { kind: HomeKind }) {
  const { c, radius } = useTheme();
  const t = useT();
  const steps = TOUR[kind];
  const [at, setAt] = useState(0);
  const step = steps[at]!;
  const last = at === steps.length - 1;
  const finish = () => void tour.done(kind);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <View style={styles.top}>
        <View style={styles.dots} accessibilityLabel={t("tour.stepOf", { n: at + 1, total: steps.length })}>
          {steps.map((s, i) => (
            <View key={s.title} style={[styles.dot, { backgroundColor: i === at ? c.brand : c.border, width: i === at ? 22 : 8 }]} />
          ))}
        </View>
        {last ? null : (
          <Pressable accessibilityRole="button" onPress={finish} hitSlop={10} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
            <Text style={[font.body, { color: c.mutedForeground, fontWeight: "600" }]}>{t("tour.skip")}</Text>
          </Pressable>
        )}
      </View>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={[styles.halo, { backgroundColor: c.accent, borderRadius: 999 }]}>
          <View style={[styles.tile, { backgroundColor: c.card, borderRadius: radius["2xl"], borderColor: c.border }]}>
            <Ionicons name={step.icon} size={44} color={c.brand} />
          </View>
        </View>
        <View style={{ gap: 10 }}>
          <Text accessibilityRole="header" style={[font.title, { color: c.foreground, textAlign: "center", fontSize: 26 }]}>
            {t(step.title)}
          </Text>
          <Text style={[font.body, { color: c.mutedForeground, textAlign: "center" }]}>{t(step.body)}</Text>
        </View>
        <View style={[styles.points, { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl }]}>
          {step.points.map((p) => (
            <View key={p.text} style={styles.point}>
              <View style={[styles.pointIcon, { backgroundColor: c.accent, borderRadius: radius.lg }]}>
                <Ionicons name={p.icon} size={18} color={c.brand} />
              </View>
              <Text style={[font.body, { color: c.foreground, flex: 1 }]}>{t(p.text)}</Text>
            </View>
          ))}
        </View>
        <View style={{ gap: 10, marginTop: "auto" }}>
          <Button
            label={last ? t("tour.start") : t("tour.next")}
            icon={last ? "checkmark" : "arrow-forward"}
            onPress={() => (last ? finish() : setAt(at + 1))}
          />
          {at > 0 ? (
            <Button label={t("common.back")} variant="ghost" onPress={() => setAt(at - 1)} />
          ) : (
            <Text style={[font.small, { color: c.mutedForeground, textAlign: "center" }]}>{t("tour.stepOf", { n: at + 1, total: steps.length })}</Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * The round "?" beside a screen's title: a short sheet on how the screen
 * works, for the kind of person looking. Nothing shows where there is no help
 * for them.
 */
export function HelpButton({ topic }: { topic: HelpTopic }) {
  const { c } = useTheme();
  const t = useT();
  const { me } = useSession();
  const [open, setOpen] = useState(false);
  const steps = me ? helpFor(topic, homeKind(me)) : null;
  if (!steps) return null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("help.open")}
        onPress={() => setOpen(true)}
        hitSlop={6}
        style={({ pressed }) => [styles.help, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.7 : 1 }]}
      >
        <Ionicons name="help" size={21} color={c.foreground} />
      </Pressable>
      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityLabel={t("common.close")} style={styles.scrim} onPress={() => setOpen(false)} />
        <HelpSheet steps={steps.map((k) => t(k))} onClose={() => setOpen(false)} />
      </Modal>
    </>
  );
}

function HelpSheet({ steps, onClose }: { steps: string[]; onClose: () => void }) {
  const { c, radius } = useTheme();
  const t = useT();
  return (
    <SafeAreaView
      edges={["bottom"]}
      accessibilityViewIsModal
      style={[styles.sheet, { backgroundColor: c.background, borderTopLeftRadius: radius["2xl"], borderTopRightRadius: radius["2xl"] }]}
    >
      <View style={[styles.grabber, { backgroundColor: c.border }]} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={[styles.pointIcon, { backgroundColor: c.accent, borderRadius: radius.lg }]}>
          <Ionicons name="bulb-outline" size={18} color={c.brand} />
        </View>
        <Text accessibilityRole="header" style={[font.heading, { color: c.foreground, fontSize: 20, flex: 1 }]}>
          {t("help.title")}
        </Text>
      </View>
      <View style={{ gap: 14 }}>
        {steps.map((s, i) => (
          <View key={s} style={styles.point}>
            <View style={[styles.num, { backgroundColor: c.brand }]}>
              <Text style={{ color: c.brandForeground, fontWeight: "800", fontSize: 13 }}>{i + 1}</Text>
            </View>
            <Text style={[font.body, { color: c.foreground, flex: 1 }]}>{s}</Text>
          </View>
        ))}
      </View>
      <Button label={t("help.gotIt")} onPress={onClose} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24, paddingTop: 16, minHeight: 44 },
  dots: { flexDirection: "row", gap: 6, alignItems: "center" },
  dot: { height: 8, borderRadius: 4 },
  page: { flexGrow: 1, padding: 24, paddingTop: 20, gap: 24, maxWidth: 480, width: "100%", alignSelf: "center" },
  halo: { width: 152, height: 152, alignItems: "center", justifyContent: "center", alignSelf: "center" },
  tile: { width: 96, height: 96, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  points: { borderWidth: 1, padding: 16, gap: 14 },
  point: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  pointIcon: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  num: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", marginTop: 1 },
  help: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: { padding: 20, paddingTop: 10, gap: 18, maxWidth: 560, width: "100%", alignSelf: "center" },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: "center", marginBottom: 2 },
});
