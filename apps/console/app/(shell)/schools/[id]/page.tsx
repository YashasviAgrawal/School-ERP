import { Suspense } from "react";
import { SchoolPage } from "@/components/schools/school-page";

export const metadata = { title: "School" };

export default async function School({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <SchoolPage id={id} />
    </Suspense>
  );
}
