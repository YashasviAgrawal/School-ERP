import Ionicons from "@expo/vector-icons/Ionicons";
import {
  NOTICE_TAGS,
  type AudiencePreview,
  type NoticeAudienceInput,
  type NoticeDetail,
  type NoticeOptions,
  type NoticeTag,
  type NoticeTo,
} from "@erp/contracts";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { DraftNote } from "../../src/components/draft";
import { Box, Header, SectionLabel, TAG_COLOR, Toggle as OnOff } from "../../src/components/kit";
import { BackButton, Button, Field, Note, Screen, Segmented } from "../../src/components/ui";
import { useT, type Key } from "../../src/i18n";
import { api, errorMessage } from "../../src/lib/api";
import { useDraft } from "../../src/lib/drafts";
import { useSession } from "../../src/lib/session";
import { font, useTheme } from "../../src/theme";

/** What a notice's draft keeps. */
type NoticeDraft = {
  to: NoticeTo[];
  pick: "all" | "pick";
  sectionIds: string[];
  title: string;
  body: string;
  tag: NoticeTag;
  urgent: boolean;
  needsAck: boolean;
};

const TO_KEY: Record<NoticeTo, Key> = { parents: "write.parents", students: "write.students", staff: "write.staff" };

/**
 * A short notice from the phone: a teacher to the parents (or students) of
 * their own sections, the principal to anyone. Attachments, scheduling and
 * staff roles stay in the admin panel. What is typed is kept on the phone
 * as a draft until it is sent.
 */
export default function WriteNotice() {
  const { c } = useTheme();
  const t = useT();
  const { me } = useSession();
  const [options, setOptions] = useState<NoticeOptions | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let stale = false;
    api.get<NoticeOptions>("/notices/options").then(
      (o) => !stale && setOptions(o),
      (e: unknown) => !stale && setLoadError(errorMessage(e)),
    );
    return () => {
      stale = true;
    };
  }, [tries]);

  const allowed = Boolean(me && (me.permissions["notices.send_own"] || me.permissions["notices.send_school"]));

  return (
    <Screen>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      <Header title={t("write.title")} />
      {!allowed ? null : loadError && !options ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{loadError}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => setTries((x) => x + 1)} />
        </View>
      ) : !options ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : options.scope === "own" && options.classes.length === 0 ? (
        <Note tone="info">{t("write.noClasses")}</Note>
      ) : (
        <Compose options={options} />
      )}
    </Screen>
  );
}

