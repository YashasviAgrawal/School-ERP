import { and, asc, count, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { audit } from "@/server/core/audit";
import { Errors } from "@/server/core/http/errors";
import { users } from "@/server/core/identity/schema";
import { staff } from "@/server/core/people/schema";
import { classes, sections, subjects } from "@/server/core/academics/schema";
import { rolePermissions, roles, userRoles } from "./schema";
import { ALL_PERMISSIONS, ASSIGNED_RULE_TEXT, DEFAULT_ROLES, MODULES, PERMISSION_INDEX } from "./registry";
import { loadPermissionSet } from "./engine";
import type { PermissionScope } from "./types";

/** Who is making a change (for audit and self-lockout checks). */
export type Actor = { schoolId: string; userId: string; name: string; ip?: string | null };

const SYSTEM_ORDER = DEFAULT_ROLES.map((r) => r.systemKey as string);

export const roleInput = z.object({
  name: z.string().trim().min(2, "Give the role a name (at least 2 letters).").max(40, "Keep the name under 40 characters."),
  description: z.string().trim().max(200).optional().nullable(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour."),
});
export type RoleInput = z.infer<typeof roleInput>;

function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success) {
    const first = r.error.issues[0];
    throw Errors.validation(first?.message ?? "Some fields are invalid.", r.error.flatten().fieldErrors);
  }
  return r.data;
}

/* ------------------------------------------------------------------ reads */

export type RoleSummary = {
  id: string;
  name: string;
  description: string | null;
  color: string;
  isSystem: boolean;
  systemKey: string | null;
  permissionCount: number;
  memberCount: number;
  members: { userId: string; name: string; photoUrl: string | null }[];
};

export async function listRoles(tx: Tx, schoolId: string): Promise<RoleSummary[]> {
  const roleRows = await tx.select().from(roles).where(eq(roles.schoolId, schoolId));
  const known = ALL_PERMISSIONS.map((p) => p.key);
  const permCounts = await tx
    .select({ roleId: rolePermissions.roleId, n: count() })
    .from(rolePermissions)
    .where(and(eq(rolePermissions.schoolId, schoolId), inArray(rolePermissions.permissionKey, known)))
    .groupBy(rolePermissions.roleId);
  const memberRows = await tx
    .select({ roleId: userRoles.roleId, userId: users.id, name: users.name, photoUrl: users.photoUrl })
    .from(userRoles)
    .innerJoin(users, eq(users.id, userRoles.userId))
    .innerJoin(staff, and(eq(staff.schoolId, userRoles.schoolId), eq(staff.userId, userRoles.userId)))
    .where(and(eq(userRoles.schoolId, schoolId), eq(staff.status, "active"), isNull(staff.deletedAt)))
    .orderBy(asc(users.name));
  const counts = new Map(permCounts.map((r) => [r.roleId, r.n]));
  return roleRows
    .map((r) => {
      const members = memberRows.filter((m) => m.roleId === r.id);
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        color: r.color,
        isSystem: r.isSystem,
        systemKey: r.systemKey,
        permissionCount: r.systemKey === "principal" ? ALL_PERMISSIONS.length : (counts.get(r.id) ?? 0),
        memberCount: members.length,
        members: members.slice(0, 6).map(({ userId, name, photoUrl }) => ({ userId, name, photoUrl })),
      };
    })
    .sort((a, b) => {
      const ai = a.systemKey ? SYSTEM_ORDER.indexOf(a.systemKey) : 99;
      const bi = b.systemKey ? SYSTEM_ORDER.indexOf(b.systemKey) : 99;
      return ai - bi || a.name.localeCompare(b.name);
    });
}

async function loadRole(tx: Tx, schoolId: string, roleId: string) {
  if (!z.string().uuid().safeParse(roleId).success) throw Errors.notFound("Role");
  const [role] = await tx.select().from(roles).where(and(eq(roles.schoolId, schoolId), eq(roles.id, roleId)));
  if (!role) throw Errors.notFound("Role");
  return role;
}

