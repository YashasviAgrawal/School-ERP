"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { schools } from "@/server/core/platform/schema";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { withAdmin, type AdminContext } from "@/server/context/admin";
import { withChild } from "@/server/context/family";
import { Errors } from "@/server/core/http/errors";
import { parseInput } from "@/server/core/http/validate";
import { setSetting } from "@/server/core/settings";
import type { Tx } from "@/server/db/client";
import { todayISO } from "@/lib/dates";
import { feeAudit, need, type FeeActor } from "./common";
import { archiveConcession, archiveHead, copyStructure, grantConcession, publishStructure, removeConcession, saveConcession, saveHead, saveStructure, setStudentHead, unpublishStructure, type ConcessionInput, type HeadInput, type StructureInput } from "./setup";
import { cancelReceipt, collect, type CollectInput } from "./collect";
import { remindNow } from "./reminders";
import { saveGateway, type GatewayInput } from "./gateway";
import { abandonOrder, confirmOrder, createOrder, orderStatus, payTestOrder } from "./online";

/* ------------------------------------------------------------- the office */

async function office<T>(fn: (tx: Tx, a: FeeActor, ctx: AdminContext) => Promise<T>) {
  const { ip } = await requestMeta();
  return withAdmin((tx, ctx) => {
    if (!ctx.perms.moduleEnabled("fees")) throw Errors.moduleDisabled("Fees");
    return fn(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, perms: ctx.perms }, ctx);
  });
}

const done = () => revalidatePath("/admin/fees", "layout");

export async function saveHeadAction(id: string | null, input: HeadInput) {
  return runAction(async () => {
    const out = await office((tx, a) => saveHead(tx, a, id, input));
    done();
    return { id: out.id };
  });
}

export async function archiveHeadAction(id: string, archived: boolean) {
  return runAction(async () => {
    const out = await office((tx, a) => archiveHead(tx, a, id, archived));
    done();
    return out;
  });
}

/** Changing a closed session's structure is a correction (session.edit_closed). */
function openSession(ctx: AdminContext, sessionId: string) {
  const s = ctx.sessions.find((x) => x.id === sessionId);
  if (!s) throw Errors.notFound("Session");
  if (s.status === "closed" && !ctx.perms.has("session.edit_closed")) throw Errors.sessionClosed();
}

export async function saveStructureAction(sessionId: string, classId: string, input: StructureInput) {
  return runAction(async () => {
    const out = await office((tx, a, ctx) => {
      openSession(ctx, sessionId);
      return saveStructure(tx, a, sessionId, classId, input);
    });
    done();
    return out;
  });
}

export async function publishStructureAction(sessionId: string, classId: string, publish: boolean) {
  return runAction(async () => {
    const out = await office((tx, a, ctx) => {
      openSession(ctx, sessionId);
      return publish ? publishStructure(tx, a, sessionId, classId) : unpublishStructure(tx, a, sessionId, classId).then(() => ({ ok: true, told: 0 }));
    });
    done();
    return out;
  });
}

export async function copyStructureAction(sessionId: string, fromClassId: string, toClassIds: string[]) {
  return runAction(async () => {
    const out = await office((tx, a, ctx) => {
      openSession(ctx, sessionId);
      return copyStructure(tx, a, sessionId, fromClassId, toClassIds);
    });
    done();
    return out;
  });
}

export async function saveConcessionAction(id: string | null, input: ConcessionInput) {
  return runAction(async () => {
    const out = await office((tx, a) => saveConcession(tx, a, id, input));
    done();
    return { id: out.id };
  });
}

export async function archiveConcessionAction(id: string, archived: boolean) {
  return runAction(async () => {
    const out = await office((tx, a) => archiveConcession(tx, a, id, archived));
    done();
    return out;
  });
}

export async function setStudentHeadAction(sessionId: string, studentId: string, headId: string, input: { on: boolean; amount?: number | null; note?: string | null }) {
  return runAction(async () => {
    const out = await office((tx, a, ctx) => {
      openSession(ctx, sessionId);
      return setStudentHead(tx, a, sessionId, studentId, headId, input);
    });
    done();
    return out;
  });
}

export async function studentConcessionAction(sessionId: string, studentId: string, concessionId: string, give: boolean, note?: string | null) {
  return runAction(async () => {
    const out = await office((tx, a, ctx) => {
      openSession(ctx, sessionId);
      return give ? grantConcession(tx, a, sessionId, studentId, concessionId, note ?? null) : removeConcession(tx, a, sessionId, studentId, concessionId);
    });
    done();
    return out;
  });
}

export async function collectAction(input: CollectInput) {
  return runAction(async () => {
    const out = await office((tx, a, ctx) => collect(tx, a, input, todayISO(ctx.school.timeZone)));
    done();
    revalidatePath("/admin", "page");
    return out;
  });
}

