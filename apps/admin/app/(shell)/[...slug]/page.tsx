import { notFound } from "next/navigation";
import { ComingSoon } from "@erp/ui/shell";
import { roadmapFor } from "@/lib/nav";

type Props = { params: Promise<{ slug: string[] }> };

export async function generateMetadata({ params }: Props) {
  const item = roadmapFor("/" + (await params).slug.join("/"));
  return { title: item?.title ?? "Not found" };
}

/** Pages whose feature lands in a later module explain what they will do. */
export default async function Upcoming({ params }: Props) {
  const item = roadmapFor("/" + (await params).slug.join("/"));
  if (!item) notFound();
  return <ComingSoon item={item} />;
}
