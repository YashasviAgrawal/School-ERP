import type { Metadata } from "next";
import { PinOfferScreen } from "@/components/lock/screens";

export const metadata: Metadata = { title: "App PIN" };

/** Offered once after signing in on a phone with no PIN (doc: "4-digit app PIN ... after the first login"). */
export default async function PinPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return <PinOfferScreen surface="teacher" next={typeof next === "string" ? next : undefined} />;
}
