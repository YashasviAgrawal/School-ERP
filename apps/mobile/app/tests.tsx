import Ionicons from "@expo/vector-icons/Ionicons";
import { type ClassTestList, type ClassTestView, fmtMarks, subjectColor } from "@erp/contracts";
import { router } from "expo-router";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Box, Chip, Empty, SectionLabel } from "../src/components/kit";
import { BackButton, Button, Note, Screen } from "../src/components/ui";
import { type Key, useLocale, useT } from "../src/i18n";
import { dayParts } from "../src/lib/format";
import { TEST_RELEASE, countdown } from "../src/lib/marks";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

type Group = "upcoming" | "marks" | "published";

/**
 * A teacher's class tests: the ones coming up (tap to change one), the ones
 * written and waiting for marks (tap to enter them), and the ones with marks
 * out. A test is set from here for a section and subject the teacher teaches.
 */
export default function TestsScreen() {
  const t = useT();
  const { c } = useTheme();
  const q = useFetch<ClassTestList>("/tests", { limit: 100 });
  const d = q.data;
  const today = d?.today ?? "";
  const items = d?.items ?? [];
  const groups: Record<Group, ClassTestView[]> = {
    upcoming: items.filter((x) => x.sheet.status !== "published" && x.date > today).sort((a, b) => a.date.localeCompare(b.date)),
    marks: items.filter((x) => x.sheet.status !== "published" && x.date <= today),
    published: items.filter((x) => x.sheet.status === "published").slice(0, 12),
  };

  const group = (key: Group, title: Key) =>
    groups[key].length > 0 ? (
      <View style={{ gap: 10 }}>
        <SectionLabel>{`${t(title)} · ${d?.counts[key] ?? groups[key].length}`}</SectionLabel>
        <Box padded={false}>
          {groups[key].map((x, i) => (
            <TestLine key={x.id} x={x} group={key} today={today} first={i === 0} />
          ))}
        </Box>
      </View>
    ) : null;

  return (
    <Screen>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      <View style={{ gap: 4 }}>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
          {t("tests.title")}
        </Text>
        <Text style={[font.body, { color: c.mutedForeground }]}>{t("tests.hint")}</Text>
      </View>

      {q.error && !d ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{q.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
        </View>
      ) : !d ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : (
        <>
          {d.canCreate ? <Button label={t("tests.new")} icon="add" onPress={() => router.push("/test-new")} /> : null}
          <Text style={[font.small, { color: c.mutedForeground }]}>{t(TEST_RELEASE[d.results])}</Text>
          {items.length === 0 ? (
            <Box>
              <Empty icon="create-outline" title={t("tests.none")} body={d.canCreate ? t("tests.noneBody") : undefined} />
            </Box>
          ) : (
            <>
              {group("marks", "tests.forMarks")}
              {group("upcoming", "tests.comingUp")}
              {group("published", "tests.out")}
            </>
          )}
        </>
      )}
    </Screen>
  );
}

/** One test: its day, section and subject, name and marks, and where its marks are. */
function TestLine({ x, group, today, first }: { x: ClassTestView; group: Group; today: string; first: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const tile = dayParts(x.date, locale);
  const when = countdown(x.date, today);
  const outOf = t("marks.outOf", { n: fmtMarks(x.maxMarks) });
  const status =
    group === "upcoming"
      ? t(when.key, { n: when.n })
      : group === "marks"
        ? t("tests.marksIn", { entered: x.sheet.entered, strength: x.sheet.strength })
        : x.sheet.average != null && x.sheet.highest != null
          ? t("tests.avg", { avg: fmtMarks(x.sheet.average), high: fmtMarks(x.sheet.highest) })
          : t("tests.out");
  // a test to come opens its form; a written one opens its marks
  const onPress =
    group === "upcoming"
      ? x.can.edit
        ? () => router.push({ pathname: "/test-new", params: { id: x.id } })
        : undefined
      : () => router.push({ pathname: "/marks/[id]", params: { id: x.sheet.id } });
  const progress = x.sheet.strength ? Math.min(1, x.sheet.entered / x.sheet.strength) : 0;
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={[`${x.section.label} ${x.subject.name}`, x.name, tile.weekday, `${tile.day} ${tile.month}`, outOf, status].join(". ")}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
        pressed && { backgroundColor: c.muted },
      ]}
    >
      <View style={[styles.tile, { borderColor: c.border, backgroundColor: c.card, borderRadius: radius.md }]}>
        <Text style={{ color: c.foreground, fontSize: 17, fontWeight: "800", lineHeight: 20 }}>{tile.day}</Text>
        <Text style={{ color: c.mutedForeground, fontSize: 10.5, fontWeight: "700", textTransform: "uppercase" }}>{tile.month}</Text>
      </View>
      <View style={[styles.bar, { backgroundColor: subjectColor(x.subject.name) }]} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>
          {x.section.label}
          <Text style={{ color: c.mutedForeground, fontWeight: "500" }}>{`  ${x.subject.name}`}</Text>
        </Text>
        <Text style={[font.small, { color: c.mutedForeground }]}>{[x.name, outOf].join(" · ")}</Text>
        {group === "marks" ? (
          <View style={{ gap: 4, marginTop: 2 }}>
            <View style={[styles.track, { backgroundColor: c.muted }]}>
              <View style={[styles.fill, { width: `${progress * 100}%`, backgroundColor: progress === 1 ? c.success : c.brand }]} />
            </View>
            <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{status}</Text>
          </View>
        ) : (
          <View style={styles.chips}>
            {group === "upcoming" ? (
              <Chip label={status} color={when.n <= 1 ? c.brand : c.mutedForeground} solid={when.n === 0} icon="time-outline" />
            ) : (
              <>
                <Chip label={t("tests.out")} color={c.success} icon="checkmark" />
                <Text style={[font.small, { color: c.mutedForeground, fontSize: 12, flexShrink: 1 }]}>{status}</Text>
              </>
            )}
          </View>
        )}
      </View>
      {group === "marks" ? (
        <View style={[styles.pill, { backgroundColor: c.brandFill, borderRadius: radius.lg }]}>
          <Text style={{ color: c.brandForeground, fontWeight: "700", fontSize: 13 }}>{t("tests.enterMarks")}</Text>
        </View>
      ) : onPress ? (
        <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 68 },
  tile: { width: 44, height: 46, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  pill: { paddingHorizontal: 12, paddingVertical: 6 },
  chips: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 3 },
  track: { height: 5, borderRadius: 3, overflow: "hidden" },
  fill: { height: 5, borderRadius: 3 },
});
