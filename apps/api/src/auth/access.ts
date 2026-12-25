import { Inject, Injectable } from "@nestjs/common";
import { HttpStatus } from "@nestjs/common";
import { type Audience, type GrantScope, type Permission, inPlan, schoolModules } from "@erp/contracts";
import { effectivePermissions } from "@erp/db";
import { AppError } from "../common/errors";
import { DB, type Db, type Tx } from "../db/db.module";

/**
 * Who is calling, as every school route sees it. Built on each request from
 * the database (not only the token), so a suspended membership, a changed
 * role or a downgraded plan takes effect at once.
 */
export type SchoolAccess = {
  kind: "school";
  userId: string;
  schoolId: string;
  membershipId: string;
  roleId: string;
  roleKey: string | null;
  roleName: string;
  audience: Audience;
  /** the signed-in device's token family (null for tokens made without one) */
  familyId: string | null;
  /** the app the sign-in started in (its brand), which decides the schools it may reach; null for the admin panel */
  appBrand?: string | null;
  /** signed in with a temporary password: most routes wait until they choose their own */
  mustChangePassword: boolean;
  /** effective permissions: the role's grants that the school's plan includes */
  permissions: Partial<Record<Permission, GrantScope>>;
  /** every grant of the role, in the plan or not (to explain "not in your plan") */
  granted: string[];
  modules: string[];
};

export type PlatformAccess = {
  kind: "platform";
  platformUserId: string;
  role: "super_admin" | "onboarding" | "support";
  email: string;
  name: string;
  mustChangePassword: boolean;
  /** the console sign-in's token family */
  familyId?: string | null;
};

export const can = (a: SchoolAccess, p: Permission) => a.permissions[p] !== undefined;

/** "all" (every class) or "assigned" (own classes only), or null when not granted. */
export const scopeOf = (a: SchoolAccess, p: Permission): GrantScope | null => a.permissions[p] ?? null;

export const schoolPaused = () =>
  new AppError("SCHOOL_PAUSED", "This school's account is paused. Please contact the school office or support.", HttpStatus.FORBIDDEN);

@Injectable()
export class AccessService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * The membership as it is now, or null when it no longer works (removed, suspended, person deactivated, or
   * signed out by the platform after `issuedAt`, the access token's issue time in seconds).
   */
  async school(ids: { userId: string; schoolId: string; membershipId: string; familyId?: string | null; issuedAt?: number }): Promise<SchoolAccess | null> {
    return this.db.school(ids.schoolId, (tx) => this.load(tx, ids), { userId: ids.userId });
  }

  async load(tx: Tx, ids: { userId: string; schoolId: string; membershipId: string; familyId?: string | null; issuedAt?: number }): Promise<SchoolAccess | null> {
    // one after the other: a transaction is one connection
    const m = await tx.membership.findFirst({
      where: { id: ids.membershipId, schoolId: ids.schoolId, userId: ids.userId, status: "active" },
      include: { role: { include: { permissions: { select: { permission: true, scope: true } } } }, user: { select: { active: true, mustChangePassword: true } } },
    });
    const school = await tx.school.findUnique({
      where: { id: ids.schoolId },
      select: { status: true, customModules: true, signedOutAt: true, plan: { select: { modules: { select: { module: true } } } } },
    });
    if (!m || !m.user.active || !school) return null;
    // the platform signed everyone out (a suspected leak): a token from before then ends now, not when it expires
    if (ids.issuedAt !== undefined && school.signedOutAt && ids.issuedAt * 1000 < school.signedOutAt.getTime()) return null;
    if (school.status === "suspended" || school.status === "archived") throw schoolPaused();
    // features picked by hand for this school win over its plan's
    const modules = schoolModules(school.customModules, school.plan?.modules.map((x) => x.module) ?? []);
    return {
      kind: "school",
      userId: ids.userId,
      schoolId: ids.schoolId,
      membershipId: m.id,
      roleId: m.roleId,
      roleKey: m.role.key,
      roleName: m.role.name,
      audience: m.role.audience,
      familyId: ids.familyId ?? null,
      mustChangePassword: m.user.mustChangePassword,
      permissions: effectivePermissions(m.role.permissions, modules) as SchoolAccess["permissions"],
      granted: m.role.permissions.map((p) => p.permission),
      modules,
    };
  }

  async platform(platformUserId: string): Promise<PlatformAccess | null> {
    const u = await this.db.platform((tx) =>
      tx.platformUser.findUnique({ where: { id: platformUserId }, select: { id: true, role: true, email: true, name: true, active: true, mustChangePassword: true } }),
    );
    if (!u?.active) return null;
    return { kind: "platform", platformUserId: u.id, role: u.role, email: u.email, name: u.name, mustChangePassword: u.mustChangePassword };
  }
}

/** Is a permission held by the role but outside the school's plan? */
export function blockedByPlan(a: SchoolAccess, p: Permission) {
  return a.granted.includes(p) && !inPlan(p, a.modules);
}
