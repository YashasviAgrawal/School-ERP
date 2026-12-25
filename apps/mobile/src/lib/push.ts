import { useEffect } from "react";
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import type { Me, MembershipOption } from "@erp/contracts";
import { getLocale, useLocale } from "../i18n";
import { api, session } from "./api";
import { brand } from "./brand";
import { linkFor } from "./calendar";
import { prefs } from "./prefs";
import { placeFor, schoolOf } from "./push-target";
import { refreshUnread } from "./unread";

/**
 * Push on a phone: ask once after sign-in, register the Expo push token with
 * the API (with the app's language and, for a branded app, its school), and
 * open the notice when a push is tapped. The web build and simulators skip
 * all of it: their people see everything in Alerts.
 */
const supported = Platform.OS !== "web" && Device.isDevice;

if (supported) {
  // a push that arrives while the app is open still shows, quietly
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true }),
  });
}

/** EAS's project id for this brand's build; without it Expo can't issue a token. */
function projectId(): string | null {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;
}

async function register(): Promise<string | null> {
  if (!supported || !projectId()) return null;
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted") ({ status } = await Notifications.requestPermissionsAsync());
  if (status !== "granted") return null;
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", { name: "School", importance: Notifications.AndroidImportance.HIGH });
  }
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: projectId()! });
  await api.put("/notifications/devices", {
    token,
    platform: Platform.OS === "ios" ? "ios" : "android",
    locale: getLocale(),
    brand: brand.schoolCode ?? undefined,
  });
  await prefs.set("pushToken", token);
  return token;
}

/** Before signing out: this phone stops getting the person's pushes. Best effort. */
export async function forgetPushDevice() {
  const token = await prefs.get("pushToken");
  if (!token) return;
  await api.post("/notifications/devices/forget", { token }).catch(() => undefined);
  await prefs.set("pushToken", null);
}

/** The signed-in person once the session is back (a tap can open the app before it is), or null after a while. */
function signedIn(waitMs = 15_000): Promise<Me | null> {
  const now = session.getState();
  if (now.status === "signed_in") return Promise.resolve(now.me);
  if (now.status === "signed_out") return Promise.resolve(null);
  return new Promise((resolve) => {
    const done = (me: Me | null) => {
      clearTimeout(timer);
      stop();
      resolve(me);
    };
    const stop = session.subscribe(() => {
      const s = session.getState();
      if (s.status === "signed_in") done(s.me);
      else if (s.status === "signed_out") done(null);
    });
    const timer = setTimeout(() => done(null), waitMs);
  });
}

/**
 * Open what a tapped push points to. One from another school (the common app
 * carries every school's) switches to the person's place there first; with
 * no place there any more, the app stays where it is.
 */
export async function openPush(data: Record<string, unknown> | undefined): Promise<void> {
  void refreshUnread();
  const to = linkFor(data);
  const school = schoolOf(data);
  if (school) {
    const me = await signedIn();
    if (!me) return;
    if (me.school.id !== school) {
      try {
        const places = await api.get<MembershipOption[]>("/auth/memberships", { query: { surface: "app" } });
        const there = placeFor(places, school, me);
        if (!there) return;
        await session.switchTo(there);
      } catch {
        return;
      }
    }
  }
  if (to) router.push(to);
}

/**
 * Register this phone for the signed-in membership, and open what a tapped
 * push points to. Registering again when the person switches language tells
 * the school which language to send this phone's pushes in.
 */
export function usePush(membershipId: string | null) {
  const locale = useLocale();
  useEffect(() => {
    if (!membershipId) return;
    register().catch(() => undefined);
  }, [membershipId, locale]);

  useEffect(() => {
    if (!supported) return;
    const open = (data: Record<string, unknown> | undefined) => void openPush(data);
    // a tap that opened the app from closed
    void Notifications.getLastNotificationResponseAsync().then((r) => r && open(r.notification.request.content.data));
    const tapped = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification.request.content.data));
    const arrived = Notifications.addNotificationReceivedListener(() => void refreshUnread());
    return () => {
      tapped.remove();
      arrived.remove();
    };
  }, []);
}
