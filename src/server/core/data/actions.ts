"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { assertCan, withAdmin } from "@/server/context/admin";
import { requestExport } from "./export";
import { kickExports } from "./kick";

/** The school asks for a full copy of its data (admin panel, School data). */
export async function requestSchoolExportAction() {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const row = await withAdmin((tx, ctx) => {
      assertCan(ctx, "data.export", "download all school data");
      return requestExport(tx, { userId: ctx.user.id, name: ctx.user.name, ip }, ctx.school.id, "admin");
    });
    kickExports();
    revalidatePath("/admin/settings/data");
    return { id: row.id, status: row.status };
  });
}
