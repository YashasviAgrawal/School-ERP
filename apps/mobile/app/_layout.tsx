import * as React from "react";
import { type ErrorBoundaryProps, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ScreenCrashed } from "../src/components/session-states";
import { useLocaleStart } from "../src/i18n";
import { setErrorReportsWho, startErrorReports } from "../src/lib/error-reports";
import { whoFromMe } from "../src/lib/error-reports-core";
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
  useSessionStart();
  useLocaleStart();
  // reports carry the school and role of whoever is signed in, never their name
  const { me } = useSession();
  const who = whoFromMe(me);
  const schoolId = who?.schoolId;
  const role = who?.role;
  React.useEffect(() => {
    setErrorReportsWho(schoolId && role ? { schoolId, role } : null);
  }, [schoolId, role]);
  return (
    <SafeAreaProvider>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.background }, animation: "slide_from_right" }} />
    </SafeAreaProvider>
  );
}
