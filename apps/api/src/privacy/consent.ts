import { PRIVACY_VERSION } from "@erp/contracts";
import type { Tx } from "../db/db.module";

/** Must this person accept the current privacy notice before using the app? Only parents are asked. */
export async function mustAcceptPrivacy(tx: Tx, who: { schoolId: string; userId: string; audience: string }) {
  if (who.audience !== "parent") return false;
  const n = await tx.privacyConsent.count({ where: { schoolId: who.schoolId, userId: who.userId, version: PRIVACY_VERSION } });
  return n === 0;
}
