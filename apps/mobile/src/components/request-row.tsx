import Ionicons from "@expo/vector-icons/Ionicons";
import type { RequestStatus, RequestView } from "@erp/contracts";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { type T, useLocale, useT } from "../i18n";
import { useAgo } from "../i18n/time";
import { shortDay, timeLabel } from "../lib/format";
import { KIND_ICON, KIND_KEY, STATUS_KEY, statusTone } from "../lib/requests";
import { font, useTheme } from "../theme";
import { Chip } from "./kit";

type Colors = ReturnType<typeof useTheme>["c"];

export function toneColor(c: Colors, status: RequestStatus) {
  const tone = statusTone(status);
  return tone === "muted" ? c.mutedForeground : c[tone];
}

export function StatusChip({ status }: { status: RequestStatus }) {
  const t = useT();
  const { c } = useTheme();
  return <Chip label={t(STATUS_KEY[status])} color={toneColor(c, status)} />;
}

/** "Wed, 23 Dec to Thu, 24 Dec" or one day. */
export function rangeWords(t: T, locale: "en" | "hi", from: string, to: string) {
  return from === to ? shortDay(from, locale) : t("req.range", { from: shortDay(from, locale), to: shortDay(to, locale) });
}

export const schoolDaysWords = (t: T, days: number) => (days === 1 ? t("req.oneSchoolDay") : t("req.schoolDays", { n: days }));

/** The line under a request's title: the leave days, the certificate, the meeting time or what the parent wrote. */
export function requestLine(t: T, locale: "en" | "hi", r: RequestView) {
  if (r.kind === "leave" && r.from && r.to) return `${rangeWords(t, locale, r.from, r.to)}${r.days !== null ? ` · ${schoolDaysWords(t, r.days)}` : ""}`;
  if (r.kind === "certificate" && r.certificate) return t(`req.cert.${r.certificate}`);
  if (r.kind === "profile" && r.field) return t(`req.field.${r.field}`);
  if (r.kind === "meeting" && r.meetingAt) return `${shortDay(r.meetingAt.slice(0, 10), locale)}, ${timeLabel(r.meetingAt, locale)}`;
  return r.details;
}

/**
 * One request in a list. A parent sees the kind and where it stands; a
 * teacher or the office also sees whose child it is and how long it has waited.
 */
export function RequestRow({ r, staff, first, onPress }: { r: RequestView; staff: boolean; first: boolean; onPress: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const ago = useAgo();
  const tone = toneColor(c, r.status);
  const title = staff ? `${r.student.name} · ${r.student.section}` : t(KIND_KEY[r.kind]);
  const line = staff ? `${t(KIND_KEY[r.kind])} · ${requestLine(t, locale, r)}` : requestLine(t, locale, r);
  const who = staff ? r.raisedBy : r.handler === "The office" ? t("req.withOffice") : t("req.with", { name: r.handler });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${line}. ${t(STATUS_KEY[r.status])}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
        { backgroundColor: pressed ? c.muted : "transparent" },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: tone + "1f", borderRadius: radius.md }]}>
        <Ionicons name={KIND_ICON[r.kind]} size={19} color={tone} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={styles.top}>
          <Text numberOfLines={1} style={[font.body, { color: c.foreground, fontWeight: "600", flexShrink: 1 }]}>
            {title}
          </Text>
          <StatusChip status={r.status} />
        </View>
        <Text numberOfLines={2} style={[font.small, { color: c.foreground, opacity: 0.85 }]}>
          {line}
        </Text>
        <View style={styles.top}>
          <Text numberOfLines={1} style={[font.small, { color: c.mutedForeground, flexShrink: 1 }]}>
            {`${who} · ${ago(r.updatedAt)}`}
          </Text>
          {!staff && r.issued?.state === "ready" ? <Chip label={t("req.issued.ready")} color={c.success} icon="download-outline" /> : null}
          {staff && r.overdue ? (
            <Chip
              label={t("req.overdue", { n: Math.max(1, Math.floor((Date.now() - Date.parse(r.raisedAt)) / 86_400_000)) })}
              color={c.danger}
              icon="alarm-outline"
            />
          ) : null}
        </View>
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  icon: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
});
