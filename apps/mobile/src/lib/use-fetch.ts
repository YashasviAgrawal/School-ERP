import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@erp/api-client";
import { api, errorMessage } from "./api";
import { useAppUpdate } from "./app-update";
import { useConnection } from "./connection";
import { copies } from "./offline";
import { isFamily, opensOffline } from "./offline-core";
import { useSession } from "./session";

type Query = Record<string, string | number | boolean | undefined | null>;

type Options = {
  /**
   * Keep a copy on the phone, and show it when the network can't carry the
   * request (registers, mark sheets: the design's offline entry). A string
   * names the copy, so one copy can serve several paths (a section's register
   * on any day). A family's screens are always kept.
   */
  keep?: boolean | string;
};

const offline = (e: unknown) => e instanceof ApiError && e.status === 0;

/**
 * GET a path when the screen comes into view (and again each time it does,
 * so a notice opened elsewhere shows as read), with pull-to-refresh. The last
 * data stays on screen while it reloads. `savedAt` is set while a saved copy
 * is shown instead of the school's answer.
 */
export function useFetch<T>(path: string | null, query?: Query, options?: Options) {
  const [data, setData] = useState<T | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const key = path ? `${path}?${JSON.stringify(query ?? {})}` : null;
  // A dependency, so a screen that opened before the session was read loads again once it is (from the copy, offline).
  const { me } = useSession();
  // staff keep what a screen asks for (registers, mark sheets); a family keeps every screen, all of it their own child's
  const keep = options?.keep ? (typeof options.keep === "string" ? options.keep : key) : me && isFamily(me) ? key : null;
  // whose copy: one membership never sees another's
  const owner = keep && me && opensOffline(me) ? me.membershipId : null;
  // whether something is on screen, for a failed reload (read in the callback, not a dependency)
  const shown = useRef(false);
  shown.current = data !== null;
  // only the latest request may set the state
  const seq = useRef(0);

  const load = useCallback(
    async (pull = false) => {
      if (!path) return;
      const mine = ++seq.current;
      if (pull) setRefreshing(true);
      try {
        const d = await api.get<T>(path, { query });
        if (mine !== seq.current) return;
        setData(d);
        setSavedAt(null);
        setError(null);
        if (owner && keep) void copies.save(owner, keep, d).catch(() => undefined);
      } catch (e) {
        if (mine !== seq.current) return;
        if (owner && keep && offline(e)) {
          // offline: what is on screen stays; with nothing yet, the copy from the last time
          if (shown.current) return setError(null);
          const c = await copies.read<T>(owner, keep).catch(() => null);
          if (mine !== seq.current) return;
          if (c) {
            setData(c.data);
            setSavedAt(c.savedAt);
            setError(null);
            return;
          }
        }
        setError(errorMessage(e));
      } finally {
        if (mine === seq.current) setRefreshing(false);
      }
    },
    // the key stands for path and query; keep names the copy
    [key, keep, owner],
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // showing a copy from the phone: the school's own answer as soon as the phone is back online
  const { online } = useConnection();
  const fromCopy = savedAt !== null;
  useEffect(() => {
    if (online && fromCopy) void load();
  }, [online, fromCopy, load]);

  // "Please update" covered the screen, and its calls were refused: load again once it is lifted
  const required = useAppUpdate().update === "required";
  const wasRequired = useRef(required);
  useEffect(() => {
    if (wasRequired.current && !required) void load();
    wasRequired.current = required;
  }, [required, load]);

  // stable, so a screen can keep them in an effect's dependencies
  const refresh = useCallback(() => load(true), [load]);
  const reload = useCallback(() => load(), [load]);
  return { data, setData, savedAt, error, refreshing, refresh, reload };
}

type Page<I> = { items: I[]; nextCursor: string | null };

/**
 * A list that loads more as it scrolls. The first page loads again each time
 * the screen comes into view; the page's other fields (unread counts) are kept
 * from the latest first page.
 */
export function usePaged<I, P extends Page<I> = Page<I>>(path: string | null, query?: Query) {
  const first = useFetch<P>(path, query);
  const [more, setMore] = useState<{ for: P; items: I[]; nextCursor: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // extra pages belong to the first page they followed; a reload starts over
  const extra = more && more.for === first.data ? more : null;
  const items = first.data ? [...first.data.items, ...(extra?.items ?? [])] : null;
  const nextCursor = extra ? extra.nextCursor : (first.data?.nextCursor ?? null);

  async function loadMore() {
    if (!path || !first.data || !nextCursor || loadingMore) return;
    const base = first.data;
    setLoadingMore(true);
    try {
      const p = await api.get<P>(path, { query: { ...query, cursor: nextCursor } });
      setMore((m) => ({ for: base, items: [...(m && m.for === base ? m.items : []), ...p.items], nextCursor: p.nextCursor }));
    } catch {
      // the list stays as it is; scrolling again retries
    } finally {
      setLoadingMore(false);
    }
  }

  /** Change items in place (marked read, say) across every page loaded, and the page's own fields. */
  function update(item: (i: I) => I, page?: (p: P) => P) {
    const base = first.data;
    if (!base) return;
    const next = { ...(page ? page(base) : base), items: base.items.map(item) };
    first.setData(next);
    setMore((m) => (m && m.for === base ? { ...m, for: next, items: m.items.map(item) } : m));
  }

  return { ...first, items, nextCursor, loadMore, loadingMore, update };
}
