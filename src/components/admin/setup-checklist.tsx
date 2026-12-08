"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2, PartyPopper, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/misc";
import { useCan } from "@/components/shell/permissions";
import { goLiveAction } from "@/server/core/platform/school-actions";
import { cn } from "@/lib/utils";

type Step = { key: string; title: string; description: string; href: string; required: boolean; permission: string; done: boolean; detail?: string };

/** Stage 2 of onboarding on the admin dashboard: guided steps, then "Go live". */
export function SetupChecklist({ schoolName, steps, requiredDone, requiredTotal, canGoLive }: { schoolName: string; steps: Step[]; requiredDone: number; requiredTotal: number; canGoLive: boolean }) {
  const router = useRouter();
  const can = useCan();
  const [confirm, setConfirm] = React.useState(false);
  const [pending, start] = React.useTransition();
  const next = steps.find((s) => !s.done && s.required) ?? steps.find((s) => !s.done);
  const pct = Math.round((requiredDone / requiredTotal) * 100);

  return (
    <section className="mb-6 overflow-hidden rounded-2xl border bg-card shadow-soft">
      <div className="brand-gradient relative px-6 py-5">
        <div className="absolute inset-0 bg-grid opacity-20" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex-1">
            <p className="text-xs font-medium uppercase tracking-wider opacity-80">Getting started</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">Set up {schoolName} in {requiredTotal} steps</h2>
            <p className="mt-1 text-sm opacity-85">Finish the required steps, then go live — teachers and parents get a welcome message.</p>
          </div>
          <div className="w-full sm:w-56">
            <div className="mb-1.5 flex justify-between text-xs font-medium">
              <span>
                {requiredDone} of {requiredTotal} done
              </span>
              <span>{pct}%</span>
            </div>
            <Progress value={pct} className="bg-white/25" indicatorClassName="bg-white" />
          </div>
        </div>
      </div>
      <ol className="grid divide-y md:grid-cols-2 md:divide-y-0">
        {steps.map((s, i) => {
          const isNext = next?.key === s.key;
          const allowed = can(s.permission);
          return (
            <li key={s.key} className={cn("flex items-start gap-3 border-b px-6 py-4 md:[&:nth-last-child(-n+2)]:border-b-0", isNext && "bg-primary/[0.04]")}>
              {s.done ? (
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" />
              ) : (
                <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold", isNext ? "border-primary text-primary" : "text-muted-foreground")}>
                  {i + 1}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className={cn("text-sm font-medium", s.done && "text-muted-foreground line-through decoration-muted-foreground/40")}>
                  {s.title}
                  {!s.required && <span className="ml-1.5 text-xs font-normal text-muted-foreground no-underline">optional</span>}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{s.detail ?? s.description}</p>
              </div>
              {!s.done && allowed && (
                <Button asChild size="sm" variant={isNext ? "default" : "ghost"}>
                  <Link href={s.href}>
                    {isNext ? "Start" : "Open"} <ArrowRight />
                  </Link>
                </Button>
              )}
            </li>
          );
        })}
      </ol>
      <div className="flex flex-col items-center gap-3 border-t bg-muted/30 px-6 py-4 sm:flex-row">
        <p className="flex-1 text-sm text-muted-foreground">
          {canGoLive ? (
            <span className="flex items-center gap-2 font-medium text-foreground">
              <PartyPopper className="size-4 text-success" /> Everything required is ready.
            </span>
          ) : (
            <>
              {requiredTotal - requiredDone} required {requiredTotal - requiredDone === 1 ? "step" : "steps"} left
              {next ? <> · next: <span className="font-medium text-foreground">{next.title}</span></> : null}
            </>
          )}
        </p>
        {can("settings.manage") && (
          <Button disabled={!canGoLive} onClick={() => setConfirm(true)} variant={canGoLive ? "success" : "outline"}>
            <Rocket /> Go live
          </Button>
        )}
      </div>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Go live now?</DialogTitle>
            <DialogDescription>Every teacher and parent with a mobile number on record gets a welcome message and can sign in straight away.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)}>
              Not yet
            </Button>
            <Button
              variant="success"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const res = await goLiveAction();
                  if (!res.ok) return void toast.error(res.error.message);
                  toast.success(`${schoolName} is live!`, { description: `Welcome sent to ${res.data.teachers} staff and ${res.data.parents} parents.` });
                  setConfirm(false);
                  router.refresh();
                })
              }
            >
              <Rocket /> Go live
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

