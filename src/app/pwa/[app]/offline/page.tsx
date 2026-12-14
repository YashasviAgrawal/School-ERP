import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Fallback } from "@/components/pwa/fallback";
import { isPwaApp, PWA_APPS } from "@/server/pwa/identity";

export const dynamicParams = false;
export const generateStaticParams = () => PWA_APPS.map((app) => ({ app }));
export const metadata: Metadata = { title: "Offline", robots: { index: false } };

/** Shown by the service worker in place of a page this phone has no copy of (public/sw.js). */
export default async function Page({ params }: { params: Promise<{ app: string }> }) {
  const { app } = await params;
  if (!isPwaApp(app)) notFound();
  return <Fallback app={app} kind="offline" />;
}
