import { firstName } from "@/lib/utils";
import { count, eq } from "drizzle-orm";
import { Building2, CheckCircle2, Clock, Users } from "lucide-react";
import { PageHeader, StatCard } from "@/components/ui/display";
import { db } from "@/server/db/client";
import { schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { getPlatformContext } from "@/server/context/platform";
import { greeting } from "@/lib/dates";

export default async function PlatformHome() {
  const ctx = await getPlatformContext();
  const [[total], [active], [onboarding], [people]] = await Promise.all([
    db.select({ n: count() }).from(schools),
    db.select({ n: count() }).from(schools).where(eq(schools.status, "active")),
    db.select({ n: count() }).from(schools).where(eq(schools.status, "onboarding")),
    db.select({ n: count() }).from(users),
  ]);
  return (
    <>
      <PageHeader eyebrow="Platform console" title={`${greeting()}, ${firstName(ctx.user.name)}`} description="Every school on VPS, at a glance." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Schools" value={total.n} icon={Building2} />
        <StatCard label="Live" value={active.n} icon={CheckCircle2} tone="success" />
        <StatCard label="Onboarding" value={onboarding.n} icon={Clock} tone="warning" />
        <StatCard label="People with an account" value={people.n.toLocaleString("en-IN")} icon={Users} tone="info" />
      </div>
    </>
  );
}
