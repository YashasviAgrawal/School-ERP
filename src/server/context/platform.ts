import { cache } from "react";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import "@/server/bootstrap";
import { db } from "@/server/db/client";
import { platformStaff, users } from "@/server/core/identity/schema";
import { PLATFORM_ROLES, type PlatformPermission } from "@/server/core/rbac/registry";
import { Errors } from "@/server/core/http/errors";
import { requireClaims } from "@/server/auth/web";

export const getPlatformContext = cache(async () => {
  const claims = await requireClaims("platform");
  const [user] = await db.select().from(users).where(eq(users.id, claims.sub));
  const [member] = await db.select().from(platformStaff).where(eq(platformStaff.userId, claims.sub));
  if (!user || !member?.active) redirect("/platform/login");
  const role = PLATFORM_ROLES[member.role];
  const permissions = new Set<PlatformPermission>(role.permissions);
  return { claims, user, role: { key: member.role, ...role }, can: (p: PlatformPermission) => permissions.has(p) };
});

export type PlatformContext = Awaited<ReturnType<typeof getPlatformContext>>;

export function assertPlatform(ctx: PlatformContext, p: PlatformPermission) {
  if (!ctx.can(p)) throw Errors.forbidden();
}
