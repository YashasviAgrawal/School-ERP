"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FilePlus2, Search } from "lucide-react";
import { CERTIFICATE_LABEL, type CertificateKind, type RequestDetail, type StudentDetail } from "@erp/contracts";
import { Button, Input, PageHeader, cn } from "@erp/ui";
import { api } from "@/lib/api";
import { ExcelButton } from "../excel-button";
import { RequirePermission } from "../page-state";
import type { PickedStudent } from "../students/student-picker";
import { CertificateList } from "./certificate-list";
import { type ForRequest, IssueCertificateDialog } from "./issue-dialog";

export function CertificatesPage() {
  return (
    <RequirePermission permission="certificates.issue">
      <Certificates />
    </RequirePermission>
  );
}

const TABS: { v: CertificateKind | ""; label: string }[] = [
  { v: "", label: "All" },
  { v: "bonafide", label: "Bonafide" },
  { v: "transfer", label: "Transfer" },
  { v: "character", label: "Character" },
];

function Certificates() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [kind, setKind] = React.useState<CertificateKind | "">("");
  // "View" on a request's certificate opens the list on its number
  const [typed, setTyped] = React.useState(() => params.get("q") ?? "");
  const [q, setQ] = React.useState("");
  const [issuing, setIssuing] = React.useState(false);
  const [student, setStudent] = React.useState<PickedStudent | null>(null);
  const [request, setRequest] = React.useState<ForRequest | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [count, setCount] = React.useState(0);

  React.useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);

  // "Issue a certificate" from a student's profile opens the dialog with them picked
  const askedFor = params.get("issue") ? params.get("studentId") : null;
  React.useEffect(() => {
    if (!askedFor) return;
    router.replace(pathname);
    api
      .get<StudentDetail>(`/students/${askedFor}`)
      .then((s) => {
        setStudent(s);
        setIssuing(true);
      })
      .catch(() => setIssuing(true));
  }, [askedFor, pathname, router]);

  // "Issue the certificate" on a parent's request: the child, the kind and what it's for come from the request
  const forRequest = params.get("request");
  React.useEffect(() => {
    if (!forRequest) return;
    router.replace(pathname);
    api
      .get<RequestDetail>(`/requests/${forRequest}`)
      .then(async (r) => {
        setStudent(await api.get<StudentDetail>(`/students/${r.student.id}`));
        if (r.kind === "certificate" && !r.issued && (r.status === "submitted" || r.status === "in_review")) {
          setRequest({ id: r.id, kind: r.certificate, details: r.details, raisedBy: r.raisedBy });
        }
        setIssuing(true);
      })
      .catch(() => setIssuing(true));
  }, [forRequest, pathname, router]);

  return (
    <div>
      <PageHeader
        eyebrow="Students"
        title="Certificates"
        description="Bonafide, transfer and character certificates on the school's letterhead, each numbered and kept as it was issued."
        actions={
          <>
            <ExcelButton
              path="/certificates/export"
              query={{ kind: kind || undefined, q: q || undefined }}
              fileName="Certificates.xlsx"
              disabled={count === 0}
            />
            <Button
              onClick={() => {
                setStudent(null);
                setRequest(null);
                setIssuing(true);
              }}
            >
              <FilePlus2 /> Issue a certificate
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="inline-flex rounded-lg bg-muted p-1" role="tablist" aria-label="Kind">
          {TABS.map((t) => (
            <button
              key={t.v}
              type="button"
              role="tab"
              aria-selected={kind === t.v}
              title={t.v ? CERTIFICATE_LABEL[t.v] : undefined}
              onClick={() => setKind(t.v)}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium transition",
                kind === t.v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Number, name or admission number"
            className="pl-9"
            aria-label="Search certificates"
          />
        </div>
      </div>

      <CertificateList kind={kind || undefined} q={q} refreshKey={refreshKey} onCount={setCount} />

      <IssueCertificateDialog
        open={issuing}
        onOpenChange={setIssuing}
        student={student}
        request={request}
        onIssued={() => {
          setRequest(null);
          setRefreshKey((k) => k + 1);
        }}
      />
    </div>
  );
}
