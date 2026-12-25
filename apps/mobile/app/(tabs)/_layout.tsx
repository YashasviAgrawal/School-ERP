import Ionicons from "@expo/vector-icons/Ionicons";
import { Redirect, Tabs } from "expo-router";
import type { ComponentProps } from "react";
import type { ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LockOffer } from "../../src/components/lock";
import { PrivacyGate } from "../../src/components/privacy-notice";
import { Offline, Splash } from "../../src/components/session-states";
import { Tour } from "../../src/components/tour";
import { useT } from "../../src/i18n";
import { homeKind, shownTabs } from "../../src/lib/home-features";
import { useAppLock } from "../../src/lib/lock";
import { usePush } from "../../src/lib/push";
import { useSession } from "../../src/lib/session";
import { useTour, useTourStart } from "../../src/lib/tour";
import { useUnread } from "../../src/lib/unread";
import { useTheme } from "../../src/theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

const ICONS: Record<string, [IconName, IconName]> = {
  home: ["home", "home-outline"],
  attendance: ["calendar", "calendar-outline"],
  fees: ["wallet", "wallet-outline"],
  diary: ["book", "book-outline"],
  results: ["ribbon", "ribbon-outline"],
  classes: ["people", "people-outline"],
  week: ["time", "time-outline"],
  notices: ["megaphone", "megaphone-outline"],
  requests: ["chatbox-ellipses", "chatbox-ellipses-outline"],
  inbox: ["notifications", "notifications-outline"],
  account: ["grid", "grid-outline"],
};

/**
 * The signed-in app: tabs for this kind of person (parent, student, teacher,
 * staff), with unread badges. Signed-out people go back to the start.
 */
export default function TabsLayout() {
  const { state, me } = useSession();
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const signedIn = state.status === "signed_in";
  const unread = useUnread(signedIn);
  const lock = useAppLock();
  useTourStart();
  const tour = useTour();
  // no push sign-up until a parent has accepted the privacy notice
  usePush(me && !me.privacyNeeded ? me.membershipId : null);

  if (state.status === "loading") return <Splash />;
  if (state.status === "offline") return <Offline />;
  if (!me) return <Redirect href="/" />;
  // a parent reads and accepts the privacy notice before anything else
  if (me.privacyNeeded) return <PrivacyGate />;
  // then, once after signing in on this phone: lock the app with a PIN?
  if (lock.ready && !lock.rec && lock.offeredTo !== me.user.id) return <LockOffer />;
  // then the three-screen tour, once for this kind of person on this phone
  const kind = homeKind(me);
  if (!tour.ready) return <Splash />;
  if (!tour.seen[kind]) return <Tour kind={kind} />;

  const shown = shownTabs(me);
  // Notices and Alerts not on the bar are under More: its badge counts theirs
  const moreUnread = (shown.has("notices") ? 0 : unread.notices) + (shown.has("inbox") ? 0 : unread.inbox);
  const badge = (n: number) => (n > 0 ? (n > 99 ? "99+" : n) : undefined);
  const icon = (name: string) =>
    function TabIcon({ color, focused }: { color: ColorValue; focused: boolean }) {
      return <Ionicons name={ICONS[name]![focused ? 0 : 1]} size={21} color={typeof color === "string" ? color : c.mutedForeground} />;
    };

  // back from a page opened from More or Home returns there, not to Home
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        headerShown: false,
        // the picked tab sits on a soft pill of the school's colour
        tabBarActiveTintColor: c.foreground,
        tabBarInactiveTintColor: c.mutedForeground,
        tabBarActiveBackgroundColor: c.brandSoft,
        tabBarStyle: {
          backgroundColor: c.card,
          borderTopWidth: 0,
          elevation: 0,
          height: 68 + insets.bottom,
          paddingTop: 7,
          paddingBottom: 7 + insets.bottom,
          paddingHorizontal: 6,
        },
        tabBarItemStyle: { borderRadius: 14, marginHorizontal: 2, paddingHorizontal: 0, overflow: "hidden" },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600", letterSpacing: -0.1, marginBottom: 2 },
        tabBarBadgeStyle: { backgroundColor: c.danger, fontSize: 10.5, fontWeight: "700" },
        sceneStyle: { backgroundColor: c.background },
      }}
    >
      <Tabs.Screen name="home" options={{ title: t("tabs.home"), tabBarIcon: icon("home") }} />
      <Tabs.Screen
        name="attendance"
        options={{ title: t("tabs.attendance"), tabBarIcon: icon("attendance"), href: shown.has("attendance") ? undefined : null }}
      />
      <Tabs.Screen name="fees" options={{ title: t("tabs.fees"), tabBarIcon: icon("fees"), href: shown.has("fees") ? undefined : null }} />
      <Tabs.Screen name="diary" options={{ title: t("tabs.diary"), tabBarIcon: icon("diary"), href: shown.has("diary") ? undefined : null }} />
      <Tabs.Screen name="results" options={{ title: t("tabs.results"), tabBarIcon: icon("results"), href: shown.has("results") ? undefined : null }} />
      <Tabs.Screen name="classes" options={{ title: t("tabs.classes"), tabBarIcon: icon("classes"), href: shown.has("classes") ? undefined : null }} />
      <Tabs.Screen name="week" options={{ title: t("tabs.timetable"), tabBarIcon: icon("week"), href: shown.has("week") ? undefined : null }} />
      <Tabs.Screen
        name="notices"
        options={{ title: t("tabs.notices"), tabBarIcon: icon("notices"), tabBarBadge: badge(unread.notices), href: shown.has("notices") ? undefined : null }}
      />
      <Tabs.Screen name="requests" options={{ title: t("tabs.requests"), tabBarIcon: icon("requests"), href: shown.has("requests") ? undefined : null }} />
      <Tabs.Screen
        name="inbox"
        options={{ title: t("tabs.inbox"), tabBarIcon: icon("inbox"), tabBarBadge: badge(unread.inbox), href: shown.has("inbox") ? undefined : null }}
      />
      <Tabs.Screen name="account" options={{ title: t("tabs.more"), tabBarIcon: icon("account"), tabBarBadge: badge(moreUnread) }} />
    </Tabs>
  );
}
