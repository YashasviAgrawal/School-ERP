"use client";
import { KeyRound, Mail, Smartphone, UserRound } from "lucide-react";
import { formatPhone, type IssuedCredentials } from "@erp/contracts";
import { cn } from "@erp/ui";
import { CopyButton, Note } from "./bits";

/** The message to send the person, with everything they need to sign in. */
export function credentialsMessage(c: IssuedCredentials, where: { schoolName: string; adminUrl: string }) {
  const login = c.email ?? formatPhone(c.phone);
  return [
    `Hello ${c.name.split(" ")[0]},`,
    "",
    `Your admin account for ${where.schoolName} is ready.`,
    `Sign in at ${where.adminUrl}`,
    `Email or mobile: ${login}`,
    c.temporaryPassword ? `Temporary password: ${c.temporaryPassword}` : "Password: the one you already use",
    "",
    c.temporaryPassword ? "You'll be asked to choose your own password when you first sign in." : "",
  ]
    .filter((l, i, all) => !(l === "" && i === all.length - 1))
    .join("\n");
}

/**
 * A temporary password, shown once: the console never shows it again. Big,
 * easy to read out over the phone, with a copy button and a ready message.
 */
export function CredentialsCard({
  credentials: c,
  schoolName,
  adminUrl,
  className,
}: {
  credentials: IssuedCredentials;
  schoolName: string;
  adminUrl: string;
  className?: string;
}) {
  return (
    <div className={cn("space-y-4 rounded-2xl border bg-card p-5 shadow-soft", className)}>
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <Line icon={UserRound} label="Name" value={c.name} />
        {c.email && <Line icon={Mail} label="Email" value={c.email} />}
        {c.phone && <Line icon={Smartphone} label="Mobile" value={formatPhone(c.phone)} />}
      </div>
      {c.temporaryPassword ? (
        <div className="rounded-xl border border-primary-ink/20 bg-primary/5 p-4">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-primary-ink">
            <KeyRound className="size-3.5" /> Temporary password
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <code className="select-all font-mono text-2xl font-semibold tracking-wide">{c.temporaryPassword}</code>
            <CopyButton text={c.temporaryPassword} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Shown only now. They choose their own password when they first sign in.</p>
        </div>
      ) : (
        <Note tone="info" title="They already have an account">
          {c.name.split(" ")[0]} signs in with the password they already use.
        </Note>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <span className="text-xs text-muted-foreground">Send it by WhatsApp or SMS, not by email to a shared inbox.</span>
        <CopyButton text={credentialsMessage(c, { schoolName, adminUrl })} label="Copy message" variant="default" />
      </div>
    </div>
  );
}

function Line({ icon: Icon, label, value }: { icon: typeof Mail; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="size-4" />
      </div>
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="truncate font-medium">{value}</div>
      </div>
    </div>
  );
}
