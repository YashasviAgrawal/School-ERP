import Ionicons from "@expo/vector-icons/Ionicons";
import { type MySheets, type SheetItem, fmtMarks, subjectColor } from "@erp/contracts";
import { router } from "expo-router";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Box, Chip, Empty, SectionLabel } from "../../src/components/kit";
import { CopyNote } from "../../src/components/offline";
import { BackButton, Button, Note, Screen } from "../../src/components/ui";
import { useLocale, useT } from "../../src/i18n";
import { shortDay } from "../../src/lib/format";
import { SHEET_STATUS } from "../../src/lib/marks";
import { useSession } from "../../src/lib/session";
import { useFetch } from "../../src/lib/use-fetch";
import { font, useTheme } from "../../src/theme";

type Kind = "enter" | "check" | "upcoming" | "done";

/**
 * A teacher's mark sheets for the year: the papers written and waiting for
 * marks (with any sent back to fix), the sheets to check as class teacher,
 * the papers still to come and the sheets already sent in.
 */
export default function MarksScreen() {
  const t = useT();
  const { c } = useTheme();
  const q = useFetch<MySheets>("/marks/mine", undefined, { keep: true });
  const { can } = useSession();
  const setsTests = can("tests.manage");
  const d = q.data;
  const open = (s: SheetItem) => router.push({ pathname: "/marks/[id]", params: { id: s.id } });
  const total = d ? d.toEnter.length + d.toCheck.length + d.upcoming.length + d.done.length : 0;

  const group = (kind: Kind, title: string, items: SheetItem[]) =>
    items.length > 0 ? (
      <View style={{ gap: 10 }}>
        <SectionLabel>{`${title} · ${items.length}`}</SectionLabel>
        <Box padded={false}>
          {items.map((s, i) => (
            <SheetLine key={s.id} s={s} kind={kind} first={i === 0} onPress={kind === "upcoming" ? undefined : () => open(s)} />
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
          {t("marks.title")}
        </Text>
        <Text style={[font.body, { color: c.mutedForeground }]}>{t("marks.hint")}</Text>
      </View>

      {setsTests ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t("tests.title")}. ${t("tests.homeSet")}`}
          onPress={() => router.push("/tests")}
          style={({ pressed }) => [styles.tests, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.85 : 1 }]}
        >
          <View style={[styles.testsIcon, { backgroundColor: c.accent }]}>
            <Ionicons name="create" size={18} color={c.brand} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[font.body, { color: c.foreground, fontWeight: "700" }]}>{t("tests.title")}</Text>
            <Text style={[font.small, { color: c.mutedForeground }]}>{t("tests.homeSet")}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
        </Pressable>
      ) : null}

      {q.savedAt ? <CopyNote savedAt={q.savedAt} /> : null}
      {q.error && !d ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{q.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
        </View>
      ) : !d ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : total === 0 ? (
        <Box>
          <Empty icon="document-text-outline" title={t("marks.none")} body={t("marks.noneBody")} />
        </Box>
      ) : (
        <>
          {d.toEnter.length === 0 && d.toCheck.length === 0 ? <Note tone="success">{t("marks.allIn")}</Note> : null}
          {group("enter", t("marks.toEnter"), d.toEnter)}
          {group("check", t("marks.toCheck"), d.toCheck)}
          {group("upcoming", t("marks.upcoming"), d.upcoming)}
          {group("done", t("marks.done"), d.done)}
        </>
      )}
    </Screen>
  );
}

function SheetLine({ s, kind, first, onPress }: { s: SheetItem; kind: Kind; first: boolean; onPress?: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const progress = s.entered === 0 ? t("marks.notStarted") : t("marks.entered", { entered: s.entered, strength: s.strength });
  const outOf = t("marks.outOf", { n: fmtMarks(s.maxMarks) });
  const day = shortDay(s.date, locale);
  const name = s.kind === "test" ? t("tests.named", { name: s.exam.name }) : s.exam.name;
  const line = (
    kind === "enter"
      ? [name, day, progress]
      : kind === "upcoming"
        ? [name, t("marks.opens", { date: day })]
        : kind === "check"
          ? [name, day, outOf]
          : [name, day]
  ).join(" · ");
  const back = kind === "enter" && s.returnNote;
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={[
        `${s.section.label} ${s.subject.name}`,
        line,
        kind === "done" ? t(SHEET_STATUS[s.status]) : null,
        back ? t("marks.sentBack", { note: s.returnNote ?? "" }) : null,
      ]
        .filter(Boolean)
        .join(". ")}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
        pressed && { backgroundColor: c.muted },
      ]}
    >
      <View style={[styles.bar, { backgroundColor: subjectColor(s.subject.name) }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>
          {s.section.label}
          <Text style={{ color: c.mutedForeground, fontWeight: "500" }}>{`  ${s.subject.name}`}</Text>
        </Text>
        <Text style={[font.small, { color: c.mutedForeground }]}>{line}</Text>
        {back ? (
          <View style={{ flexDirection: "row", gap: 6, alignItems: "flex-start", marginTop: 2 }}>
            <Ionicons name="arrow-undo" size={13} color={c.warning} style={{ marginTop: 2 }} />
            <Text numberOfLines={2} style={[font.small, { color: c.warning, flex: 1, fontWeight: "600" }]}>
              {t("marks.sentBack", { note: s.returnNote ?? "" })}
            </Text>
          </View>
        ) : null}
      </View>
      {kind === "enter" || kind === "check" ? (
        <View style={[styles.pill, { backgroundColor: c.brandFill, borderRadius: radius.lg }]}>
          <Text style={{ color: c.brandForeground, fontWeight: "700", fontSize: 13 }}>{t(kind === "enter" ? "marks.enter" : "marks.check")}</Text>
        </View>
      ) : kind === "done" ? (
        <Chip
          label={t(SHEET_STATUS[s.status])}
          color={s.status === "published" ? c.success : s.status === "checked" ? c.info : c.mutedForeground}
          icon={s.status === "submitted" ? "time-outline" : "checkmark"}
        />
      ) : (
        <Ionicons name="lock-closed-outline" size={16} color={c.mutedForeground} />
      )}
      {onPress && kind === "done" ? <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 64 },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  pill: { paddingHorizontal: 12, paddingVertical: 6 },
  tests: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderWidth: 1, borderRadius: 16 },
  testsIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