async function roleGrants(tx: Tx, schoolId: string, roleId: string, systemKey?: string | null) {
  if (systemKey === "principal") return Object.fromEntries(ALL_PERMISSIONS.map((p) => [p.key, "school" as PermissionScope]));
  const rows = await tx
    .select({ key: rolePermissions.permissionKey, scope: rolePermissions.scope })
    .from(rolePermissions)
    .where(and(eq(rolePermissions.schoolId, schoolId), eq(rolePermissions.roleId, roleId)));
  return Object.fromEntries(rows.filter((r) => PERMISSION_INDEX.has(r.key)).map((r) => [r.key, r.scope])) as Record<string, PermissionScope>;
}

export async function getRoleDetail(tx: Tx, schoolId: string, roleId: string) {
  const role = await loadRole(tx, schoolId, roleId);
  const grants = await roleGrants(tx, schoolId, role.id, role.systemKey);
  const members = await tx
    .select({ userId: users.id, name: users.name, photoUrl: users.photoUrl, designation: staff.designation, employeeNo: staff.employeeNo })
    .from(userRoles)
    .innerJoin(users, eq(users.id, userRoles.userId))
    .innerJoin(staff, and(eq(staff.schoolId, userRoles.schoolId), eq(staff.userId, userRoles.userId)))
    .where(and(eq(userRoles.schoolId, schoolId), eq(userRoles.roleId, role.id), eq(staff.status, "active"), isNull(staff.deletedAt)))
    .orderBy(asc(users.name));
  return { role, grants, members, locked: role.systemKey === "principal" };
}

export type StaffAccessRow = {
  userId: string;
  staffId: string;
  name: string;
  photoUrl: string | null;
  employeeNo: string;
  designation: string;
  roleIds: string[];
};

export async function listStaffAccess(tx: Tx, schoolId: string): Promise<StaffAccessRow[]> {
  const rows = await tx
    .select({ userId: users.id, staffId: staff.id, name: users.name, photoUrl: users.photoUrl, employeeNo: staff.employeeNo, designation: staff.designation })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(staff.schoolId, schoolId), eq(staff.status, "active"), isNull(staff.deletedAt)))
    .orderBy(asc(users.name));
  const links = await tx.select({ userId: userRoles.userId, roleId: userRoles.roleId }).from(userRoles).where(eq(userRoles.schoolId, schoolId));
  return rows.map((r) => ({ ...r, roleIds: links.filter((l) => l.userId === r.userId).map((l) => l.roleId) }));
}

/** What a person can actually do, why, and on which data — the "effective permissions" preview. */
export async function effectiveAccess(tx: Tx, schoolId: string, userId: string, sessionId: string | null) {
  const [member] = await tx
    .select({ staffId: staff.id, name: users.name, photoUrl: users.photoUrl, designation: staff.designation, employeeNo: staff.employeeNo, mobile: users.mobile })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(staff.schoolId, schoolId), eq(staff.userId, userId), isNull(staff.deletedAt)));
  if (!member) throw Errors.notFound("Staff member");
  const perms = await loadPermissionSet(tx, schoolId, userId, sessionId);
  const myRoles = await tx
    .select({ id: roles.id, name: roles.name, color: roles.color, systemKey: roles.systemKey })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(eq(userRoles.schoolId, schoolId), eq(userRoles.userId, userId)));
  const via = new Map<string, { name: string; color: string; scope: PermissionScope }[]>();
  for (const r of myRoles) {
    const g = await roleGrants(tx, schoolId, r.id, r.systemKey);
    for (const [key, scope] of Object.entries(g)) via.set(key, [...(via.get(key) ?? []), { name: r.name, color: r.color, scope }]);
  }

  // Assignment summary in words: "Class teacher of 7-B", "Mathematics in 6-A, 6-B".
  const sectionIds = [...new Set([...perms.assignments.classTeacherOf, ...perms.assignments.subjectsBySection.keys()])];
  const labels = new Map<string, string>();
  const order = new Map<string, number>();
  if (sectionIds.length) {
    const rows = await tx
      .select({ id: sections.id, name: sections.name, short: classes.shortName, ord: classes.displayOrder })
      .from(sections)
      .innerJoin(classes, eq(classes.id, sections.classId))
      .where(inArray(sections.id, sectionIds));
    for (const r of rows) {
      labels.set(r.id, `${r.short}-${r.name}`);
      order.set(r.id, r.ord * 100 + r.name.charCodeAt(0));
    }
  }
  const subjectIds = [...perms.assignments.subjectsBySection.values()].flatMap((s) => [...s]);
  const subjectNames = new Map(
    subjectIds.length ? (await tx.select({ id: subjects.id, name: subjects.name }).from(subjects).where(inArray(subjects.id, subjectIds))).map((s) => [s.id, s.name]) : [],
  );
  const bySubject = new Map<string, string[]>();
  for (const [sectionId, subs] of perms.assignments.subjectsBySection)
    for (const s of subs) {
      const name = subjectNames.get(s) ?? "Subject";
      bySubject.set(name, [...(bySubject.get(name) ?? []), sectionId]);
    }
  const sortSections = (ids: string[]) => ids.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)).map((id) => labels.get(id) ?? "?");

  return {
    member,
    roles: myRoles,
    canUseAdminPanel: perms.canUseAdminPanel(),
    assignments: {
      classTeacherOf: sortSections([...perms.assignments.classTeacherOf]),
      subjects: [...bySubject.entries()].map(([subject, ids]) => ({ subject, sections: sortSections(ids) })).sort((a, b) => a.subject.localeCompare(b.subject)),
    },
    modules: MODULES.filter((m) => !m.comingSoon).map((m) => ({
      key: m.key,
      name: m.name,
      icon: m.icon,
      enabled: perms.moduleEnabled(m.key),
      permissions: m.permissions.map((p) => {
        const scope = perms.grants.get(p.key) ?? null;
        return {
          key: p.key,
          label: p.label,
          scope,
          effective: perms.has(p.key),
          rule: scope === "assigned" && p.assigned ? ASSIGNED_RULE_TEXT[p.assigned] : null,
          via: via.get(p.key) ?? [],
        };
      }),
    })),
  };
}

