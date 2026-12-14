"use server";

import { runAction } from "@/server/auth/run-action";
import { requireClaims } from "@/server/auth/web";
import { Errors } from "@/server/core/http/errors";
import { isTourApp, markTourSeen } from "./tour";

/** The person finished or skipped the first-launch tour of this app. */
export async function finishTourAction(app: string) {
  return runAction(async () => {
    if (!isTourApp(app)) throw Errors.validation("Unknown app.");
    const claims = await requireClaims(app);
    return markTourSeen(claims.sub, app);
  });
}
