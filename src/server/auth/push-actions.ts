"use server";

import { z } from "zod";
import { Errors } from "@/server/core/http/errors";
import { NO_PUSH_FOR_STUDENTS, removePush, savePush, testPush } from "@/server/core/notifications/push";
import { runAction } from "./run-action";
import { getClaims } from "./web";

const webSubscription = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

async function me(surface: string) {
  if (surface !== "teacher" && surface !== "family") throw Errors.validation("Unknown app.");
  const claims = await getClaims(surface);
  if (!claims) throw Errors.unauthenticated();
  if (claims.knd === "student") throw NO_PUSH_FOR_STUDENTS();
  return claims;
}

/** Alerts on for this phone: the installed app's subscription (PushSubscription.toJSON()). */
export async function savePushAction(surface: string, subscription: unknown) {
  return runAction(async () => {
    const claims = await me(surface);
    const sub = webSubscription.safeParse(subscription);
    if (!sub.success) throw Errors.validation("The browser's subscription is not valid.");
    const s = await savePush(claims.sub, claims.did, { kind: "web", ...sub.data });
    return { on: s.on };
  });
}

export async function removePushAction(surface: string) {
  return runAction(async () => {
    const claims = await me(surface);
    const s = await removePush(claims.sub, claims.did);
    return { on: s.on };
  });
}

export async function testPushAction(surface: string) {
  return runAction(async () => {
    const claims = await me(surface);
    return testPush(claims.sub, claims.did);
  });
}
