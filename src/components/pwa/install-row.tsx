"use client";

import * as React from "react";
import { ChevronRight, Download, Share } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/i18n/client";
import { installPrompt, runInstall, subscribeInstall } from "./install-prompt";

/** "Install the app" under More: Android and desktop Chrome install in one tap; on an iPhone, the three Safari steps. Hidden once installed. */
export function InstallAppRow() {
  const t = useT();
  const prompt = React.useSyncExternalStore(subscribeInstall, installPrompt, () => null);
  const [ios, setIos] = React.useState(false);
  const [standalone, setStandalone] = React.useState(true);
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setStandalone(window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
      setIos(/iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios|edgios/i.test(navigator.userAgent));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  if (standalone || (!prompt && !ios)) return null;
  const install = () => (prompt ? void runInstall() : setOpen(true));
  return (
    <>
      <button type="button" onClick={install} data-testid="install-app" className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left transition active:bg-muted">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Download className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium">{prompt ? t.more.install : t.more.installIos}</div>
          <div className="truncate text-[13px] text-muted-foreground">{t.more.installHint}</div>
        </div>
        <ChevronRight className="size-4 text-muted-foreground" />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="mx-auto max-w-[480px]">
          <div className="px-5 pb-5 pt-2">
            <SheetTitle className="text-lg">{t.more.installIos}</SheetTitle>
            <SheetDescription className="mt-0.5">{t.more.installHint}</SheetDescription>
            <ol className="mt-5 space-y-3.5">
              {t.more.installIosSteps.map((step, i) => (
                <li key={i} className="flex items-start gap-3 text-[15px]">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">{i + 1}</span>
                  <span className="pt-0.5">
                    {step}
                    {i === 0 && <Share className="ml-1.5 inline size-4 align-[-2px] text-primary" aria-hidden />}
                  </span>
                </li>
              ))}
            </ol>
            <Button className="mt-6 w-full" size="lg" onClick={() => setOpen(false)}>
              {t.more.installDone}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
