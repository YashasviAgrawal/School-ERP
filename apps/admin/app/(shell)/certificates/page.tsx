import { Suspense } from "react";
import { CertificatesPage } from "@/components/certificates/certificates-page";

export const metadata = { title: "Certificates" };

export default function Certificates() {
  return (
    <Suspense>
      <CertificatesPage />
    </Suspense>
  );
}
