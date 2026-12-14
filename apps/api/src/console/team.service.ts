import { Inject, Injectable } from "@nestjs/common";
import type { PlatformCredentials, PlatformTeamMember } from "@erp/contracts";
import { Prisma, encryptSecret, hashPassword } from "@erp/db";
import { Errors } from "../common/errors";
import { env } from "../config/env";
import type { PlatformAccess } from "../auth/access";
import { newTotpSecret, totpUri } from "../auth/totp";
import { DB, type Db, type Tx } from "../db/db.module";
import { temporaryPassword } from "./temp-password";

type Role = "super_admin" | "onboarding" | "support";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The console team (super admins only): add someone with a temporary
 * password and an authenticator key, shown once; change their role; switch
 * them off; or give them a new password and key when they lose a phone.
 */
@Injectable()
export class TeamService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private view(
    u: {
      id: string;
      name: string;
      email: string;
      role: Role;
      active: boolean;
      totpSecret: string | null;
      mustChangePassword: boolean;
      lastLoginAt: Date | null;
    },
    me: string,
  ): PlatformTeamMember {
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      active: u.active,
      authenticatorSet: Boolean(u.totpSecret),
      mustChangePassword: u.mustChangePassword,
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      you: u.id === me,
    };
  }

  async list(who: PlatformAccess): Promise<PlatformTeamMember[]> {
    const rows = await this.db.platform((tx) => tx.platformUser.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] }));
    return rows.map((u) => this.view(u, who.platformUserId));
  }

  private async credentials() {
    const password = temporaryPassword();
    const secret = newTotpSecret();
    return { password, secret, passwordHash: await hashPassword(password), sealed: encryptSecret(secret, env().SECRETS_KEY) };
  }

  async add(who: PlatformAccess, input: { name: string; email: string; role: Role }): Promise<PlatformCredentials> {
    const c = await this.credentials();
    try {
      const u = await this.db.platform((tx) =>
        tx.platformUser.create({
          data: { name: input.name, email: input.email, role: input.role, passwordHash: c.passwordHash, totpSecret: c.sealed, mustChangePassword: true },
        }),
      );
      return {
        member: this.view(u, who.platformUserId),
        temporaryPassword: c.password,
        totpSecret: c.secret,
        totpUri: totpUri(c.secret, u.email, "School ERP console"),
      };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
        throw Errors.conflict("EMAIL_TAKEN", "Someone on the team already uses that email.");
      throw e;
    }
  }

  /** At least one active super admin must remain, or nobody could manage the console. */
  private async assertSuperAdminRemains(tx: Tx) {
    const n = await tx.platformUser.count({ where: { role: "super_admin", active: true } });
    if (n === 0) throw Errors.conflict("LAST_SUPER_ADMIN", "Keep at least one active super admin.");
  }

  async update(who: PlatformAccess, id: string, input: { role?: Role; active?: boolean }): Promise<PlatformTeamMember> {
    if (!UUID.test(id)) throw Errors.notFound("Team member");
    if (id === who.platformUserId && (input.role !== undefined || input.active === false)) {
      throw Errors.validation("You can't change your own role or switch yourself off. Ask another super admin.");
    }
    const u = await this.db.platform(async (tx) => {
      const found = await tx.platformUser.findUnique({ where: { id } });
      if (!found) throw Errors.notFound("Team member");
      const next = await tx.platformUser.update({ where: { id }, data: { role: input.role, active: input.active } });
      if (input.active === false) await tx.platformSession.updateMany({ where: { platformUserId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.assertSuperAdminRemains(tx);
      return next;
    });
    return this.view(u, who.platformUserId);
  }

  /** A lost phone or a forgotten password: new temporary password and authenticator key; their sign-ins end. */
  async reset(who: PlatformAccess, id: string): Promise<PlatformCredentials> {
    if (!UUID.test(id)) throw Errors.notFound("Team member");
    if (id === who.platformUserId) throw Errors.validation("Ask another super admin to reset your own sign-in.");
    const c = await this.credentials();
    const u = await this.db.platform(async (tx) => {
      const found = await tx.platformUser.findUnique({ where: { id } });
      if (!found) throw Errors.notFound("Team member");
      await tx.platformSession.updateMany({ where: { platformUserId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      return tx.platformUser.update({ where: { id }, data: { passwordHash: c.passwordHash, totpSecret: c.sealed, mustChangePassword: true } });
    });
    return {
      member: this.view(u, who.platformUserId),
      temporaryPassword: c.password,
      totpSecret: c.secret,
      totpUri: totpUri(c.secret, u.email, "School ERP console"),
    };
  }
}
