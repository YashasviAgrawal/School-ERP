import { Suspense } from "react";
import { NoticesPage } from "@/components/notices/notices-page";

export const metadata = { title: "Announcements" };

export default function Notices() {
  return (
    <Suspense>
      <NoticesPage />
    </Suspense>
  );
}
