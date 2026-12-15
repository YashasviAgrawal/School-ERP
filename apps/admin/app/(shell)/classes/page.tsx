import { Suspense } from "react";
import { ClassesPage } from "@/components/academics/classes-page";

export const metadata = { title: "Classes & sections" };

export default function Classes() {
  return (
    <Suspense>
      <ClassesPage />
    </Suspense>
  );
}
