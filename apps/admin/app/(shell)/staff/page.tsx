import { Suspense } from "react";
import { StaffPage } from "@/components/staff/staff-page";

export const metadata = { title: "Teachers and staff" };

export default function Staff() {
  return (
    <Suspense>
      <StaffPage />
    </Suspense>
  );
}
