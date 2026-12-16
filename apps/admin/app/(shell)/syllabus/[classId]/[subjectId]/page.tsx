import { SyllabusPage } from "@/components/syllabus/syllabus-page";

export const metadata = { title: "Syllabus" };

export default async function ClassSyllabus({ params }: { params: Promise<{ classId: string; subjectId: string }> }) {
  const { classId, subjectId } = await params;
  return <SyllabusPage classId={classId} subjectId={subjectId} />;
}
