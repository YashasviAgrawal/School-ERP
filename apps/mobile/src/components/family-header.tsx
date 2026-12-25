import Ionicons from "@expo/vector-icons/Ionicons";
import type { MyChild } from "@erp/contracts";
import { router } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useT } from "../i18n";
import { pickChild, useChildren } from "../lib/children";
import { firstName } from "../lib/format";
import { useSession } from "../lib/session";
import { font, useTheme } from "../theme";
import { SwitchSchool } from "./switch-school";
import { Avatar, Note } from "./ui";

/**
 * The child a family tab shows. A link that names a child (an alert, a Home
 * card) picks that child once, and the link's name is then dropped, so the
 * switcher decides from there on and the same alert tapped again still
 * lands on its child. A student sees themselves.
 */
export function useShownChild(linked?: string) {
  const { me } = useSession();
  const kids = useChildren(me?.membershipId ?? null);
  const listed = Boolean(linked && kids.list?.some((k) => k.id === linked));
  useEffect(() => {
    if (!listed || !linked) return;
    pickChild(linked);
    router.setParams({ studentId: undefined });
  }, [listed, linked]);
  const child = (listed ? kids.list?.find((k) => k.id === linked) : kids.picked) ?? null;
  // the studentId to ask the server for: a parent names the child, a student is themselves
  const parent = me?.role.audience === "parent";
  const studentId = parent ? child?.id : undefined;
  // a parent's screen waits for the child to be known (and for the list, when a link names one),
  // so it never shows another child's day first
  const ready = Boolean(me) && !(linked && !kids.list) && (!parent || Boolean(child));
  return { kids, child, studentId, ready };
}

/** A parent with no child linked yet: what a family tab says in place of the child's day. */
export function NoChild({ kids }: { kids: ReturnType<typeof useChildren> }) {
  const t = useT();
  if (kids.error && !kids.list)
    return (
      <Pressable accessibilityRole="button" onPress={kids.retry}>
        <Note tone="danger">{t("common.tryAgain")}</Note>
      </Pressable>
    );
  if (!kids.list || kids.list.length) return null;
  return <Note tone="info">{t("home.hero.parent")}</Note>;
}

/** "6 A, St. Anthony's Public School", or where the child is this year. */
function childLine(t: ReturnType<typeof useT>, k: MyChild, school: string) {
  const where = k.left
    ? k.classLabel
      ? t("left.class", { class: k.classLabel })
      : t("left.tag")
    : k.classLabel
      ? k.classLabel
      : k.joining
        ? t("home.joins", { class: k.joining.classLabel, year: k.joining.year })
        : t("home.noClass");
  return `${where}, ${school}`;
}

/**
 * The top of every family screen: the child's initials, name, class and
 * school, and with more than one child the switcher, each as "Aarav, 6 A".
 * Picking a child here picks it on every family screen. With other schools
 * on the account, the school's name opens the school switcher.
 */
export function FamilyHeader({ kids, child, right }: { kids: ReturnType<typeof useChildren>; child: MyChild | null; right?: ReactNode }) {
  const { c } = useTheme();
  const t = useT();
  const { me } = useSession();
  const [switching, setSwitching] = useState(false);
  if (!me) return null;
  const school = me.school.name;
  const name = child?.name ?? me.user.name;
  const line = child ? childLine(t, child, school) : school;
  const canSwitch = me.otherMemberships > 0;
  const list = kids.list ?? [];

  return (
    <View style={{ gap: 12 }}>
      <View style={styles.top}>
        <Avatar name={name} color={c.brandSoft} size={46} />
        <View style={{ flex: 1, gap: 1 }}>
          <Text accessibilityRole="header" numberOfLines={1} style={[font.display, { color: c.foreground }]}>
            {name}
          </Text>
          <Pressable
            disabled={!canSwitch}
            onPress={() => setSwitching(true)}
            accessibilityRole={canSwitch ? "button" : "text"}
            accessibilityLabel={canSwitch ? `${line}. ${t("home.switchSchool")}` : line}
            hitSlop={6}
            style={styles.line}
          >
            <Text numberOfLines={1} style={[font.small, { color: c.mutedForeground, flexShrink: 1 }]}>
              {line}
            </Text>
            {canSwitch ? <Ionicons name="chevron-down" size={14} color={c.mutedForeground} /> : null}
          </Pressable>
        </View>
        {right}
      </View>

      {list.length > 1 && child ? <ChildSwitcher list={list} picked={child.id} /> : null}
      <SwitchSchool open={switching} onClose={() => setSwitching(false)} />
    </View>
  );
}

/** One pill per child on a white track, the picked one filled; it scrolls past three children. */
function ChildSwitcher({ list, picked }: { list: MyChild[]; picked: string }) {
  const { c, radius } = useTheme();
  const t = useT();
  const few = list.length <= 3;
  const pills = list.map((k) => {
    const on = k.id === picked;
    const label = [firstName(k.name), k.classLabel].filter(Boolean).join(", ");
    return (
      <Pressable
        key={k.id}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
        aria-selected={on}
        accessibilityLabel={k.left ? `${k.name}. ${t("left.tag")}` : k.name}
        onPress={() => pickChild(k.id)}
        style={({ pressed }) => [
          styles.pill,
          few && { flex: 1 },
          { borderRadius: radius.full, backgroundColor: on ? c.brandFill : "transparent", opacity: pressed && !on ? 0.7 : 1 },
        ]}
      >
        <Text numberOfLines={1} style={[font.small, { fontWeight: "600", color: on ? c.brandForeground : c.foreground }]}>
          {label}
        </Text>
        {k.left ? <Text style={[font.small, { fontSize: 11, color: on ? c.brandForeground : c.mutedForeground }]}>{t("left.tag")}</Text> : null}
      </Pressable>
    );
  });
  return (
    <View accessibilityRole="tablist" style={[styles.track, { backgroundColor: c.card, borderRadius: radius.full }]}>
      {few ? (
        pills
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 4 }}>
          {pills}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  line: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", maxWidth: "100%" },
  track: { flexDirection: "row", padding: 4, gap: 4 },
  pill: { minHeight: 40, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 },
});
