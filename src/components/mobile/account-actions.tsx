"use client";
import { useTheme } from "next-themes";
import { LogOut, Moon, ShieldOff, Sun } from "lucide-react";
import { Switch } from "@/components/ui/checkbox";
import { logoutAction, signOutEverywhereAction } from "@/server/auth/actions";

export function AccountActions({ surface }: { surface: "teacher" | "family" }) {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  return (
    <div className="divide-y rounded-2xl border bg-card shadow-soft">
      <label className="flex items-center gap-3 px-4 py-3.5">
        {dark ? <Moon className="size-5 text-muted-foreground" /> : <Sun className="size-5 text-muted-foreground" />}
        <span className="flex-1 text-[15px]">Dark mode</span>
        <Switch checked={dark} onCheckedChange={(v) => setTheme(v ? "dark" : "light")} />
      </label>
      <button onClick={() => void signOutEverywhereAction(surface)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px]">
        <ShieldOff className="size-5 text-muted-foreground" /> Sign out of all devices
      </button>
      <button onClick={() => void logoutAction(surface)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px] text-danger">
        <LogOut className="size-5" /> Sign out
      </button>
    </div>
  );
}