export async function cancelReceiptAction(paymentId: string, reason: string) {
  return runAction(async () => {
    const out = await office((tx, a) => cancelReceipt(tx, a, paymentId, reason));
    done();
    return out;
  });
}

export async function remindAction(sessionId: string, studentIds: string[]) {
  return runAction(async () => {
    const out = await office((tx, a, ctx) => remindNow(tx, a, sessionId, studentIds, todayISO(ctx.school.timeZone)));
    done();
    return out;
  });
}

const settingsInput = z.object({
  receiptPrefix: z
    .string()
    .trim()
    .max(16)
    .regex(/^[A-Za-z0-9-]*$/, "Use letters, numbers and dashes only."),
  lateFine: z.object({
    mode: z.enum(["none", "flat", "per_day"]),
    amount: z.number().int().min(0).max(100_000),
    graceDays: z.number().int().min(0).max(90),
    max: z.number().int().min(0).max(1_000_000),
  }),
  reminderDaysBefore: z.number().int().min(0).max(30),
  overdueReminder: z.boolean(),
});

export async function saveFeeSettingsAction(raw: z.input<typeof settingsInput>) {
  return runAction(async () => {
    const input = parseInput(settingsInput, raw);
    if (input.lateFine.mode !== "none" && input.lateFine.amount <= 0) throw Errors.validation("Enter the fine amount, or choose no late fine.");
    await office(async (tx, a) => {
      need(a, "fees.manage", "change fee settings");
      await setSetting(tx, a.schoolId, "fees.receiptPrefix", input.receiptPrefix.toUpperCase());
      await setSetting(tx, a.schoolId, "fees.lateFine", input.lateFine);
      await setSetting(tx, a.schoolId, "fees.reminderDaysBefore", input.reminderDaysBefore);
      await setSetting(tx, a.schoolId, "fees.overdueReminder", input.overdueReminder);
      await feeAudit(tx, a, "admin", "fees.settings_saved", "school", a.schoolId, "Changed fee settings", { after: input });
    });
    done();
    return { ok: true };
  });
}

export async function saveGatewayAction(input: GatewayInput) {
  return runAction(async () => {
    const out = await office((tx, a) => saveGateway(tx, a, input));
    done();
    return out;
  });
}

/* ----------------------------------------------------------------- parents */

/** Fees are for parents: a student's own login neither sees nor pays them. */
function parentPays<T>(studentId: string, fn: Parameters<typeof withChild<T>>[1]) {
  return withChild<T>(studentId, (tx, child, ctx) => {
    if (!child.modules.includes("fees")) throw Errors.moduleDisabled("Fees");
    if (child.studentLogin) throw Errors.forbidden("see or pay fees from a student login");
    return fn(tx, child, ctx);
  });
}

async function schoolToday(tx: Tx, schoolId: string) {
  const [s] = await tx.select({ tz: schools.timeZone }).from(schools).where(eq(schools.id, schoolId));
  return todayISO(s?.tz);
}

export async function startPaymentAction(studentId: string, sessionId: string, instalmentIds: string[]) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    return parentPays(studentId, async (tx, child, ctx) => createOrder(tx, { schoolId: child.schoolId, userId: ctx.user.id, name: ctx.user.name, ip }, studentId, sessionId, instalmentIds, await schoolToday(tx, child.schoolId)));
  });
}

export async function confirmPaymentAction(studentId: string, orderId: string, proof: { providerPaymentId: string; signature: string }) {
  return runAction(async () => {
    const out = await parentPays(studentId, async (tx, child, ctx) => {
      const o = await orderStatus(tx, child.schoolId, orderId, ctx.user.id);
      if (o.studentId !== studentId) throw Errors.notFound("Payment");
      return confirmOrder(tx, child.schoolId, orderId, proof, "app", await schoolToday(tx, child.schoolId));
    });
    revalidatePath("/family", "layout");
    return out;
  });
}

export async function abandonPaymentAction(studentId: string, orderId: string, reason: string) {
  return runAction(async () => parentPays(studentId, (tx, child, ctx) => abandonOrder(tx, child.schoolId, orderId, ctx.user.id, reason || "Closed without paying.")));
}

/** The built-in test gateway's buttons (development only). */
export async function payTestOrderAction(studentId: string, orderId: string, outcome: "success" | "failure") {
  return runAction(async () => {
    const out = await parentPays(studentId, async (tx, child, ctx) => payTestOrder(tx, child.schoolId, orderId, ctx.user.id, outcome, await schoolToday(tx, child.schoolId)));
    revalidatePath("/family", "layout");
    return out;
  });
}
