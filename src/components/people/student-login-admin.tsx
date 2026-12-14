"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { turnOffStudentLoginAction } from "@/server/core/people/actions";

/**
 * The student's own login on the admin profile (doc: "Student (optional, senior classes) ·
 * Admission number + password set by the parent"). Parents set it up; the office can see it
 * and turn it off.
 */
export function StudentLoginBox({
  studentId,
  firstName,
  on,
  detail,
  canManage,
}: {
  studentId: string;
  firstName: string;
  on: boolean;
  /** one or two plain sentences: how it stands */
  detail: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [confirm, setConfirm] = React.useState(false);
  return (
    <div data-testid="student-login-admin" className="mt-6 flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-soft sm:flex-row sm:items-center">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <KeyRound className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 font-medium">
          Student login <Badge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</Badge>
        </p>
        <p className="mt-0.5 text-sm text-muted-foreground">{detail}</p>
      </div>
      {on && canManage && (
        <Button variant="outline" className="text-danger" onClick={() => setConfirm(true)}>
          Turn off
        </Button>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Turn off ${firstName}'s login?`}
        description={`${firstName} is signed out on every phone. A parent can set a new password from the parent app.`}
        confirmLabel="Turn off"
        tone="danger"
        onConfirm={async () => {
          const res = await turnOffStudentLoginAction(studentId);
          if (res.ok) {
            toast.success(`${firstName}'s login is off`);
            setConfirm(false);
            router.refresh();
          }
          return res;
        }}
      />
    </div>
  );
}
