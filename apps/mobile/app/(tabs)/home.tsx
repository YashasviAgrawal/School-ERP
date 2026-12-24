import Ionicons from "@expo/vector-icons/Ionicons";
import type { Me, MyChild, MyNoticePage } from "@erp/contracts";
import { readableOn } from "@erp/ui/tokens";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Box, SectionLabel, TextButton } from "../../src/components/kit";
import { NoticeRow } from "../../src/components/notice-row";
import { OutboxCard } from "../../src/components/offline";
import { UpdateBanner } from "../../src/components/app-update";
import { OfflineBar } from "../../src/components/offline-bar";
import { SwitchSchool } from "../../src/components/switch-school";
import { ComingUp, FamilyToday, RequestsCard, StaffToday, TeacherToday } from "../../src/components/today";
import { HelpButton } from "../../src/components/tour";
import { Avatar, Note, RolePill } from "../../src/components/ui";
import { useLocale, useT, type Key, type T } from "../../src/i18n";
import { pickChild, useChildren } from "../../src/lib/children";
import { firstName, fullDate, greetingKey } from "../../src/lib/format";
import { canWriteNotices, homeKind, seesRequests, shownTabs, upcomingFeatures } from "../../src/lib/home-features";
import { errorMessage } from "../../src/lib/api";
import { useSession } from "../../src/lib/session";
import { refreshUnread, useUnread } from "../../src/lib/unread";
import { useFetch } from "../../src/lib/use-fetch";
import { font, useTheme } from "../../src/theme";

/**
 * The signed-in home: the school (tap to switch), a greeting, the child a
 * parent is looking at (or the student themselves), the latest notices and
 * what the app will hold as the school turns more on.
 */
export default function Home() {
  const { me } = useSession();
  return me ? <HomeFor me={me} /> : null;
}

