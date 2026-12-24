import { View } from "react-native";
import { useLocale, useT } from "../i18n";
import { formatWhen } from "../lib/format";
import { TextButton } from "./kit";
import { Note } from "./ui";

/**
 * A draft brought back when the form opened: when it was typed, what it
 * couldn't keep (photos, marks changed at school since), and Discard.
 */
export function DraftNote({ savedAt, files = 0, skipped = 0, onDiscard }: { savedAt: string; files?: number; skipped?: number; onDiscard: () => void }) {
  const t = useT();
  const locale = useLocale();
  const lines = [
    t("draft.back", { when: formatWhen(savedAt, locale) }),
    files > 0 ? t("draft.files") : null,
    skipped === 1 ? t("draft.skippedOne") : skipped > 1 ? t("draft.skipped", { n: skipped }) : null,
  ].filter(Boolean);
  return (
    <View style={{ gap: 6 }}>
      <Note tone="info">{lines.join(" ")}</Note>
      <View style={{ alignItems: "flex-start", paddingHorizontal: 4 }}>
        <TextButton label={t("draft.discard")} icon="trash-outline" onPress={onDiscard} />
      </View>
    </View>
  );
}
