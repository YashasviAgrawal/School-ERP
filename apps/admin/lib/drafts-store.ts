import { type DraftKv, createDrafts } from "@erp/contracts";

const PREFIX = "erp.admin.";

/** The browser's storage for drafts; a private window or full storage just keeps nothing. */
const kv: DraftKv = {
  get: async (key) => {
    try {
      return window.localStorage.getItem(PREFIX + key);
    } catch {
      return null;
    }
  },
  set: async (key, value) => {
    try {
      if (value === null) window.localStorage.removeItem(PREFIX + key);
      else window.localStorage.setItem(PREFIX + key, value);
    } catch {
      // nothing kept
    }
  },
};

/**
 * What staff typed in the admin panel and haven't sent or saved yet, kept
 * in this browser for the person who typed it. Signing out clears it; being
 * signed out for being idle keeps it for when the same person is back.
 */
export const drafts = createDrafts(kv);
