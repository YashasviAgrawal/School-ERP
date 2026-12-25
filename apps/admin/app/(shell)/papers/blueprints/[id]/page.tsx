import { BlueprintPage } from "@/components/papers/blueprint-page";

export const metadata = { title: "Blueprint" };

export default async function Blueprint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BlueprintPage id={id} />;
}