/* ----------------------------------------------------------------- guards */

/** At least one active staff member must keep "Manage roles & permissions". */
export async function assertSomeoneManagesRoles(tx: Tx, schoolId: string) {
  const [r] = await tx
    .select({ n: sql<number>`count(distinct ${userRoles.userId})::int` })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .innerJoin(staff, and(eq(staff.schoolId, userRoles.schoolId), eq(staff.userId, userRoles.userId)))
    .leftJoin(rolePermissions, and(eq(rolePermissions.roleId, roles.id), eq(rolePermissions.permissionKey, "roles.manage"), eq(rolePermissions.scope, "school")))
    .where(
      and(
        eq(userRoles.schoolId, schoolId),
        eq(staff.status, "active"),
        isNull(staff.deletedAt),
        or(eq(roles.systemKey, "principal"), sql`${rolePermissions.roleId} is not null`),
      ),
    );
  if (!r || r.n < 1)
    throw Errors.conflict("LAST_ROLE_MANAGER", "At least one person must keep access to Roles & permissions. Give it to someone else first.");
}

async function assertNotSelfLockout(tx: Tx, actor: Actor) {
  const perms = await loadPermissionSet(tx, actor.schoolId, actor.userId, null);
  if (!perms.has("roles.manage"))
    throw Errors.conflict("SELF_LOCKOUT", "This change would remove your own access to Roles & permissions. Ask another principal to make it.");
}

async function assertNameFree(tx: Tx, schoolId: string, name: string, exceptId?: string) {
  const [dupe] = await tx
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.schoolId, schoolId), sql`lower(${roles.name}) = lower(${name})`, exceptId ? ne(roles.id, exceptId) : undefined));
  if (dupe) throw Errors.conflict("ROLE_NAME_TAKEN", `A role called “${name}” already exists.`);
}

/* ---------------------------------------------------------------- writes */

export async function createRole(tx: Tx, actor: Actor, raw: RoleInput & { copyFromRoleId?: string | null }) {
  const input = parse(roleInput, raw);
  await assertNameFree(tx, actor.schoolId, input.name);
  const [role] = await tx
    .insert(roles)
    .values({ schoolId: actor.schoolId, name: input.name, description: input.description || null, color: input.color })
    .returning();
  let copied: Record<string, PermissionScope> = {};
  if (raw.copyFromRoleId) {
    const source = await loadRole(tx, actor.schoolId, raw.copyFromRoleId);
    copied = await roleGrants(tx, actor.schoolId, source.id, source.systemKey);
    const values = Object.entries(copied).map(([permissionKey, scope]) => ({ schoolId: actor.schoolId, roleId: role.id, permissionKey, scope }));
    if (values.length) await tx.insert(rolePermissions).values(values);
  }
  await audit(tx, {
    schoolId: actor.schoolId,
    actorId: actor.userId,
    actorName: actor.name,
    surface: "admin",
    action: "role.created",
    entity: "role",
    entityId: role.id,
    summary: `Created role “${role.name}”${raw.copyFromRoleId ? ` (copied ${Object.keys(copied).length} permissions)` : ""}`,
    after: { ...input, permissions: copied },
    ip: actor.ip,
  });
  return role;
}

