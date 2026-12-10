import type { Metadata } from "next";
import { UnlockScreen } from "@/components/lock/screens";

export const metadata: Metadata = { title: "Unlock" };

/** The app lock: a phone with a PIN that was away for a while comes here first. */
export default async function UnlockPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return <UnlockScreen surface="teacher" next={typeof next === "string" ? next : undefined} />;
}
