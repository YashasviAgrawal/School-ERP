"use client";
import { useRouter } from "next/navigation";
import { KeyRound, LogOut, Mail } from "lucide-react";
import { PLATFORM_ROLE_LABEL } from "@erp/contracts";
import { Avatar, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader, toast } from "@erp/ui";
import { useSession } from "@/lib/session";
import { PlatformRoleBadge } from "./bits";
import { PasswordForm } from "./password-form";

export function Account() {
  const s = useSession();
  const router = useRouter();
  const me = s.me;
  if (!me) return null;
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader eyebrow="Platform" title="Your account" />
      <Card>
        <CardContent className="flex flex-wrap items-center gap-4 p-6">
          <Avatar name={me.name} className="size-14 text-lg" />
          <div className="min-w-0 flex-1">
            <div className="text-lg font-semibold">{me.name}</div>
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Mail className="size-3.5" /> {me.email}
            </div>
          </div>
          <div className="text-right">
            <PlatformRoleBadge role={me.role} />
            <div className="mt-1 max-w-56 text-xs text-muted-foreground">{PLATFORM_ROLE_LABEL[me.role].description}</div>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="block">
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-muted-foreground" /> Change password
          </CardTitle>
          <CardDescription className="mt-1">Changing it signs you out of the console on your other devices. Your authenticator stays the same.</CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <PasswordForm onDone={() => toast.success("Password changed")} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-4 space-y-0">
          <div>
            <CardTitle>Sign out</CardTitle>
            <CardDescription className="mt-1">Lost your phone with the authenticator? Ask a super admin to reset your sign-in.</CardDescription>
          </div>
          <Button
            variant="outline"
            onClick={async () => {
              await s.signOut();
              router.replace("/sign-in");
            }}
          >
            <LogOut /> Sign out
          </Button>
        </CardHeader>
      </Card>
    </div>
  );
}
