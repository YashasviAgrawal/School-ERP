import { Suspense } from "react";
import { AccessLogPage } from "@/components/privacy/access-log-page";

export const metadata = { title: "Who opened records" };

export default function PrivacyAccessLog() {
  return (
    <Suspense>
      <AccessLogPage />
    </Suspense>
  );
}
