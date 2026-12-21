import { useEffect } from "react";
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { getLocale } from "../i18n";
import { api } from "./api";
import { brand } from "./brand";
import { prefs } from "./prefs";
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

/** Register this phone for the signed-in membership, and open what a tapped push points to. */
export function usePush(membershipId: string | null) {
  useEffect(() => {
    if (!membershipId) return;
    register().catch(() => undefined);
  }, [membershipId]);

  useEffect(() => {
    if (!supported) return;
    const open = (data: Record<string, unknown> | undefined) => {
      void refreshUnread();
      if (typeof data?.noticeId === "string") router.push({ pathname: "/notice/[id]", params: { id: data.noticeId } });
      else if (typeof data?.sheetId === "string") router.push({ pathname: "/marks/[id]", params: { id: data.sheetId } });
      else if (typeof data?.examId === "string")
        router.push({ pathname: "/exams", params: typeof data.studentId === "string" ? { studentId: data.studentId } : {} });
      else if (data?.kind === "fee_receipt" || data?.kind === "fee_reminder")
        router.push({ pathname: "/fees", params: typeof data.studentId === "string" ? { studentId: data.studentId } : {} });
    };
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
