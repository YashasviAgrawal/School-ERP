import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useSessionStart } from "../src/lib/session";
import { useTheme } from "../src/theme";

export default function RootLayout() {
  const { c, scheme } = useTheme();
  useSessionStart();
  return (
    <SafeAreaProvider>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.background }, animation: "slide_from_right" }} />
    </SafeAreaProvider>
  );
}
