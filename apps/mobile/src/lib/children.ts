import { useEffect, useState } from "react";
import { ApiError } from "@erp/api-client";
import type { MyChild } from "@erp/contracts";
import { api } from "./api";
import { useConnection } from "./connection";
import { copies } from "./offline";
import { prefs } from "./prefs";
import { createStore, useStore } from "./store";

/**
 * A parent's children and the one picked in the child switcher (kept on the
 * phone, so the app opens on the same child). A student sees themselves.
 * With no signal, the list saved on the phone the last time.
 */
const state = createStore<{ list: MyChild[] | null; pickedId: string | null; error: boolean; membershipId: string | null; fromCopy: boolean }>({
  list: null,
  pickedId: null,
  error: false,
  membershipId: null,
  fromCopy: false,
});

const COPY = "/my/children";

async function load(membershipId: string) {
  const pick = async (list: MyChild[]) => {
    const saved = await prefs.get(`child.${membershipId}`);
    return list.some((k) => k.id === saved) ? saved : (list[0]?.id ?? null);
  };
  try {
    const list = await api.get<MyChild[]>("/my/children");
    state.set({ list, pickedId: await pick(list), error: false, membershipId, fromCopy: false });
    void copies.save(membershipId, COPY, list).catch(() => undefined);
  } catch (e) {
    const c = e instanceof ApiError && e.status === 0 ? await copies.read<MyChild[]>(membershipId, COPY).catch(() => null) : null;
    if (c && state.get().membershipId === membershipId)
      return state.set({ list: c.data, pickedId: await pick(c.data), error: false, membershipId, fromCopy: true });
    state.set((s) => ({ ...s, error: true, membershipId }));
  }
}

export function pickChild(id: string) {
  const s = state.get();
  state.set({ ...s, pickedId: id });
  if (s.membershipId) void prefs.set(`child.${s.membershipId}`, id);
}

/** The children for this school membership; loaded again after a school switch. */
export function useChildren(membershipId: string | null) {
  const s = useStore(state);
  useEffect(() => {
    if (membershipId && state.get().membershipId !== membershipId) {
      state.set({ list: null, pickedId: null, error: false, membershipId, fromCopy: false });
      void load(membershipId);
    }
  }, [membershipId]);
  // the list came from the phone: the school's own once the phone is back online
  const { online } = useConnection();
  const stale = s.membershipId === membershipId && s.fromCopy;
  useEffect(() => {
    if (membershipId && online && stale) void load(membershipId);
  }, [membershipId, online, stale]);
  const fresh = s.membershipId === membershipId;
  const list = fresh ? s.list : null;
  return {
    list,
    picked: list?.find((k) => k.id === s.pickedId) ?? null,
    error: fresh && s.error,
    retry: () => membershipId && void load(membershipId),
  };
}

/**
 * The child a family screen shows (the one named in the link, else the one
 * picked) and the school year on screen: null is the year the app opens on,
 * or a past year from the child's list (read-only, from the design's year
 * picker).
 */
export function useFamilyYear(membershipId: string | null, studentId?: string) {
  const kids = useChildren(membershipId);
  const child = (studentId ? kids.list?.find((k) => k.id === studentId) : kids.picked) ?? null;
  const [year, setYear] = useState<string | null>(null);
  const years = child?.years ?? [];
  // the year expected on screen, to skip an answer for the year picked before
  const want = year ?? years[0]?.id ?? null;
  const isShown = (session: { id: string } | null | undefined) => !want || !session || session.id === want;
  return { child, years, year, setYear, isShown };
}