export async function updateRole(tx: Tx, actor: Actor, roleId: string, raw: RoleInput) {
  const role = await loadRole(tx, actor.schoolId, roleId);
  const input = parse(roleInput, raw);
  await assertNameFree(tx, actor.schoolId, input.name, role.id);
  await tx.update(roles).set({ name: input.name, description: input.description || null, color: input.color }).where(eq(roles.id, role.id));
  await audit(tx, {
    schoolId: actor.schoolId,
    actorId: actor.userId,
    actorName: actor.name,
    surface: "admin",
    action: "role.updated",
    entity: "role",
    entityId: role.id,
    summary: `Updated role “${input.name}”`,
    before: { name: role.name, description: role.description, color: role.color },
    after: input,
    ip: actor.ip,
  });
}

export async function setRolePermissions(tx: Tx, actor: Actor, roleId: string, grants: Record<string, PermissionScope>) {
  const role = await loadRole(tx, actor.schoolId, roleId);
  if (role.systemKey === "principal") throw Errors.conflict("ROLE_LOCKED", "The Principal role always has every permission.");
  for (const [key, scope] of Object.entries(grants)) {
    const def = PERMISSION_INDEX.get(key);
    if (!def) throw Errors.validation(`Unknown permission “${key}”.`);
    if (scope !== "school" && scope !== "assigned") throw Errors.validation(`Invalid scope for ${def.label}.`);
    if (scope === "assigned" && !def.assigned) throw Errors.validation(`“${def.label}” can only be given for the whole school.`);
  }
  const before = await roleGrants(tx, actor.schoolId, role.id);
  await tx.delete(rolePermissions).where(and(eq(rolePermissions.schoolId, actor.schoolId), eq(rolePermissions.roleId, role.id)));
  const values = Object.entries(grants).map(([permissionKey, scope]) => ({ schoolId: actor.schoolId, roleId: role.id, permissionKey, scope }));
  if (values.length) await tx.insert(rolePermissions).values(values);
  await assertSomeoneManagesRoles(tx, actor.schoolId);
  await assertNotSelfLockout(tx, actor);

  const added = Object.keys(grants).filter((k) => !before[k]);
  const removed = Object.keys(before).filter((k) => !grants[k]);
  const rescoped = Object.keys(grants).filter((k) => before[k] && before[k] !== grants[k]);
  const parts = [added.length && `+${added.length} added`, removed.length && `−${removed.length} removed`, rescoped.length && `${rescoped.length} scope changed`].filter(Boolean);
  await audit(tx, {
    schoolId: actor.schoolId,
    actorId: actor.userId,
    actorName: actor.name,
    surface: "admin",
    action: "role.permissions_changed",
    entity: "role",
    entityId: role.id,
    summary: `Changed permissions of “${role.name}”${parts.length ? ` (${parts.join(", ")})` : ""}`,
    before,
    after: grants,
    ip: actor.ip,
  });
  return { added: added.length, removed: removed.length, rescoped: rescoped.length };
}

export async function deleteRole(tx: Tx, actor: Actor, roleId: string) {
  const role = await loadRole(tx, actor.schoolId, roleId);
  if (role.isSystem) throw Errors.conflict("SYSTEM_ROLE", "Built-in roles can't be deleted. You can change their permissions instead.");
  const [m] = await tx.select({ n: count() }).from(userRoles).where(and(eq(userRoles.schoolId, actor.schoolId), eq(userRoles.roleId, role.id)));
  const before = await roleGrants(tx, actor.schoolId, role.id);
  await tx.delete(roles).where(and(eq(roles.schoolId, actor.schoolId), eq(roles.id, role.id)));
  await assertSomeoneManagesRoles(tx, actor.schoolId);
  await assertNotSelfLockout(tx, actor);
  await audit(tx, {
    schoolId: actor.schoolId,
    actorId: actor.userId,
    actorName: actor.name,
    surface: "admin",
    action: "role.deleted",
    entity: "role",
    entityId: role.id,
    summary: `Deleted role “${role.name}”${m?.n ? ` (removed from ${m.n} ${m.n === 1 ? "person" : "people"})` : ""}`,
    before: { name: role.name, permissions: before },
    ip: actor.ip,
  });
}

