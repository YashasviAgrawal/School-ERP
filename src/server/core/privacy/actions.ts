"use server";

import { redirect } from "next/navigation";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { loadFamilyContext } from "@/server/context/family";
import { Errors } from "@/server/core/http/errors";
import { acknowledgeNotice } from "./service";

/** The parent tapped "I understand" on the privacy notice. */
export async function acknowledgePrivacyAction(version: string) {
  const result = await runAction(async () => {
    const ctx = await loadFamilyContext();
    if (ctx.student) throw Errors.forbidden("accept the privacy notice from a student login");
    const { ip } = await requestMeta();
    return acknowledgeNotice(ctx.user.id, ctx.claims.stu ?? [], version, { surface: "family", ip });
  });
  if (result.ok) redirect("/family");
  return result;
}
