/**
 * Drafts: what someone has typed and not sent yet (a mark sheet, a diary
 * post, a leave request, a notice), kept on the device as it is typed so a
 * call, a locked screen or a closed tab doesn't lose it. A draft belongs to
 * one membership, goes when it is sent or discarded, after DRAFT_DAYS, and
 * on sign-out. Only words and choices: photos and files are never kept.
 * The app keeps drafts in the phone's storage, the admin panel in the
 * browser's; both follow these rules.
 */

/** Where drafts are written: AsyncStorage on a phone, localStorage in a browser. */
export type DraftKv = { get(key: string): Promise<string | null>; set(key: string, value: string | null): Promise<void> };

export type Draft<T> = { savedAt: string; data: T };

/** At most this many drafts on the phone; the oldest go first. */
export const DRAFT_LIMIT = 30;
/** A draft no one came back to in this many days is dropped. */
export const DRAFT_DAYS = 14;

function parseDraft<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function createDrafts(kv: DraftKv, now = () => new Date()) {
  const INDEX = "drafts";
  const keyOf = (owner: string, name: string) => `draft:${owner}:${name}`;
  // index writes one at a time, so two saves at once can't drop each other's key
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>) => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => undefined);
    return next;
  };
  const unindex = async (key: string) => {
    const index = parseDraft<string[]>(await kv.get(INDEX)) ?? [];
    if (index.includes(key)) await kv.set(INDEX, JSON.stringify(index.filter((k) => k !== key)));
  };

  return {
    put(owner: string, name: string, data: unknown) {
      return serial(async () => {
        const key = keyOf(owner, name);
        await kv.set(key, JSON.stringify({ savedAt: now().toISOString(), data } satisfies Draft<unknown>));
        const index = (parseDraft<string[]>(await kv.get(INDEX)) ?? []).filter((k) => k !== key);
        index.push(key);
        for (const old of index.splice(0, Math.max(0, index.length - DRAFT_LIMIT))) await kv.set(old, null);
        await kv.set(INDEX, JSON.stringify(index));
      });
    },
    read<T>(owner: string, name: string): Promise<Draft<T> | null> {
      return serial(async () => {
        const key = keyOf(owner, name);
        const d = parseDraft<Draft<T>>(await kv.get(key));
        if (!d || typeof d.savedAt !== "string" || d.data === undefined) return null;
        if (now().getTime() - new Date(d.savedAt).getTime() > DRAFT_DAYS * 86_400_000) {
          await kv.set(key, null);
          await unindex(key);
          return null;
        }
        return d;
      });
    },
    drop(owner: string, name: string) {
      return serial(async () => {
        const key = keyOf(owner, name);
        await kv.set(key, null);
        await unindex(key);
      });
    },
    /** On sign-out: nothing anyone typed stays on the phone. */
    clear() {
      return serial(async () => {
        for (const key of parseDraft<string[]>(await kv.get(INDEX)) ?? []) await kv.set(key, null);
        await kv.set(INDEX, null);
      });
    },
  };
}

export type Drafts = ReturnType<typeof createDrafts>;

/**
 * A mark sheet's draft back over the school's sheet: each box typed in the
 * draft comes back, unless the school's mark for that student changed since
 * (someone else saved it), when the school's mark stays and the box counts
 * as skipped. Boxes the draft didn't change follow the school. A student no
 * longer on the sheet is left out. "ab " and "AB" are the same mark.
 */
export function mergeTyped(draft: SheetDraft, school: Record<string, string>) {
  const texts = { ...school };
  let kept = 0;
  let skipped = 0;
  for (const [id, typed] of Object.entries(draft.typed)) {
    if (!(id in school)) continue;
    const base = norm(draft.base[id]);
    if (norm(typed) === base) continue;
    if (norm(school[id]) === base) {
      texts[id] = typed;
      kept += 1;
    } else if (norm(school[id]) !== norm(typed)) skipped += 1;
  }
  return { texts, kept, skipped };
}

const norm = (x: string | undefined) => (x ?? "").trim().toUpperCase();

export type SheetDraft = { base: Record<string, string>; typed: Record<string, string> };

/** What a mark sheet's draft keeps: the boxes changed from the school's sheet, and what the school had in them; null when nothing changed. */
export function sheetDraft(school: Record<string, string>, texts: Record<string, string>): SheetDraft | null {
  const changed = Object.keys(texts).filter((id) => norm(texts[id]) !== norm(school[id]));
  if (changed.length === 0) return null;
  return {
    base: Object.fromEntries(changed.map((id) => [id, school[id] ?? ""])),
    typed: Object.fromEntries(changed.map((id) => [id, texts[id] ?? ""])),
  };
}
