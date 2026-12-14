"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { assertCan, withAdmin, type AdminContext } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { Errors } from "@/server/core/http/errors";
import { saveFile } from "@/server/core/files";
import { SETTING_DEFAULTS, getSettings, setSetting, type SettingKey } from "@/server/core/settings";
import { schools } from "./schema";
import { updateSchoolProfile, type SchoolProfileInput } from "./console";
import { goLive } from "./setup";

/** Admin-side school actions (the school's own settings and go-live). */
function schoolAction<T>(permission: string, fn: (tx: Tx, ctx: AdminContext, ip: string | null) => Promise<T>) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await withAdmin((tx, ctx) => {
      assertCan(ctx, permission, "change school settings");
      return fn(tx, ctx, ip);
    });
    revalidatePath("/admin", "layout");
    return out;
  });
}

export async function updateMySchoolProfileAction(input: SchoolProfileInput) {
  return schoolAction("settings.manage", (tx, ctx, ip) =>
    updateSchoolProfile(tx, { userId: ctx.user.id, name: ctx.user.name, ip, surface: "admin" }, ctx.school.id, input),
  );
}

/** Upload the school logo (PNG/JPG/WebP up to 2 MB); served publicly from /api/schools/{code}/logo. */
export async function uploadLogoAction(form: FormData) {
  return schoolAction("settings.manage", async (tx, ctx, ip) => {
    const file = form.get("logo");
    if (!(file instanceof File) || !file.size) throw Errors.validation("Choose an image file.");
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) throw Errors.validation("Use a PNG, JPG or WebP image.");
    if (file.size > 2 * 1024 * 1024) throw Errors.validation("The logo must be under 2 MB.");
    const saved = await saveFile(tx, { schoolId: ctx.school.id, uploadedBy: ctx.user.id, name: file.name, mimeType: file.type, data: Buffer.from(await file.arrayBuffer()) });
    const logoUrl = `/api/schools/${ctx.school.code}/logo?v=${saved.id.slice(0, 8)}`;
    await tx.update(schools).set({ logoUrl }).where(eq(schools.id, ctx.school.id));
    await setSetting(tx, ctx.school.id, "branding.logoKey", saved.storageKey);
    await audit(tx, { schoolId: ctx.school.id, actorId: ctx.user.id, actorName: ctx.user.name, surface: "admin", action: "school.logo_updated", entity: "school", entityId: ctx.school.id, summary: "Uploaded a new logo", ip });
    return logoUrl;
  });
}

export async function removeLogoAction() {
  return schoolAction("settings.manage", async (tx, ctx, ip) => {
    await tx.update(schools).set({ logoUrl: null }).where(eq(schools.id, ctx.school.id));
    await audit(tx, { schoolId: ctx.school.id, actorId: ctx.user.id, actorName: ctx.user.name, surface: "admin", action: "school.logo_removed", entity: "school", entityId: ctx.school.id, summary: "Removed the logo", ip });
  });
}

const settingsSchema = z.object({
  "attendance.teacherCanEditUntil": z.enum(["end_of_day", "never"]),
  "attendance.defaulterBelow": z.number().int().min(10).max(100),
  "calendar.weeklyOff": z.enum(["sun", "sun_2_4_sat", "sun_sat"]),
  "marks.testResultsPublishedBy": z.enum(["teacher", "admin"]),
  "marks.verifyStep": z.boolean(),
  "marks.reportCardTemplate": z.enum(["cbse", "icse", "state", "simple"]),
  "privacy.hideGuardianContactsFromTeachers": z.boolean(),
  "requests.reminderAfterHours": z.number().int().min(4).max(240),
  "diary.digestTime": z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 18:00"),
  "diary.seenAcknowledgement": z.boolean(),
  "family.leaverAccessDays": z.number().int().min(0).max(1095),
  "auth.studentLogin": z.boolean(),
  "auth.studentLoginFrom": z.enum(["all", "middle", "secondary", "senior_secondary"]),
  "announcements.smsForUrgent": z.boolean(),
  "rollover.rollNumberRule": z.enum(["alphabetical", "previous"]),
});

export async function updateSchoolSettingsAction(input: Partial<z.input<typeof settingsSchema>>) {
  return schoolAction("settings.manage", async (tx, ctx, ip) => {
    const parsed = settingsSchema.partial().safeParse(input);
    if (!parsed.success) throw Errors.validation(parsed.error.issues[0]?.message ?? "Invalid setting.");
    const before = await getSettings(tx, ctx.school.id);
    const changed: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(parsed.data)) {
      if (value === undefined || !(key in SETTING_DEFAULTS)) continue;
      if (before[key as SettingKey] === value) continue;
      await setSetting(tx, ctx.school.id, key as SettingKey, value as never);
      changed[key] = value;
    }
    if (Object.keys(changed).length)
      await audit(tx, {
        schoolId: ctx.school.id,
        actorId: ctx.user.id,
        actorName: ctx.user.name,
        surface: "admin",
        action: "settings.updated",
        entity: "school",
        entityId: ctx.school.id,
        summary: `Changed ${Object.keys(changed).length} setting${Object.keys(changed).length === 1 ? "" : "s"}`,
        before: Object.fromEntries(Object.keys(changed).map((k) => [k, before[k as SettingKey]])),
        after: changed,
        ip,
      });
    return Object.keys(changed).length;
  });
}

export async function goLiveAction() {
  return schoolAction("settings.manage", (tx, ctx, ip) => goLive(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip }));
}
