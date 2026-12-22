import Ionicons from "@expo/vector-icons/Ionicons";
import { Redirect, Tabs } from "expo-router";
import type { ComponentProps } from "react";
import type { ColorValue } from "react-native";
import { LockOffer } from "../../src/components/lock";
import { PrivacyGate } from "../../src/components/privacy-notice";
import { Offline, Splash } from "../../src/components/session-states";
import { useT } from "../../src/i18n";
import { TABS, homeKind, seesRequests } from "../../src/lib/home-features";
import { useAppLock } from "../../src/lib/lock";
import { usePush } from "../../src/lib/push";
import { useSession } from "../../src/lib/session";
import { useUnread } from "../../src/lib/unread";
import { useTheme } from "../../src/theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

const ICONS: Record<string, [IconName, IconName]> = {
  home: ["home", "home-outline"],
  notices: ["megaphone", "megaphone-outline"],
  requests: ["chatbox-ellipses", "chatbox-ellipses-outline"],
  inbox: ["notifications", "notifications-outline"],
  account: ["person-circle", "person-circle-outline"],
};

/**
 * The signed-in app: tabs for this kind of person (parent, student, teacher,
 * staff), with unread badges. Signed-out people go back to the start.
 */
export default function TabsLayout() {
  const { state, me } = useSession();
  const { c } = useTheme();
  const t = useT();
  const signedIn = state.status === "signed_in";
  const unread = useUnread(signedIn);
  const lock = useAppLock();
  // no push sign-up until a parent has accepted the privacy notice
  usePush(me && !me.privacyNeeded ? me.membershipId : null);

  if (state.status === "loading") return <Splash />;
  if (state.status === "offline") return <Offline />;
  if (!me) return <Redirect href="/" />;
  // a parent reads and accepts the privacy notice before anything else
  if (me.privacyNeeded) return <PrivacyGate />;
  // then, once after signing in on this phone: lock the app with a PIN?
  if (lock.ready && !lock.rec && lock.offeredTo !== me.user.id) return <LockOffer />;

  const kind = homeKind(me);
  const shown = new Set(TABS[kind].filter((k) => (k !== "notices" || me.modules.includes("notices")) && (k !== "requests" || seesRequests(me))));
  const badge = (n: number) => (n > 0 ? (n > 99 ? "99+" : n) : undefined);
  const icon = (name: string) =>
    function TabIcon({ color, focused }: { color: ColorValue; focused: boolean }) {
      return <Ionicons name={ICONS[name]![focused ? 0 : 1]} size={23} color={typeof color === "string" ? color : c.mutedForeground} />;
    };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.brand,
        tabBarInactiveTintColor: c.mutedForeground,
        tabBarStyle: { backgroundColor: c.card, borderTopColor: c.border },
        tabBarLabelStyle: { fontSize: 11.5, fontWeight: "600" },
        tabBarBadgeStyle: { backgroundColor: c.danger, fontSize: 10.5, fontWeight: "700" },
        sceneStyle: { backgroundColor: c.background },
      }}
    >
      <Tabs.Screen name="home" options={{ title: t(kind === "teacher" ? "tabs.today" : "tabs.home"), tabBarIcon: icon("home") }} />
      <Tabs.Screen
        name="notices"
        options={{ title: t("tabs.notices"), tabBarIcon: icon("notices"), tabBarBadge: badge(unread.notices), href: shown.has("notices") ? undefined : null }}
      />
      <Tabs.Screen name="requests" options={{ title: t("tabs.requests"), tabBarIcon: icon("requests"), href: shown.has("requests") ? undefined : null }} />
      <Tabs.Screen
        name="inbox"
        options={{ title: t("tabs.inbox"), tabBarIcon: icon("inbox"), tabBarBadge: badge(unread.inbox), href: shown.has("inbox") ? undefined : null }}
      />
      <Tabs.Screen name="account" options={{ title: t("tabs.account"), tabBarIcon: icon("account") }} />
    </Tabs>
  );
}
