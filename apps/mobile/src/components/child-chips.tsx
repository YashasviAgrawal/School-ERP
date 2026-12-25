import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useT } from "../i18n";
import { type useChildren, pickChild } from "../lib/children";
import { firstName } from "../lib/format";
import { font, useTheme } from "../theme";
import { Avatar } from "./ui";

/**
 * The design's child bar on a family tab (Diary, Results): one chip per
 * child, the picked one dark. Picking here picks on Home too. Nothing for a
 * single child or a student.
 */
export function ChildChips({ kids }: { kids: ReturnType<typeof useChildren> }) {
  const { c } = useTheme();
  const t = useT();
  const { list, picked } = kids;
  if (!list || list.length < 2 || !picked) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityRole="tablist">
      {list.map((k) => {
        const on = k.id === picked.id;
        return (
          <Pressable
            key={k.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={k.name}
            onPress={() => pickChild(k.id)}
            style={[styles.chip, { backgroundColor: on ? c.foreground : c.card, borderColor: on ? c.foreground : c.border }]}
          >
            <Avatar name={k.name} color={on ? c.brand : c.mutedForeground} size={24} />
            <Text style={[font.small, { fontWeight: "600", color: on ? c.background : c.foreground }]}>{firstName(k.name)}</Text>
            {k.left ? (
              <View style={[styles.tag, { backgroundColor: on ? "rgba(255,255,255,0.18)" : c.muted }]}>
                <Text style={{ fontSize: 11, fontWeight: "600", color: on ? c.background : c.mutedForeground }}>{t("left.tag")}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 4, paddingRight: 12, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  tag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
});
