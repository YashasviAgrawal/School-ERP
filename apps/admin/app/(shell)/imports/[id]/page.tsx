import { ImportPreviewPage } from "@/components/imports/import-preview";

export const metadata = { title: "Import from Excel" };

export default async function ImportBatch({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ImportPreviewPage id={id} />;
}
