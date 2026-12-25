import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { Permission as Perm } from "@erp/contracts";
import type { PlatformAccess, SchoolAccess } from "./access";

/**
 * Every route says who may call it. A route with none of these answers 403
 * (the guard fails closed), and test/isolation/routes.ts lists each one.
 */
export const ACCESS_KEY = "erp:access";

export type AccessRule =
  | { kind: "public" }
  /** any signed-in member of a school (their own profile, sign out) */
  | { kind: "member"; audiences?: ("staff" | "student" | "parent")[] }
  /** a signed-in school member with any one of these permissions */
  | { kind: "permission"; anyOf: Perm[] }
  /** the platform console; optionally limited to some platform roles */
  | { kind: "platform"; roles?: ("super_admin" | "onboarding" | "support")[] };

/** No sign-in (health checks, the sign-in routes themselves). */
export const Public = () => SetMetadata(ACCESS_KEY, { kind: "public" } satisfies AccessRule);

/** Any signed-in school member, optionally only staff, students or parents. */
export const SignedIn = (...audiences: ("staff" | "student" | "parent")[]) =>
  SetMetadata(ACCESS_KEY, { kind: "member", audiences: audiences.length ? audiences : undefined } satisfies AccessRule);

/**
 * The tech plan's one-line check: `@Permission("fees.waive")` lets in a
 * signed-in school member whose role has the permission and whose school's
 * plan includes its module. Several keys mean any one of them.
 */
export const Permission = (...anyOf: [Perm, ...Perm[]]) => SetMetadata(ACCESS_KEY, { kind: "permission", anyOf } satisfies AccessRule);

/** The platform console (no school in the token). */
export const PlatformOnly = (...roles: ("super_admin" | "onboarding" | "support")[]) =>
  SetMetadata(ACCESS_KEY, { kind: "platform", roles: roles.length ? roles : undefined } satisfies AccessRule);

export const TEMP_PASSWORD_OK = "erp:tempPasswordOk";

/**
 * Open to someone still on a temporary password (their profile, choosing a
 * password, signing out, switching school). Every other route answers
 * PASSWORD_CHANGE_REQUIRED until they choose their own.
 */
export const TemporaryPasswordOk = () => SetMetadata(TEMP_PASSWORD_OK, true);

type WithAuth = { auth?: SchoolAccess | PlatformAccess };

/** The signed-in school member (routes with @SignedIn or @Permission). */
export const Member = createParamDecorator((_: unknown, ctx: ExecutionContext): SchoolAccess => {
  const auth = ctx.switchToHttp().getRequest<WithAuth>().auth;
  if (auth?.kind !== "school") throw new Error("@Member() used on a route without @SignedIn or @Permission");
  return auth;
});

/** The signed-in platform user (routes with @PlatformOnly). */
export const PlatformUser = createParamDecorator((_: unknown, ctx: ExecutionContext): PlatformAccess => {
  const auth = ctx.switchToHttp().getRequest<WithAuth>().auth;
  if (auth?.kind !== "platform") throw new Error("@PlatformUser() used on a route without @PlatformOnly");
  return auth;
});
