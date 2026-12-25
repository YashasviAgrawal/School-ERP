import { NoticeDetailPage } from "@/components/notices/notice-detail";

export const metadata = { title: "Notice" };

export default async function Notice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <NoticeDetailPage id={id} />;
}
