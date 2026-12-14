"use client";
import { Toaster as Sonner } from "sonner";

/** Toasts at the top centre; the app passes the resolved light/dark theme. */
export function Toaster({ theme = "light" }: { theme?: "light" | "dark" }) {
  return (
    <Sonner
      theme={theme}
      position="top-center"
      richColors
      closeButton
      toastOptions={{ classNames: { toast: "!rounded-xl !shadow-lifted !font-sans" } }}
    />
  );
}

export { toast } from "sonner";
