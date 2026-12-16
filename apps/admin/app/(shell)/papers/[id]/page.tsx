import { PaperPage } from "@/components/papers/paper-page";

export const metadata = { title: "Question paper" };

export default async function Paper({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PaperPage id={id} />;
}
