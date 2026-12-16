import { StudentProfile } from "@/components/students/student-profile";

export const metadata = { title: "Student" };

export default async function Student({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <StudentProfile id={id} />;
}
