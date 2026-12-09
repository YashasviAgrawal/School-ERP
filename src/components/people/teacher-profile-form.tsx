"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { ChangeMobileDialog } from "./change-mobile-dialog";
import { confirmMyMobileChangeAction, requestMyMobileChangeAction, updateMyProfileAction } from "@/server/core/people/actions";
import { prettyMobile } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";

export function TeacherProfileForm({ initial, mobile }: { initial: { name: string; email: string; qualifications: string }; mobile: string | null }) {
  const router = useRouter();
  const P = useT().teacher.pf;
  const [v, setV] = React.useState(initial);
  const [open, setOpen] = React.useState(false);
  const [pending, start] = React.useTransition();
  const dirty = v.name !== initial.name || v.email !== initial.email || v.qualifications !== initial.qualifications;
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 rounded-2xl border bg-card p-4 shadow-soft">
        <Field label={P.name} hint={P.nameHint}>
          <Input value={v.name} onChange={(e) => setV((x) => ({ ...x, name: e.target.value }))} className="h-11" />
        </Field>
        <Field label={P.email} hint={P.optional}>
          <Input type="email" value={v.email} onChange={(e) => setV((x) => ({ ...x, email: e.target.value }))} className="h-11" />
        </Field>
        <Field label={P.qualifications}>
          <Input value={v.qualifications} onChange={(e) => setV((x) => ({ ...x, qualifications: e.target.value }))} placeholder={P.qualificationsPh} className="h-11" />
        </Field>
        <Button
          size="lg"
          disabled={!dirty}
          loading={pending}
          onClick={() =>
            start(async () => {
              const res = await updateMyProfileAction({ name: v.name, email: v.email || null, qualifications: v.qualifications || null });
              if (!res.ok) return void toast.error(res.error.message);
              toast.success(P.saved);
              router.refresh();
            })
          }
        >
          {P.save}
        </Button>
      </div>
      <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-3 rounded-2xl border bg-card p-4 text-left shadow-soft transition active:scale-[0.99]">
        <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Smartphone className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{P.changeMobile}</span>
          <span className="block text-sm text-muted-foreground">{mobile ? P.now(prettyMobile(mobile)) : P.signInWith}</span>
        </span>
      </button>
      <ChangeMobileDialog open={open} onOpenChange={setOpen} personName={v.name} currentMobile={mobile} self request={requestMyMobileChangeAction} confirm={confirmMyMobileChangeAction} />
    </div>
  );
}
