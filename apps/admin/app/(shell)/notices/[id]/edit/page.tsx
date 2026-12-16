import { NoticeCompose } from "@/components/notices/notice-compose";

export const metadata = { title: "Edit the notice" };

export default async function EditNotice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <NoticeCompose id={id} />;
}
