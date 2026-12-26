import * as React from "react";
import { type ErrorBoundaryProps, Stack, router, usePathname } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Geist_400Regular, Geist_500Medium, Geist_600SemiBold, Geist_700Bold, useFonts } from "@expo-google-fonts/geist";
import { GeistMono_400Regular } from "@expo-google-fonts/geist-mono";
import { StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { UpdateRequired } from "../src/components/app-update";
import { LockScreen } from "../src/components/lock";
import { ScreenCrashed, Splash } from "../src/components/session-states";
import { useLocaleStart } from "../src/i18n";
import { setErrorReportsWho, startErrorReports } from "../src/lib/error-reports";
import { whoFromMe } from "../src/lib/error-reports-core";
import { useAppUpdate, useAppUpdateStart } from "../src/lib/app-update";
import { useAppLock, useAppLockStart } from "../src/lib/lock";
import { useOfflineSync } from "../src/lib/offline";
import { useSession, useSessionStart } from "../src/lib/session";
import { useTheme } from "../src/theme";

// before anything draws, so an error on the first screen is reported too
startErrorReports();

/** Any screen that breaks while drawing shows this in its place (and is reported). */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <SafeAreaProvider>
      <ScreenCrashed error={error} retry={retry} />
    </SafeAreaProvider>
  );
}

export default function RootLayout() {
  const { c, scheme } = useTheme();
  // the design system's typeface; if it can't load, the phone's own font stands in
  const [fontsReady, fontsFailed] = useFonts({ Geist_400Regular, Geist_500Medium, Geist_600SemiBold, Geist_700Bold, GeistMono_400Regular });
  useSessionStart();
  // saves made with no signal go to the school when the phone is back online
  useOfflineSync();
  useAppLockStart();
  useLocaleStart();
  // a version the school's server no longer serves shows "Please update" in front of everything
  useAppUpdateStart();
  const mustUpdate = useAppUpdate().update === "required";
  // reports carry the school and role of whoever is signed in, never their name
  const { me, state } = useSession();
  const lock = useAppLock();
  const pathname = usePathname();
  const status = state.status;
  const who = whoFromMe(me);
  const schoolId = who?.schoolId;
  const role = who?.role;
  React.useEffect(() => {
    setErrorReportsWho(schoolId && role ? { schoolId, role } : null);
  }, [schoolId, role]);

  // signed out (by the lock, from Account, or by the server): back to the first screen, whatever was open
  React.useEffect(() => {
    if (status !== "signed_out") return;
    if (router.canDismiss()) router.dismissAll();
    router.replace("/");
  }, [status]);

  // the lock stands in front of everything: until the saved PIN is read, while it's asked for, and while a
  // sign-out from the lock takes the person back to the start (nothing underneath may show)
  const outside = pathname === "/" || pathname.startsWith("/sign-in");
  const cover =
    !lock.ready || (!fontsReady && !fontsFailed)
      ? "splash"
      : lock.locked && lock.rec && status !== "signed_out"
        ? status === "loading"
          ? "splash"
          : "lock"
        : lock.ended && status === "signed_out" && !outside
          ? "splash"
          : null;

  return (
    <SafeAreaProvider>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <View
        style={{ flex: 1 }}
        aria-hidden={cover || mustUpdate ? true : undefined}
        importantForAccessibility={cover || mustUpdate ? "no-hide-descendants" : "auto"}
      >
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.background }, animation: "slide_from_right" }} />
      </View>
      {cover && !mustUpdate ? <View style={StyleSheet.absoluteFill}>{cover === "splash" ? <Splash /> : <LockScreen />}</View> : null}
      {mustUpdate ? (
        <View style={StyleSheet.absoluteFill}>
          <UpdateRequired />
        </View>
      ) : null}
    </SafeAreaProvider>
  );
}
