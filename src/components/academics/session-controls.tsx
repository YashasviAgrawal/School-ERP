"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRightLeft, CalendarPlus, Eye, MoreHorizontal, Pencil, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { createSessionAction, deleteSessionAction, makeCurrentAction, updateSessionAction } from "@/server/core/academics/actions";
import { selectSessionAction } from "@/server/auth/session-actions";

type SessionValues = { name: string; startDate: string; endDate: string };
export type SessionLite = SessionValues & { id: string; status: "upcoming" | "current" | "closed"; students: number; drafts: number };

function SessionForm({ open, onOpenChange, initial, sessionId, title, description }: { open: boolean; onOpenChange: (o: boolean) => void; initial: SessionValues; sessionId?: string; title: string; description: string }) {
  const router = useRouter();
  const [v, setV] = React.useState(initial);
  const [errors, setErrors] = React.useState<Record<string, string[] | undefined>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = sessionId ? await updateSessionAction(sessionId, v) : await createSessionAction(v);
      if (!res.ok) {
        setError(res.error.message);
        setErrors((res.error.details as Record<string, string[]>) ?? {});
        return;
      }
      toast.success(sessionId ? `Session ${v.name} updated` : `Session ${v.name} created`);
      onOpenChange(false);
      router.refresh();
    });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <Field label="Name" required hint="Usually the two years it spans." error={errors.name?.[0]}>
            <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="2027-28" autoFocus />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Starts" required error={errors.startDate?.[0]}>
              <Input type="date" value={v.startDate} onChange={(e) => setV({ ...v, startDate: e.target.value })} />
            </Field>
            <Field label="Ends" required error={errors.endDate?.[0]}>
              <Input type="date" value={v.endDate} onChange={(e) => setV({ ...v, endDate: e.target.value })} />
            </Field>
          </div>
          {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              {sessionId ? "Save" : "Create session"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewSessionButton({ suggestion, first }: { suggestion: SessionValues; first: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [key, setKey] = React.useState(0);
  return (
    <>
      <Button onClick={() => { setKey((k) => k + 1); setOpen(true); }}>
        <CalendarPlus /> {first ? "Create this year's session" : "New session"}
      </Button>
      <SessionForm
        key={key}
        open={open}
        onOpenChange={setOpen}
        initial={suggestion}
        title={first ? "Create your current session" : "New academic session"}
        description={first ? "Your first session becomes the current one straight away." : "New sessions start as upcoming. Prepare classes and promotions, then make it current."}
      />
    </>
  );
}

/** "View" switches the whole admin panel (session picker) to this session. */
export function ViewSessionButton({ sessionId, label = "Open", href = "/admin/academics/classes" }: { sessionId: string; label?: string; href?: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      loading={pending}
      onClick={() =>
        start(async () => {
          await selectSessionAction(sessionId);
          router.push(href);
          router.refresh();
        })
      }
    >
      <Eye /> {label}
    </Button>
  );
}

export function SessionActions({ session, canRollover, current }: { session: SessionLite; canRollover: boolean; current: SessionLite | null }) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<null | "edit" | "current" | "delete">(null);
  const [, start] = React.useTransition();
  const view = () =>
    start(async () => {
      await selectSessionAction(session.id);
      router.push("/admin/academics/classes");
      router.refresh();
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${session.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem onSelect={view}>
            <Eye /> Work in this session
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("edit")}>
            <Pencil /> Edit name &amp; dates
          </DropdownMenuItem>
          {session.status === "upcoming" && canRollover && (
            <DropdownMenuItem onSelect={() => setDialog("current")}>
              <Sparkles /> Make current
            </DropdownMenuItem>
          )}
          {session.status === "upcoming" && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem tone="danger" onSelect={() => setDialog("delete")}>
                <Trash2 /> Delete session
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <SessionForm
        key={`${session.id}-${dialog}`}
        open={dialog === "edit"}
        onOpenChange={(o) => setDialog(o ? "edit" : null)}
        initial={{ name: session.name, startDate: session.startDate, endDate: session.endDate }}
        sessionId={session.id}
        title={`Edit ${session.name}`}
        description={session.status === "closed" ? "This session is closed. The change is written to the audit log." : "Dates decide which session a day belongs to."}
      />
      <MakeCurrentDialog open={dialog === "current"} onOpenChange={(o) => setDialog(o ? "current" : null)} session={session} current={current} />
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(o) => setDialog(o ? "delete" : null)}
        title={`Delete ${session.name}?`}
        description="Its sections, subjects and draft teacher assignments are removed too. Sessions with students can't be deleted."
        tone="danger"
        confirmLabel="Delete session"
        onConfirm={async () => {
          const res = await deleteSessionAction(session.id);
          if (res.ok) {
            toast.success(`${session.name} deleted`);
            router.refresh();
          }
          return res;
        }}
      />
    </>
  );
}

export function MakeCurrentDialog({
  open,
  onOpenChange,
  session,
  current,
  undecided = 0,
  redirectTo,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  session: SessionLite;
  current: SessionLite | null;
  undecided?: number;
  redirectTo?: string;
}) {
  const router = useRouter();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Make ${session.name} the current session?`}
      description="Everyone starts working in it at once — attendance, homework and timetables use the current session."
      confirmLabel={`Make ${session.name} current`}
      icon={<ArrowRightLeft />}
      onConfirm={async () => {
        const res = await makeCurrentAction(session.id);
        if (res.ok) {
          toast.success(`${session.name} is now the current session`, { description: res.data.closed ? `${res.data.closed} is closed and read-only.` : undefined });
          await selectSessionAction(session.id);
          if (redirectTo) router.push(redirectTo);
          router.refresh();
        }
        return res;
      }}
    >
      <ul className="grid gap-2 rounded-xl border bg-muted/40 p-3 text-sm">
        {current && (
          <li className="flex gap-2">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground" />
            <span>
              <b>{current.name}</b> closes and becomes read-only. Its records stay available in the session picker.
            </span>
          </li>
        )}
        <li className="flex gap-2">
          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-success" />
          <span>Promotion, detention and leaving decisions take effect. Students who finish school become alumni.</span>
        </li>
        {session.drafts > 0 && (
          <li className="flex gap-2">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-info" />
            <span>{session.drafts} draft teacher assignments become active.</span>
          </li>
        )}
        {undecided > 0 && (
          <li className="flex gap-2 text-[color-mix(in_oklch,var(--warning)_75%,black)]">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning" />
            <span>
              {undecided} student{undecided === 1 ? " has" : "s have"} no decision yet and won&apos;t be placed in a section of {session.name}.
            </span>
          </li>
        )}
      </ul>
    </ConfirmDialog>
  );
}
