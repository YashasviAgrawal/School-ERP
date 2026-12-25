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
import { FamilyHeader } from "../../src/components/family-header";
import { SwitchSchool } from "../../src/components/switch-school";
import { ComingUp, FamilyToday, RequestsCard, StaffToday, TeacherToday } from "../../src/components/today";
import { HelpButton } from "../../src/components/tour";
import { Avatar, Note, RolePill } from "../../src/components/ui";
import { useLocale, useT, type T } from "../../src/i18n";
import { useChildren } from "../../src/lib/children";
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
  const family = kind === "parent" || kind === "student";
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

  // the latest notices: on a family's Home right after homework, as the reference has it
  const noticesBlock = hasNotices ? (
    <View style={{ gap: 10 }}>
      <SectionLabel
        right={
          notices.data && notices.data.items.length > 0 ? <TextButton label={t("common.seeAll")} onPress={() => router.navigate("/notices")} /> : undefined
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
  ) : null;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={notices.refreshing} onRefresh={refresh} tintColor={c.brand} colors={[c.brand]} />}
      >
        {family ? (
          <FamilyHeader
            kids={kids}
            child={kids.picked}
            right={
              <View style={styles.topRight}>
                {shownTabs(me).has("inbox") ? null : <Bell />}
                <HelpButton topic="home" />
              </View>
            }
          />
        ) : (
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
        )}

        <OfflineBar />
        <UpdateBanner />
        {family ? (
          me.alsoHere ? (
            <View style={styles.roles}>
              <AlsoHere key={me.membershipId} other={me.alsoHere} />
            </View>
          ) : null
        ) : (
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
        )}

        {kind === "parent" || kind === "student" ? (
          <>
            <ChildState kind={kind} kids={kids} t={t} />
            <FamilyToday me={me} child={kids.picked} pull={pull} notices={noticesBlock} />
          </>
        ) : teacherDay ? (
          <>
            <OutboxCard />
            <TeacherToday me={me} pull={pull} />
          </>
        ) : (
          <View style={[styles.hero, { backgroundColor: c.card, borderRadius: radius.xl }]}>
            <View style={[styles.heroIcon, { backgroundColor: c.brandSoft, borderRadius: radius.lg }]}>
              <Ionicons name="sparkles" size={20} color={c.foreground} />
            </View>
            <Text style={[font.heading, { color: c.foreground }]}>{t("home.heroTitle")}</Text>
            <Text style={[font.body, { color: c.mutedForeground }]}>{t(`home.hero.${kind}`)}</Text>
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
                style={({ pressed }) => [styles.write, { backgroundColor: c.card, borderRadius: radius.xl, opacity: pressed ? 0.85 : 1 }]}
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
                style={({ pressed }) => [styles.write, { backgroundColor: c.card, borderRadius: radius.xl, opacity: pressed ? 0.85 : 1 }]}
              >
                <View style={[styles.writeIcon, { backgroundColor: c.brandFill, borderRadius: radius.lg }]}>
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

        {family ? null : noticesBlock}

        {family && kids.picked ? <ChildFoot child={kids.picked} corrections={kind === "parent" && seesRequests(me)} /> : null}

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
      style={({ pressed }) => [styles.bell, { backgroundColor: c.card, opacity: pressed ? 0.7 : 1 }]}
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

/**
 * What Home shows before the child's cards: the list loading or failed, no
 * child linked yet, or a child who has left. Nothing once a child is picked.
 */
function ChildState({ kind, kids, t }: { kind: "parent" | "student"; kids: ReturnType<typeof useChildren>; t: T }) {
  const { c, radius } = useTheme();
  const locale = useLocale();
  const { list, picked } = kids;
  if (kids.error && !list)
    return (
      <Pressable accessibilityRole="button" onPress={kids.retry}>
        <Note tone="danger">{t("common.tryAgain")}</Note>
      </Pressable>
    );
  if (!list) return <View style={[styles.hero, { backgroundColor: c.card, borderRadius: radius.xl, minHeight: 96, opacity: 0.6 }]} />;
  if (!picked)
    return (
      <View style={[styles.hero, { backgroundColor: c.card, borderRadius: radius.xl }]}>
        <View style={[styles.heroIcon, { backgroundColor: c.brandSoft, borderRadius: radius.lg }]}>
          <Ionicons name="sparkles" size={20} color={c.foreground} />
        </View>
        <Text style={[font.heading, { color: c.foreground }]}>{t("home.heroTitle")}</Text>
        <Text style={[font.body, { color: c.mutedForeground }]}>{t(`home.hero.${kind}`)}</Text>
      </View>
    );
  if (picked.left) return <Note tone="info">{t("left.hero", { on: fullDate(picked.left.on, locale), until: fullDate(picked.left.until, locale) })}</Note>;
  return null;
}

/** The child's admission number, and for a parent the way to ask for a correction to the school's record. */
function ChildFoot({ child, corrections }: { child: MyChild; corrections: boolean }) {
  const { c } = useTheme();
  const t = useT();
  return (
    <View style={styles.foot}>
      <Ionicons name="id-card-outline" size={15} color={c.mutedForeground} />
      <Text style={[font.small, { color: c.mutedForeground, flex: 1 }]}>{t("home.admissionNo", { no: child.admissionNo })}</Text>
      {corrections && !child.left ? (
        <TextButton
          label={t("home.requestCorrection")}
          icon="create-outline"
          onPress={() => router.push({ pathname: "/request-new", params: { studentId: child.id, kind: "profile" } })}
        />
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
  page: { flexGrow: 1, padding: 16, paddingTop: 12, gap: 14, maxWidth: 560, width: "100%", alignSelf: "center", paddingBottom: 32 },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  topRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  school: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1, minHeight: 44 },
  schoolMark: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  hero: { padding: 18, gap: 8 },
  foot: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap", paddingHorizontal: 4 },
  heroIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  kidAvatar: { borderWidth: 2, borderRadius: 30, padding: 2 },
  kidFoot: { flexDirection: "row", alignItems: "center", gap: 6, borderTopWidth: 1, paddingTop: 10, marginTop: 2 },
  leftTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  bell: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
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
  write: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  writeIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  feature: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  featureIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  soon: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  skeleton: { padding: 16, gap: 10 },
  bone: { height: 12, borderRadius: 6 },
});
