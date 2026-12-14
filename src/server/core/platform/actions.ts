"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Tx } from "@/server/db/client";
import { withSystem } from "@/server/db/tenant";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { assertPlatform, getPlatformContext } from "@/server/context/platform";
import type { PlatformPermission } from "@/server/core/rbac/registry";
import {
  changePlan,
  clientInput,
  endSupport,
  onboardSchool,
  openSupport,
  resetPrincipalPassword,
  setSchoolStatus,
  requestDataExport,
  toggleModule,
  updateClient,
  updatePlanModules,
  updateSchoolProfile,
  type OnboardInput,
  type PlatformActor,
  type SchoolProfileInput,
} from "./console";
import type { z } from "zod";
import { cancelDeletion, scheduleDeletion } from "@/server/core/data/deletion";
import { kickExports } from "@/server/core/data/kick";

/** Every platform action: a signed-in VPS team member with the permission, in platform scope, audited. */
function platformAction<T>(permission: PlatformPermission, fn: (tx: Tx, actor: PlatformActor) => Promise<T>) {
  return runAction(async () => {
    const ctx = await getPlatformContext();
    assertPlatform(ctx, permission);
    const { ip } = await requestMeta();
    const out = await withSystem((tx) => fn(tx, { userId: ctx.user.id, name: ctx.user.name, ip }), ctx.user.id);
    revalidatePath("/platform", "layout");
    return out;
  });
}

export async function onboardSchoolAction(input: OnboardInput) {
  return platformAction("platform.schools.manage", (tx, actor) => onboardSchool(tx, actor, input));
}

export async function updateSchoolProfileAction(schoolId: string, input: SchoolProfileInput) {
  return platformAction("platform.schools.manage", (tx, actor) => updateSchoolProfile(tx, actor, schoolId, input));
}

export async function setSchoolStatusAction(schoolId: string, status: "active" | "suspended", reason: string) {
  return platformAction("platform.schools.manage", (tx, actor) => setSchoolStatus(tx, actor, schoolId, status, reason));
}

export async function requestDataExportAction(schoolId: string, reason: string) {
  const res = await platformAction("platform.schools.manage", (tx, actor) => requestDataExport(tx, actor, schoolId, reason));
  if (res.ok) kickExports();
  return res;
}

export async function scheduleDeletionAction(schoolId: string, reason: string, confirmCode: string) {
  return platformAction("platform.schools.delete", (tx, actor) => scheduleDeletion(tx, actor, schoolId, { reason, confirmCode }).then((d) => d.toISOString()));
}

export async function cancelDeletionAction(schoolId: string) {
  return platformAction("platform.schools.delete", (tx, actor) => cancelDeletion(tx, actor, schoolId));
}

export async function changePlanAction(schoolId: string, planKey: string, applyModules: boolean) {
  return platformAction("platform.schools.manage", (tx, actor) => changePlan(tx, actor, schoolId, planKey, applyModules));
}

export async function toggleModuleAction(schoolId: string, moduleKey: string, enabled: boolean) {
  return platformAction("platform.schools.manage", (tx, actor) => toggleModule(tx, actor, schoolId, moduleKey, enabled));
}

export async function resetPrincipalPasswordAction(schoolId: string, userId: string) {
  return platformAction("platform.schools.manage", (tx, actor) => resetPrincipalPassword(tx, actor, schoolId, userId));
}

export async function updatePlanModulesAction(planKey: string, modules: string[]) {
  return platformAction("platform.plans.manage", (tx, actor) => updatePlanModules(tx, actor, planKey, modules));
}

export async function updateClientAction(id: string, input: z.input<typeof clientInput>) {
  return platformAction("platform.clients.manage", (tx, actor) => updateClient(tx, actor, id, input));
}

export async function openSupportAction(input: { schoolId: string; reason: string; ticketRef?: string | null; minutes: number }) {
  const res = await platformAction("platform.support_access", (tx, actor) => openSupport(tx, actor, input));
  if (res.ok) redirect(`/platform/support/${res.data.id}`);
  return res;
}

export async function endSupportAction(grantId: string) {
  return platformAction("platform.support_access", (tx, actor) => endSupport(tx, actor, grantId));
}