export async function setStaffRoles(tx: Tx, actor: Actor, userId: string, roleIds: string[]) {
  const [member] = await tx
    .select({ name: users.name })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(staff.schoolId, actor.schoolId), eq(staff.userId, userId), isNull(staff.deletedAt)));
  if (!member) throw Errors.notFound("Staff member");
  const unique = [...new Set(roleIds)];
  const valid = unique.length ? await tx.select({ id: roles.id, name: roles.name }).from(roles).where(and(eq(roles.schoolId, actor.schoolId), inArray(roles.id, unique))) : [];
  if (valid.length !== unique.length) throw Errors.validation("One of the roles no longer exists. Refresh and try again.");
  const before = await tx
    .select({ id: roles.id, name: roles.name })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(eq(userRoles.schoolId, actor.schoolId), eq(userRoles.userId, userId)));
  await tx.delete(userRoles).where(and(eq(userRoles.schoolId, actor.schoolId), eq(userRoles.userId, userId)));
  if (unique.length) await tx.insert(userRoles).values(unique.map((roleId) => ({ schoolId: actor.schoolId, userId, roleId })));
  await assertSomeoneManagesRoles(tx, actor.schoolId);
  if (userId === actor.userId) await assertNotSelfLockout(tx, actor);
  await audit(tx, {
    schoolId: actor.schoolId,
    actorId: actor.userId,
    actorName: actor.name,
    surface: "admin",
    action: "staff.roles_changed",
    entity: "user",
    entityId: userId,
    summary: `Roles of ${member.name}: ${valid.map((v) => v.name).join(", ") || "none"}`,
    before: before.map((b) => b.name),
    after: valid.map((v) => v.name),
    ip: actor.ip,
  });
}


/**
 * Bulk action on the staff list: give one role to several staff at once (their other roles stay).
 * Adding a role never takes access away, so the lock-out checks of setStaffRoles aren't needed.
 */
export async function addRoleToStaff(tx: Tx, actor: Actor, staffIds: string[], roleId: string) {
  const ids = [...new Set(staffIds)];
  if (!ids.length) throw Errors.validation("Choose at least one person.");
  if (ids.length > 500) throw Errors.validation("Choose at most 500 people at a time.");
  const [role] = await tx.select({ id: roles.id, name: roles.name }).from(roles).where(and(eq(roles.schoolId, actor.schoolId), eq(roles.id, roleId)));
  if (!role) throw Errors.validation("That role no longer exists. Refresh and try again.");
  const members = await tx
    .select({ userId: staff.userId, name: users.name, has: sql<boolean>`exists (select 1 from ${userRoles} ur where ur.school_id = ${staff.schoolId} and ur.user_id = ${staff.userId} and ur.role_id = ${roleId})` })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(staff.schoolId, actor.schoolId), inArray(staff.id, ids), isNull(staff.deletedAt)));
  if (members.length !== ids.length) throw Errors.notFound("Staff member");
  const toAdd = members.filter((m) => !m.has);
  if (toAdd.length) {
    await tx.insert(userRoles).values(toAdd.map((m) => ({ schoolId: actor.schoolId, userId: m.userId, roleId }))).onConflictDoNothing();
    for (const m of toAdd)
      await audit(tx, {
        schoolId: actor.schoolId,
        actorId: actor.userId,
        actorName: actor.name,
        surface: "admin",
        action: "staff.roles_changed",
        entity: "user",
        entityId: m.userId,
        summary: `${m.name} now also has the ${role.name} role`,
        after: { added: role.name },
        ip: actor.ip,
      });
  }
  return { role: role.name, added: toAdd.length, already: members.length - toAdd.length };
}
