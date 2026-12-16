"use client";
import * as React from "react";
import { ThemeProvider, useTheme } from "next-themes";
import { Toaster } from "../components/toaster";

function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return <Toaster theme={resolvedTheme === "dark" ? "dark" : "light"} />;
}

/** Light/dark theme (class on <html>, remembered per browser) and toasts. */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {children}
      <ThemedToaster />
    </ThemeProvider>
  );
}

export { useTheme };
