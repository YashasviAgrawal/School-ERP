"use client";

import * as React from "react";
import { LogOut } from "lucide-react";
import type { PlatformSchoolDetail, SignedOutEveryone } from "@erp/contracts";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Textarea,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";

/**
 * Breach response (docs/operations.md, "Breach response"): end every sign-in
 * at the school at once. Super admins only; the reason goes into the school's
 * visits log and audit log.
 */
export function SignOutCard({ school, onChanged }: { school: PlatformSchoolDetail; onChanged: (s: PlatformSchoolDetail) => void }) {
  const { is } = useSession();
  const [open, setOpen] = React.useState(false);
  return (
    <Card>
      <CardHeader className="block">
        <CardTitle>Sign everyone out</CardTitle>
        <CardDescription className="mt-1">
          For a suspected leak, or a lost phone or laptop that is still signed in. Everyone at the school goes back to the sign-in screen at once, in the admin
          panel and the apps. Nothing else changes: they sign in again as usual.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        {is("super_admin") ? (
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            <LogOut /> Sign everyone out
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">Only super admins can do this.</p>
        )}
        <p className="text-xs text-muted-foreground">{school.signedOutAt ? `Last done ${formatDateTime(school.signedOutAt)}` : "Never done for this school"}</p>
      </CardContent>
      <SignOutDialog school={school} open={open} onClose={() => setOpen(false)} onChanged={onChanged} />
    </Card>
  );
}

function SignOutDialog({
  school,
  open,
  onClose,
  onChanged,
}: {
  school: PlatformSchoolDetail;
  open: boolean;
  onClose: () => void;
  onChanged: (s: PlatformSchoolDetail) => void;
}) {
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setReason("");
      setError(null);
    }
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 5) return setError("Say why, in a few words. The school's admins can see it.");
    setBusy(true);
    try {
      const r = await api.post<SignedOutEveryone>(`/platform/schools/${school.id}/sign-out-everyone`, { reason });
      onChanged({ ...school, signedOutAt: r.signedOutAt });
      toast.success(`${school.name}: everyone signed out`, {
        description: r.sessions === 1 ? "1 open sign-in ended." : `${r.sessions} open sign-ins ended.`,
      });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Sign everyone at {school.name} out?</DialogTitle>
            <DialogDescription>
              Every open sign-in ends now: the school&apos;s admins, teachers, parents and students. Anyone using the admin panel or the app sees the sign-in
              screen on their next tap.
            </DialogDescription>
          </DialogHeader>
          <Field label="Reason" hint="Kept in the school's visits log and audit log." error={error}>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              maxLength={300}
              placeholder="Office laptop stolen with the admin panel open: ticket 91"
              autoFocus
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" loading={busy}>
              Sign everyone out
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
