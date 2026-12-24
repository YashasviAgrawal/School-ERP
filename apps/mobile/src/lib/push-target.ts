import type { MembershipOption } from "@erp/contracts";

type Here = { school: { id: string }; role: { audience: string } };

/**
 * A tapped push from another school (the common app carries every school's
 * alerts): the person's place at that school to switch to before opening it,
 * the same kind as now (a parent stays a parent) when they have one. Null
 * when the push is from this school, names none, or they have no place there.
 */
export function placeFor(places: readonly MembershipOption[], schoolId: string | undefined, here: Here | null): string | null {
  if (!schoolId || !here || here.school.id === schoolId) return null;
  const there = places.filter((m) => m.school.id === schoolId);
  return (there.find((m) => m.role.audience === here.role.audience) ?? there[0])?.membershipId ?? null;
}

/** The school a push's data names, if any. */
export function schoolOf(data: Record<string, unknown> | undefined): string | undefined {
  const v = data?.schoolId;
  return typeof v === "string" && v ? v : undefined;
}
