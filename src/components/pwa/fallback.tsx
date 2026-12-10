import { CloudOff, LockKeyhole, RotateCw } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { LogoMark } from "@/components/shell/logo";
import { cn } from "@/lib/utils";
import type { PwaApp } from "@/server/pwa/identity";

/**
 * What the service worker shows in place of a page it can't fetch: "offline" when this phone has
 * no copy of the page yet, "locked" when the app lock applies. Static, and works without
 * JavaScript (the buttons are plain links), in English and Hindi because the phone may not have
 * the reader's language saved.
 */
const TEXT = {
  offline: {
    en: { title: "You're offline", body: "This page isn't saved on this phone yet. Pages you opened recently still open, and attendance or marks you submit are kept here and sent when the network returns." },
    hi: { title: "आप ऑफ़लाइन हैं", body: "यह पेज अभी इस फ़ोन पर सेव नहीं है। हाल में खोले गए पेज खुलते रहेंगे, और जमा की गई हाज़िरी या अंक यहीं रखे जाते हैं और नेटवर्क आते ही भेज दिए जाते हैं।" },
  },
  locked: {
    en: { title: "The app is locked", body: "This phone was away from the app for a while, so it needs your PIN. Connect to the internet, then enter your PIN to carry on." },
    hi: { title: "ऐप लॉक है", body: "यह फ़ोन कुछ देर से ऐप से दूर था, इसलिए आपका PIN चाहिए। इंटरनेट से जुड़ें, फिर आगे बढ़ने के लिए PIN डालें।" },
  },
} as const;

export function Fallback({ app, kind }: { app: PwaApp; kind: "offline" | "locked" }) {
  const t = TEXT[kind];
  const Icon = kind === "offline" ? CloudOff : LockKeyhole;
  const home = app === "teacher" ? "/teacher" : "/family";
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-muted/40 px-6 py-10 text-center" data-testid={`pwa-${kind}`}>
      <LogoMark className="mb-8 size-10" />
      <div className={cn("mb-5 flex size-16 items-center justify-center rounded-2xl", kind === "offline" ? "bg-warning-soft text-warning" : "bg-primary/10 text-primary")}>
        <Icon className="size-8" aria-hidden />
      </div>
      <h1 className="text-xl font-semibold tracking-tight">{t.en.title}</h1>
      <p className="mt-2 max-w-sm text-[15px] leading-relaxed text-muted-foreground">{t.en.body}</p>
      <div lang="hi" className="mt-5 max-w-sm border-t pt-5">
        <p className="font-semibold">{t.hi.title}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t.hi.body}</p>
      </div>
      <div className="mt-8 flex w-full max-w-xs flex-col gap-2.5">
        {/* an empty href reloads the address the phone asked for, which tries the network again */}
        <a href="" className={cn(buttonVariants({ size: "lg" }), "w-full")}>
          <RotateCw /> Try again · फिर से कोशिश करें
        </a>
        {kind === "offline" && (
          <a href={home} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full")}>
            Home · होम
          </a>
        )}
      </div>
    </main>
  );
}
