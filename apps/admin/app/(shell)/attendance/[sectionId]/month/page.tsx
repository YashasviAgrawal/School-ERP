import { Suspense } from "react";
import { MonthPage } from "@/components/attendance/month-page";

export const metadata = { title: "Attendance by month" };

export default async function SectionMonth({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  return (
    <Suspense>
      <MonthPage sectionId={sectionId} />
    </Suspense>
  );
}
