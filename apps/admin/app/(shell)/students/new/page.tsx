import { Suspense } from "react";
import { AdmissionPage } from "@/components/students/admission-form";

export const metadata = { title: "Add a student" };

export default function Admit() {
  return (
    <Suspense>
      <AdmissionPage />
    </Suspense>
  );
}