function Compose({ options }: { options: NoticeOptions }) {
  const { c, radius } = useTheme();
  const t = useT();
  const own = options.scope === "own";
  const [to, setTo] = useState<NoticeTo[]>(["parents"]);
  const [pick, setPick] = useState<"all" | "pick">("all");
  const [sectionIds, setSectionIds] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tag, setTag] = useState<NoticeTag>("general");
  const [urgent, setUrgent] = useState(false);
  const [needsAck, setNeedsAck] = useState(false);
  const [preview, setPreview] = useState<AudiencePreview | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  // the draft on the phone, with only the people and sections this person may still write to
  const drafted = useDraft<NoticeDraft>("notice");
  const [took, setTook] = useState(false);
  const [back, setBack] = useState<{ savedAt: string; json: string } | null>(null);
  if (drafted.ready && !took) {
    setTook(true);
    const x = drafted.found?.data;
    if (x) {
      const sections = new Set(options.classes.flatMap((cl) => cl.sections.map((sec) => sec.id)));
      setTo(x.to.filter((k) => options.to.includes(k)));
      setPick(x.pick);
      setSectionIds(x.sectionIds.filter((id) => sections.has(id)));
      setTitle(x.title);
      setBody(x.body);
      setTag(x.tag);
      setUrgent(x.urgent);
      setNeedsAck(x.needsAck);
      setBack({ savedAt: drafted.found!.savedAt, json: JSON.stringify(x) });
    }
  }
  const typed = Boolean(title.trim() || body.trim());
  const keepDraft = drafted.save;
  useEffect(() => {
    if (!took) return;
    const data: NoticeDraft | null = typed ? { to, pick, sectionIds, title, body, tag, urgent, needsAck } : null;
    if (data && back && JSON.stringify(data) === back.json) return;
    keepDraft(data);
  }, [took, typed, to, pick, sectionIds, title, body, tag, urgent, needsAck, back, keepDraft]);

  function discard() {
    drafted.drop();
    setBack(null);
    setTo(["parents"]);
    setPick("all");
    setSectionIds([]);
    setTitle("");
    setBody("");
    setTag("general");
    setUrgent(false);
    setNeedsAck(false);
    setTried(false);
    setConfirming(false);
  }

  const audience = useMemo<NoticeAudienceInput>(
    () => ({ to, classIds: [], sectionIds: pick === "pick" ? sectionIds : [], roleIds: [] }),
    [to, pick, sectionIds],
  );
  const audienceOk = to.length > 0 && (pick === "all" || sectionIds.length > 0);
  const titleOk = title.trim().length >= 3;
  const bodyOk = body.trim().length > 0;

  // how many people it reaches, a moment after the audience changes
  useEffect(() => {
    if (!audienceOk) return;
    let stale = false;
    const timer = setTimeout(() => {
      api.post<AudiencePreview>("/notices/preview", audience).then(
        (p) => !stale && setPreview(p),
        () => !stale && setPreview(null),
      );
    }, 350);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [audience, audienceOk]);

  function toggleTo(k: NoticeTo) {
    setConfirming(false);
    setTo((list) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]));
  }

  function toggleSection(id: string) {
    setConfirming(false);
    setSectionIds((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  }

  function review() {
    setTried(true);
    setError(null);
    if (audienceOk && titleOk && bodyOk) setConfirming(true);
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const draft = await api.post<NoticeDetail>("/notices", { title, body, tag, urgent, needsAck, audience, attachments: [] });
      const sent = await api.post<NoticeDetail>(`/notices/${draft.id}/send`, {});
      drafted.drop();
      router.replace({ pathname: "/sent/[id]", params: { id: sent.id, fresh: "1" } });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      setConfirming(false);
    }
  }

  const reach = preview && audienceOk ? (preview.total === 1 ? t("write.reachOne") : t("write.reach", { n: preview.total })) : null;

  return (
    <>
      {back ? <DraftNote savedAt={back.savedAt} onDiscard={discard} /> : null}
      <View style={{ gap: 10 }}>
        <SectionLabel>{t("write.to")}</SectionLabel>
        <View style={styles.wrap}>
          {options.to.map((k) => (
            <Toggle key={k} label={t(TO_KEY[k])} on={to.includes(k)} onPress={() => toggleTo(k)} />
          ))}
        </View>
        {tried && to.length === 0 ? <Text style={[font.small, { color: c.danger }]}>{t("write.needTo")}</Text> : null}
      </View>

      {to.some((k) => k !== "staff") ? (
        <View style={{ gap: 10 }}>
          <SectionLabel>{t("write.classes")}</SectionLabel>
          <Segmented<"all" | "pick">
            value={pick}
            onChange={(v) => {
              setConfirming(false);
              setPick(v);
            }}
            options={[
              { value: "all", label: own ? t("write.allMine") : t("write.wholeSchool") },
              { value: "pick", label: t("write.pick") },
            ]}
          />
          {pick === "pick" ? (
            <Box style={{ gap: 14 }}>
              {options.classes.map((cl) => (
                <View key={cl.id} style={{ gap: 8 }}>
                  <Text style={[font.small, { color: c.mutedForeground, fontWeight: "600" }]}>{cl.name}</Text>
                  <View style={styles.wrap}>
                    {cl.sections.map((s) => (
                      <Toggle key={s.id} label={s.label} on={sectionIds.includes(s.id)} onPress={() => toggleSection(s.id)} small />
                    ))}
                  </View>
                </View>
              ))}
              {tried && sectionIds.length === 0 ? <Text style={[font.small, { color: c.danger }]}>{t("write.pickOne")}</Text> : null}
            </Box>
          ) : null}
        </View>
      ) : null}

      {reach ? (
        <View style={[styles.reach, { backgroundColor: c.accent, borderRadius: radius.lg }]}>
          <Ionicons name="people" size={18} color={c.brand} />
          <View style={{ flex: 1 }}>
            <Text style={[font.body, { color: c.foreground, fontWeight: "700" }]}>{reach}</Text>
            {preview && preview.withoutApp > 0 ? (
              <Text style={[font.small, { color: c.mutedForeground }]}>{t("write.noApp", { n: preview.withoutApp })}</Text>
            ) : null}
          </View>
        </View>
      ) : null}

      <Field
        label={t("write.titleLabel")}
        placeholder={t("write.titlePlaceholder")}
        value={title}
        onChangeText={(v) => {
          setConfirming(false);
          setTitle(v);
        }}
        maxLength={150}
        error={tried && !titleOk ? t("write.needTitle") : null}
      />
      <Field
        label={t("write.bodyLabel")}
        placeholder={t("write.bodyPlaceholder")}
        value={body}
        onChangeText={(v) => {
          setConfirming(false);
          setBody(v);
        }}
        multiline
        maxLength={5000}
        textAlignVertical="top"
        style={{ minHeight: 140 }}
        error={tried && !bodyOk ? t("write.needBody") : null}
      />

      <View style={{ gap: 10 }}>
        <SectionLabel>{t("write.kind")}</SectionLabel>
        <View style={styles.wrap} accessibilityRole="radiogroup">
          {(Object.keys(NOTICE_TAGS) as NoticeTag[]).map((k) => (
            <Toggle key={k} label={t(`tag.${k}`)} on={tag === k} onPress={() => setTag(k)} color={TAG_COLOR[k]} radio small />
          ))}
        </View>
      </View>

      <Box padded={false}>
        <SwitchRow label={t("write.urgent")} hint={t("write.urgentHint")} value={urgent} onChange={setUrgent} tint={c.danger} />
        <SwitchRow label={t("write.ack")} hint={t("write.ackHint")} value={needsAck} onChange={setNeedsAck} divider />
      </Box>

      {error ? <Note tone="danger">{error}</Note> : null}

      {confirming ? (
        <View style={[styles.confirm, { backgroundColor: c.card, borderColor: c.brand, borderRadius: radius.xl }]}>
          <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{reach ? `${t("write.confirm")} ${reach}.` : t("write.confirm")}</Text>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Button label={t("common.cancel")} variant="secondary" onPress={() => setConfirming(false)} disabled={busy} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={t("write.send")} icon="paper-plane" busy={busy} onPress={() => void send()} />
            </View>
          </View>
        </View>
      ) : (
        <View style={{ gap: 6 }}>
          <Button label={t("write.review")} icon="paper-plane-outline" onPress={review} />
          {typed ? <Text style={[font.small, { color: c.mutedForeground, textAlign: "center" }]}>{t("draft.kept")}</Text> : null}
        </View>
      )}
    </>
  );
}

