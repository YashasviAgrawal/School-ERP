import { useEffect, useState } from "react";
import type { MyChild } from "@erp/contracts";
import { api } from "./api";
import { prefs } from "./prefs";
import { createStore, useStore } from "./store";

/**
 * A parent's children and the one picked in the child switcher (kept on the
 * phone, so the app opens on the same child). A student sees themselves.
 */
const state = createStore<{ list: MyChild[] | null; pickedId: string | null; error: boolean; membershipId: string | null }>({
  list: null,
  pickedId: null,
  error: false,
  membershipId: null,
});

async function load(membershipId: string) {
  try {
    const [list, saved] = await Promise.all([api.get<MyChild[]>("/my/children"), prefs.get(`child.${membershipId}`)]);
    const pickedId = list.some((k) => k.id === saved) ? saved : (list[0]?.id ?? null);
    state.set({ list, pickedId, error: false, membershipId });
  } catch {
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
      state.set({ list: null, pickedId: null, error: false, membershipId });
      void load(membershipId);
    }
  }, [membershipId]);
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
