import type { DiaryKind, FileRef } from "@erp/contracts";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocale, useT } from "../i18n";
import { errorMessage } from "../lib/api";
import { shortDay } from "../lib/format";
import { type HomeworkDraft, dueOptions } from "../lib/lessons";
import { type PickedFile, pickFiles } from "../lib/upload";
import { font, useTheme } from "../theme";
import { FileRow } from "./file-row";
import { TextButton } from "./kit";
import { Field } from "./ui";

export const MAX_FILES = 5;

/**
 * The homework form, in a lesson or on its own: what to do, details, the
 * day it is due (the next six school-week days after it is set) and up to
 * five files. Files already sent are kept by id; new ones wait to be
 * uploaded on save.
 */
export function HomeworkFields({
  value,
  onChange,
  setOn,
  kept,
  added,
  onKept,
  onAdded,
  onError,
  readOnly = false,
  kind = "homework",
}: {
  value: HomeworkDraft;
  onChange: (v: HomeworkDraft) => void;
  /** the day it is set: due days are counted from it */
  setOn: string;
  kept: FileRef[];
  added: PickedFile[];
  onKept: (f: FileRef[]) => void;
  onAdded: (f: PickedFile[]) => void;
  onError: (message: string) => void;
  readOnly?: boolean;
  /** classwork and notes have no due day, and their own labels */
  kind?: DiaryKind;
}) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const options = dueOptions(setOn);

  async function addFiles() {
    try {
      const picked = await pickFiles();
      if (picked.length) onAdded([...added, ...picked].slice(0, MAX_FILES - kept.length));
    } catch (e) {
      onError(errorMessage(e));
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <Field
        label={t(kind === "note" ? "diary.noteTitle" : kind === "classwork" ? "diary.classworkTitle" : "lesson.hwTitle")}
        value={value.title}
        onChangeText={(title) => onChange({ ...value, title })}
        placeholder={t(kind === "note" ? "diary.notePlaceholder" : kind === "classwork" ? "diary.classworkPlaceholder" : "lesson.hwTitlePlaceholder")}
        editable={!readOnly}
        maxLength={200}
      />
      <Field
        label={t("lesson.hwDetails")}
        value={value.details}
        onChangeText={(details) => onChange({ ...value, details })}
        editable={!readOnly}
        multiline
        maxLength={2000}
        style={{ minHeight: 60, textAlignVertical: "top" }}
      />
      {kind === "homework" ? (
        <View style={{ gap: 8 }}>
          <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{t("lesson.due")}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {value.dueOn && !options.includes(value.dueOn) ? <DueChip label={shortDay(value.dueOn, locale)} on disabled onPress={() => undefined} /> : null}
            {[...options, null].map((d) => (
              <DueChip
                key={d ?? "none"}
                label={d ? shortDay(d, locale) : t("lesson.noDue")}
                on={value.dueOn === d}
                disabled={readOnly}
                onPress={() => onChange({ ...value, dueOn: d })}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}
      <View style={{ gap: 8 }}>
        <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{t("lesson.files")}</Text>
        {kept.length + added.length > 0 ? (
          <View style={[styles.files, { borderColor: c.border }]}>
            {kept.map((f, i) => (
              <FileRow
                key={f.id}
                name={f.name}
                contentType={f.contentType}
                size={f.size}
                url={readOnly ? f.url : undefined}
                first={i === 0}
                onRemove={readOnly ? undefined : () => onKept(kept.filter((x) => x.id !== f.id))}
              />
            ))}
            {added.map((f, i) => (
              <FileRow
                key={`${f.uri}${i}`}
                name={f.name}
                contentType={f.contentType}
                size={f.size}
                first={kept.length + i === 0}
                onRemove={() => onAdded(added.filter((_, j) => j !== i))}
              />
            ))}
          </View>
        ) : null}
        {!readOnly && kept.length + added.length < MAX_FILES ? <TextButton label={t("lesson.addFile")} icon="attach" onPress={() => void addFiles()} /> : null}
      </View>
    </View>
  );
}

function DueChip({ label, on, disabled, onPress }: { label: string; on: boolean; disabled?: boolean; onPress: () => void }) {
  const { c, radius } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled }}
      aria-checked={on}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.due,
        { borderRadius: radius.lg, borderColor: on ? c.brandFill : c.border, backgroundColor: on ? c.brandFill : c.card, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <Text style={{ color: on ? c.brandForeground : c.foreground, fontWeight: "600", fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  files: { borderWidth: 1, borderRadius: 12, overflow: "hidden" },
  due: { paddingHorizontal: 14, paddingVertical: 9, borderWidth: 1 },
});
