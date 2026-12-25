import { Suspense } from "react";
import { StaffPage } from "@/components/staff/staff-page";

export const metadata = { title: "Add a teacher" };

/** "Add a teacher" in the Teachers menu: the staff list with the add form open. */
export default function AddTeacher() {
  return (
    <Suspense>
      <StaffPage adding />
    </Suspense>
  );
}
