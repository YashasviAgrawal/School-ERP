import { SheetPage } from "@/components/exams/sheet-page";

export const metadata = { title: "Mark sheet" };

export default async function MarkSheet({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SheetPage id={id} />;
}