function HomeFor({ me }: { me: Me }) {
  const { c, radius } = useTheme();
  const t = useT();
  const [switching, setSwitching] = useState(false);
  // each pull-to-refresh reloads the cards below as well
  const [pull, setPull] = useState(0);
  const kind = homeKind(me);
  const teacherDay = kind === "teacher" && ["attendance", "timetable", "homework"].some((m) => me.modules.includes(m as (typeof me.modules)[number]));
  const hasNotices = me.modules.includes("notices");
  const postsDiary = kind === "teacher" && me.modules.includes("homework") && !!me.permissions["homework.post"];
  const notices = useFetch<MyNoticePage>(hasNotices ? "/my/notices" : null, { limit: 3 });
  const kids = useChildren(kind === "parent" || kind === "student" ? me.membershipId : null);
  const features = upcomingFeatures(me);
  // the school's own colour, so the common app still feels like their school
  const schoolColor = me.school.color ?? c.brand;
  const onSchool = readableOn(schoolColor);

  function refresh() {
    setPull((n) => n + 1);
    void notices.refresh();
    void refreshUnread();
    if (kids.error) kids.retry();
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={notices.refreshing} onRefresh={refresh} tintColor={c.brand} colors={[c.brand]} />}
      >
        <View style={styles.top}>
          <Pressable
            disabled={me.otherMemberships === 0}
            onPress={() => setSwitching(true)}
            accessibilityRole="button"
            accessibilityLabel={me.otherMemberships > 0 ? `${me.school.name}. ${t("home.switchSchool")}` : me.school.name}
            style={styles.school}
          >
            <View style={[styles.schoolMark, { backgroundColor: schoolColor, borderRadius: radius.md }]}>
              <Ionicons name="school" size={18} color={onSchool} />
            </View>
            <Text numberOfLines={1} style={[font.heading, { color: c.foreground, flexShrink: 1 }]}>
              {me.school.name}
            </Text>
            {me.otherMemberships > 0 ? <Ionicons name="chevron-down" size={16} color={c.mutedForeground} /> : null}
          </Pressable>
          <View style={styles.topRight}>
            {shownTabs(me).has("inbox") ? null : <Bell />}
            <Pressable accessibilityRole="button" accessibilityLabel={t("tabs.more")} onPress={() => router.navigate("/account")} hitSlop={6}>
              <Avatar name={me.user.name} color={me.role.color} size={38} />
            </Pressable>
          </View>
        </View>

        <OfflineBar />
        <UpdateBanner />
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View style={{ gap: 6, flex: 1 }}>
            <Text style={[font.body, { color: c.mutedForeground }]}>{t(greetingKey())},</Text>
            <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
              {firstName(me.user.name)}
            </Text>
            <View style={styles.roles}>
              <RolePill name={me.role.name} color={me.role.color} />
              {me.alsoHere ? <AlsoHere key={me.membershipId} other={me.alsoHere} /> : null}
            </View>
          </View>
          <HelpButton topic="home" />
        </View>

        {kind === "parent" || kind === "student" ? (
          <>
            <ChildCard kind={kind} kids={kids} color={schoolColor} onColor={onSchool} t={t} corrections={kind === "parent" && seesRequests(me)} />
            <FamilyToday me={me} child={kids.picked} pull={pull} />
          </>
        ) : teacherDay ? (
          <>
            <OutboxCard />
            <TeacherToday me={me} pull={pull} />
          </>
        ) : (
          <View style={[styles.hero, { backgroundColor: schoolColor, borderRadius: radius["2xl"] }]}>
            <View style={[styles.heroIcon, { backgroundColor: "rgba(255,255,255,0.18)", borderRadius: radius.lg }]}>
              <Ionicons name="sparkles" size={20} color={onSchool} />
            </View>
            <Text style={[font.heading, { color: onSchool }]}>{t("home.heroTitle")}</Text>
            <Text style={[font.body, { color: onSchool, opacity: 0.92 }]}>{t(`home.hero.${kind}`)}</Text>
          </View>
        )}

        {kind === "staff" ? <StaffToday me={me} pull={pull} /> : null}
        {kind === "staff" ? <RequestsCard me={me} pull={pull} /> : null}
        {/* the design's teacher Home: pending, today's periods, then the quick actions */}
        {postsDiary || (hasNotices && canWriteNotices(me)) ? (
          <View style={{ gap: 10 }}>
            <SectionLabel>{t("home.quick")}</SectionLabel>
            {postsDiary ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t("home.diary")}. ${t("home.diaryHint")}`}
                onPress={() => router.push("/homework-new")}
                style={({ pressed }) => [
                  styles.write,
                  { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <View style={[styles.writeIcon, { backgroundColor: c.info, borderRadius: radius.lg }]}>
                  <Ionicons name="book" size={20} color="#fff" />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[font.body, { color: c.foreground, fontWeight: "700" }]}>{t("home.diary")}</Text>
                  <Text style={[font.small, { color: c.mutedForeground }]}>{t("home.diaryHint")}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
              </Pressable>
            ) : null}

            {hasNotices && canWriteNotices(me) ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t("home.write")}. ${t(me.permissions["notices.send_school"] ? "home.writeHintSchool" : "home.writeHint")}`}
                onPress={() => router.push("/notice/new")}
                style={({ pressed }) => [
                  styles.write,
                  { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <View style={[styles.writeIcon, { backgroundColor: c.brand, borderRadius: radius.lg }]}>
                  <Ionicons name="create" size={20} color={c.brandForeground} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[font.body, { color: c.foreground, fontWeight: "700" }]}>{t("home.write")}</Text>
                  <Text style={[font.small, { color: c.mutedForeground }]}>
                    {t(me.permissions["notices.send_school"] ? "home.writeHintSchool" : "home.writeHint")}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <ComingUp me={me} child={kids.picked} pull={pull} />

        {hasNotices ? (
          <View style={{ gap: 10 }}>
            <SectionLabel
              right={
                notices.data && notices.data.items.length > 0 ? (
                  <TextButton label={t("common.seeAll")} onPress={() => router.navigate("/notices")} />
                ) : undefined
              }
            >
              {notices.data && notices.data.unread > 0 ? `${t("home.latest")} · ${t("home.unreadCount", { n: notices.data.unread })}` : t("home.latest")}
            </SectionLabel>
            {notices.error && !notices.data ? (
              <Note tone="danger">{notices.error}</Note>
            ) : !notices.data ? (
              <Box padded={false}>
                {[0, 1].map((i) => (
                  <View key={i} style={[styles.skeleton, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
                    <View style={[styles.bone, { width: "40%", backgroundColor: c.muted }]} />
                    <View style={[styles.bone, { width: "85%", backgroundColor: c.muted }]} />
                  </View>
                ))}
              </Box>
            ) : notices.data.items.length === 0 ? (
              <Box>
                <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
                  <Ionicons name="megaphone-outline" size={22} color={c.mutedForeground} />
                  <Text style={[font.small, { color: c.mutedForeground, flex: 1 }]}>{t("home.noNotices")}</Text>
                </View>
              </Box>
            ) : (
              <Box padded={false}>
                {notices.data.items.map((n, i) => (
                  <NoticeRow key={n.id} n={n} first={i === 0} />
                ))}
              </Box>
            )}
          </View>
        ) : null}

        {features.length > 0 ? (
          <View style={{ gap: 10 }}>
            <SectionLabel>{t("home.coming")}</SectionLabel>
            <Box padded={false}>
              {features.map((f, i) => (
                <View key={f.module} style={[styles.feature, i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border } : null]}>
                  <View style={[styles.featureIcon, { backgroundColor: c.accent, borderRadius: radius.md }]}>
                    <Ionicons name={f.icon} size={18} color={c.brand} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{t(f.title)}</Text>
                    <Text style={[font.small, { color: c.mutedForeground }]}>{t(f.blurb)}</Text>
                  </View>
                  <View style={[styles.soon, { backgroundColor: c.muted }]}>
                    <Text style={{ fontSize: 11, fontWeight: "600", color: c.mutedForeground }}>{t("common.soon")}</Text>
                  </View>
                </View>
              ))}
            </Box>
          </View>
        ) : null}
      </ScrollView>

      <SwitchSchool open={switching} onClose={() => setSwitching(false)} />
    </SafeAreaView>
  );
}

/**
 * A parent's children, one at a time (chips to switch when there are more),
 * or the student themselves. The picked child is kept for the next launch.
 */
/** Alerts behind a bell when they're not on the bar (parents, students, teachers), with the unread count. */
function Bell() {
  const { c } = useTheme();
  const t = useT();
  const { inbox } = useUnread(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={inbox > 0 ? t("home.alertsNew", { n: inbox }) : t("home.alerts")}
      onPress={() => router.navigate("/inbox")}
      hitSlop={6}
      style={({ pressed }) => [styles.bell, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.7 : 1 }]}
    >
      <Ionicons name="notifications-outline" size={20} color={c.foreground} />
      {inbox > 0 ? (
        <View style={[styles.bellCount, { backgroundColor: c.danger, borderColor: c.background }]}>
          <Text style={styles.bellCountText}>{inbox > 99 ? "99+" : inbox}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function ChildCard({
  kind,
  kids,
  color,
  onColor,
  t,
  corrections,
}: {
  kind: "parent" | "student";
  kids: ReturnType<typeof useChildren>;
  color: string;
  onColor: string;
  t: T;
  corrections: boolean;
}) {
  const { c, radius } = useTheme();
  const { list, picked } = kids;

  if (kids.error && !list) {
    return (
      <Pressable accessibilityRole="button" onPress={kids.retry}>
        <Note tone="danger">{t("common.tryAgain")}</Note>
      </Pressable>
    );
  }
  if (!list) return <View style={[styles.hero, { backgroundColor: color, borderRadius: radius["2xl"], minHeight: 132, opacity: 0.5 }]} />;
  if (!picked) {
    return (
      <View style={[styles.hero, { backgroundColor: color, borderRadius: radius["2xl"] }]}>
        <Text style={[font.heading, { color: onColor }]}>{t("home.heroTitle")}</Text>
        <Text style={[font.body, { color: onColor, opacity: 0.92 }]}>{t(`home.hero.${kind}`)}</Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      {kind === "parent" ? <SectionLabel>{t("home.yourChildren")}</SectionLabel> : null}
      {list.length > 1 ? (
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
                style={[styles.kidChip, { backgroundColor: on ? c.foreground : c.card, borderColor: on ? c.foreground : c.border }]}
              >
                <Avatar name={k.name} color={on ? color : c.mutedForeground} size={24} />
                <Text style={[font.small, { fontWeight: "600", color: on ? c.background : c.foreground }]}>{firstName(k.name)}</Text>
                {k.left ? (
                  <View style={[styles.leftTag, { backgroundColor: on ? "rgba(255,255,255,0.18)" : c.muted }]}>
                    <Text style={{ fontSize: 11, fontWeight: "600", color: on ? c.background : c.mutedForeground }}>{t("left.tag")}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      <Kid
        k={picked}
        kind={kind}
        color={color}
        onColor={onColor}
        t={t}
        onCorrect={corrections && !picked.left ? () => router.push({ pathname: "/request-new", params: { studentId: picked.id, kind: "profile" } }) : undefined}
      />
    </View>
  );
}

const RELATION: Record<string, Key> = { Father: "relation.father", Mother: "relation.mother", Guardian: "relation.guardian" };

function Kid({
  k,
  kind,
  color,
  onColor,
  t,
  onCorrect,
}: {
  k: MyChild;
  kind: "parent" | "student";
  color: string;
  onColor: string;
  t: T;
  onCorrect?: () => void;
}) {
  const { radius } = useTheme();
  const locale = useLocale();
  const classLine = k.left
    ? k.classLabel
      ? t("left.class", { class: k.classLabel })
      : t("left.tag")
    : k.classLabel
      ? k.rollNo
        ? t("home.classRoll", { class: k.classLabel, roll: k.rollNo })
        : k.classLabel
      : k.joining
        ? t("home.joins", { class: k.joining.classLabel, year: k.joining.year })
        : t("home.noClass");
  return (
    <View accessible accessibilityLabel={`${k.name}. ${classLine}`} style={[styles.hero, { backgroundColor: color, borderRadius: radius["2xl"] }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <View style={[styles.kidAvatar, { borderColor: "rgba(255,255,255,0.5)" }]}>
          <Avatar name={k.name} color="rgba(255,255,255,0.2)" size={52} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[font.small, { color: onColor, opacity: 0.85, fontWeight: "600" }]}>
            {kind === "student" ? t("home.you") : k.relation ? (RELATION[k.relation] ? t(RELATION[k.relation]!) : k.relation) : " "}
          </Text>
          <Text numberOfLines={1} style={[font.heading, { color: onColor, fontSize: 20 }]}>
            {k.name}
          </Text>
          <Text style={[font.body, { color: onColor, opacity: 0.92 }]}>{classLine}</Text>
        </View>
      </View>
      <View style={[styles.kidFoot, { borderTopColor: "rgba(255,255,255,0.25)" }]}>
        <Ionicons name="id-card-outline" size={15} color={onColor} style={{ opacity: 0.85 }} />
        <Text style={[font.small, { color: onColor, opacity: 0.85 }]}>{t("home.admissionNo", { no: k.admissionNo })}</Text>
      </View>
      {k.left ? (
        <Text style={[font.small, { color: onColor, fontWeight: "600" }]}>
          {t("left.hero", { on: fullDate(k.left.on, locale), until: fullDate(k.left.until, locale) })}
        </Text>
      ) : kind === "parent" ? (
        <Text style={[font.small, { color: onColor, opacity: 0.85 }]}>{t("home.childMore", { name: firstName(k.name) })}</Text>
      ) : null}
      {onCorrect ? (
        <Pressable
          accessibilityRole="link"
          onPress={onCorrect}
          hitSlop={8}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" }}
        >
          <Ionicons name="create-outline" size={14} color={onColor} />
          <Text style={[font.small, { color: onColor, fontWeight: "700", textDecorationLine: "underline" }]}>{t("home.requestCorrection")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** One account, two scopes: a teacher who is also a parent here (or the other way round) moves between them in one tap. */
function AlsoHere({ other }: { other: NonNullable<Me["alsoHere"]> }) {
  const { c } = useTheme();
  const t = useT();
  const { switchTo } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      await switchTo(other.membershipId);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      // Home stays on screen after the switch, so the button must be ready for the way back
      setBusy(false);
    }
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("also.label", { role: other.role.name })}
        accessibilityState={{ busy }}
        disabled={busy}
        onPress={() => void go()}
        hitSlop={6}
        style={({ pressed }) => [styles.also, { borderColor: c.border, backgroundColor: c.card, opacity: pressed ? 0.8 : 1 }]}
      >
        {busy ? <ActivityIndicator size="small" color={other.role.color} /> : <Ionicons name="swap-horizontal" size={14} color={other.role.color} />}
        <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{t("also.switch", { role: other.role.name })}</Text>
      </Pressable>
      {error ? (
        <View style={{ width: "100%" }}>
          <Note tone="danger">{error}</Note>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  roles: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  also: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1, minHeight: 30 },
  page: { flexGrow: 1, padding: 20, gap: 22, maxWidth: 560, width: "100%", alignSelf: "center", paddingBottom: 32 },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  topRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  school: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1, minHeight: 44 },
  schoolMark: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  hero: { padding: 20, gap: 10 },
  heroIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  kidAvatar: { borderWidth: 2, borderRadius: 30, padding: 2 },
  kidFoot: { flexDirection: "row", alignItems: "center", gap: 6, borderTopWidth: 1, paddingTop: 10, marginTop: 2 },
  leftTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  bell: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  bellCount: {
    position: "absolute",
    top: -4,
    right: -6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  bellCountText: { color: "#fff", fontSize: 10, fontWeight: "700" },
  kidChip: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 4, paddingRight: 12, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  write: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderWidth: 1 },
  writeIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  feature: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  featureIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  soon: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  skeleton: { padding: 16, gap: 10 },
  bone: { height: 12, borderRadius: 6 },
});
