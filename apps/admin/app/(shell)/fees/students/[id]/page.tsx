import { StudentFeesPage } from "@/components/fees/student-page";

export const metadata = { title: "Student fees" };

export default async function StudentFees({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <StudentFeesPage id={id} />;
}
