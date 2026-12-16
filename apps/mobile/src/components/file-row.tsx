import Ionicons from "@expo/vector-icons/Ionicons";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { useT } from "../i18n";
import { font, useTheme } from "../theme";

const KB = 1024;
/** "240 KB", "1.4 MB" */
export const fileSize = (b: number) => (b < KB * KB ? `${Math.max(1, Math.round(b / KB))} KB` : `${(b / KB / KB).toFixed(1)} MB`);

/**
 * One attached file: its kind, name and size. With a link it opens in the
 * phone's viewer; with onRemove (a file chosen but not sent yet) it has a
 * remove button instead.
 */
export function FileRow({
  name,
  contentType,
  size,
  url,
  first,
  onRemove,
}: {
  name: string | null;
  contentType: string;
  size: number;
  url?: string | null;
  first: boolean;
  onRemove?: () => void;
}) {
  const { c, radius } = useTheme();
  const t = useT();
  const image = contentType.startsWith("image/");
  const pdf = contentType === "application/pdf";
  const label = name ?? t("notice.attachments");
  return (
    <Pressable
      accessibilityRole={url ? "link" : undefined}
      accessibilityLabel={url ? `${t("notice.open")} ${label}` : label}
      disabled={!url}
      onPress={() => url && void Linking.openURL(url)}
      style={({ pressed }) => [styles.file, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={[styles.fileIcon, { backgroundColor: pdf ? c.dangerSoft : c.accent, borderRadius: radius.md }]}>
        <Ionicons name={image ? "image-outline" : pdf ? "document-text-outline" : "document-outline"} size={20} color={pdf ? c.danger : c.brand} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={[font.body, { color: c.foreground, fontWeight: "600" }]}>
          {label}
        </Text>
        <Text style={[font.small, { color: c.mutedForeground }]}>{fileSize(size)}</Text>
      </View>
      {onRemove ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t("lesson.removeFile", { name: label })} hitSlop={10} onPress={onRemove}>
          <Ionicons name="close-circle" size={22} color={c.mutedForeground} />
        </Pressable>
      ) : url ? (
        <Ionicons name="open-outline" size={18} color={c.brand} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  file: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  fileIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