function Toggle({
  label,
  on,
  onPress,
  color,
  radio,
  small,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  color?: string;
  radio?: boolean;
  small?: boolean;
}) {
  const { c } = useTheme();
  const tint = color ?? c.brand;
  return (
    <Pressable
      accessibilityRole={radio ? "radio" : "checkbox"}
      accessibilityState={{ checked: on }}
      aria-checked={on}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.toggle,
        small && { minHeight: 36, paddingHorizontal: 12 },
        { backgroundColor: on ? tint + "1f" : c.card, borderColor: on ? tint : c.border, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      {on ? <Ionicons name="checkmark" size={16} color={tint} /> : null}
      <Text style={[font.small, { color: on ? tint : c.foreground, fontWeight: "600" }]}>{label}</Text>
    </Pressable>
  );
}

function SwitchRow({
  label,
  hint,
  value,
  onChange,
  tint,
  divider,
}: {
  label: string;
  hint: string;
  value: boolean;
  onChange: (v: boolean) => void;
  tint?: string;
  divider?: boolean;
}) {
  const { c } = useTheme();
  return (
    <View style={[styles.switchRow, divider && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{label}</Text>
        <Text style={[font.small, { color: c.mutedForeground }]}>{hint}</Text>
      </View>
      <OnOff label={label} value={value} onChange={onChange} tint={tint} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  toggle: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1 },
  reach: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  confirm: { padding: 16, gap: 14, borderWidth: 2 },
});
