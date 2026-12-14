"use client";
import { useTheme } from "next-themes";
import { LogOut, Moon, ShieldOff, Sun } from "lucide-react";
import { Switch } from "@/components/ui/checkbox";
import { logoutAction, signOutEverywhereAction } from "@/server/auth/actions";
import { useT } from "@/lib/i18n/client";
import { forgetOfflinePages } from "@/components/pwa/offline-support";

export function AccountActions({ surface }: { surface: "teacher" | "family" }) {
  const t = useT();
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  // pages saved for offline use go with the sign-out
  const signOut = (everywhere: boolean) => void forgetOfflinePages(surface).then(() => (everywhere ? signOutEverywhereAction(surface) : logoutAction(surface)));
  return (
    <div className="divide-y rounded-2xl border bg-card shadow-soft">
      <label className="flex items-center gap-3 px-4 py-3.5">
        {dark ? <Moon className="size-5 text-muted-foreground" /> : <Sun className="size-5 text-muted-foreground" />}
        <span className="flex-1 text-[15px]">{t.more.darkMode}</span>
        <Switch checked={dark} onCheckedChange={(v) => setTheme(v ? "dark" : "light")} />
      </label>
      <button onClick={() => signOut(true)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px]">
        <ShieldOff className="size-5 text-muted-foreground" /> {t.more.signOutAll}
      </button>
      <button onClick={() => signOut(false)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px] text-danger">
        <LogOut className="size-5" /> {t.more.signOut}
      </button>
    </div>
  );
}
