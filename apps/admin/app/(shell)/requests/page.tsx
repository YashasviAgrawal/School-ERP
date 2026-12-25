import { Suspense } from "react";
import { RequestsPage } from "@/components/requests/requests-page";

export const metadata = { title: "Parent requests" };

export default function Requests() {
  return (
    <Suspense>
      <RequestsPage />
    </Suspense>
  );
}
