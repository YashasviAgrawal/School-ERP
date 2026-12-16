"use client";
import * as React from "react";
import { ExternalLink, FileText, FileUp, ImageIcon, Trash2 } from "lucide-react";
import { DOCUMENT_KINDS, type DocumentKind, type StudentDetail, type StudentDocumentView } from "@erp/contracts";
import { Button, Card, EmptyState, Field, Input, Select, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { fileSize, uploadFile } from "@/lib/files";
import { formatDate } from "@/lib/format";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,.docx";

/** Open a document with a short-lived link (the tab opens first, so the browser doesn't take it for a pop-up). */
async function openDocument(studentId: string, docId: string) {
  const tab = window.open("", "_blank");
  try {
    const { url } = await api.get<{ url: string }>(`/students/${studentId}/documents/${docId}/url`);
    if (tab) tab.location.href = url;
    else window.location.href = url;
  } catch (e) {
    tab?.close();
    toast.error(errorMessage(e));
  }
}

/** Admission papers: birth certificate, previous TC, Aadhaar. Opened with a short-lived link. */
export function DocumentsPanel({ s, canManage, onChanged }: { s: StudentDetail; canManage: boolean; onChanged: (s: StudentDetail) => void }) {
  const input = React.useRef<HTMLInputElement>(null);
  const [kind, setKind] = React.useState<DocumentKind>("birth_certificate");
  const [label, setLabel] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [removing, setRemoving] = React.useState<StudentDocumentView | null>(null);

  const upload = async (file: File) => {
    setError(null);
    if (file.size > 10 * 1024 * 1024) return setError("Files can be up to 10 MB. A scan at a lower resolution usually fits.");
    setBusy(true);
    try {
      const attached = await uploadFile("student-document", file);
      onChanged(await api.post<StudentDetail>(`/students/${s.id}/documents`, { ...attached, kind, label: label.trim() || null }));
      toast.success(`${DOCUMENT_KINDS[kind]} added`);
      setLabel("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="space-y-4">
      {canManage && (
        <Card
          className="p-5"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) void upload(f);
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[14rem_1fr_auto] sm:items-end">
            <Field label="Document">
              <Select value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)} aria-label="Kind of document">
                {Object.entries(DOCUMENT_KINDS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Note" hint="Optional">
              <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="e.g. Father's Aadhaar" aria-label="Note" />
            </Field>
            <div>
              <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
              <Button onClick={() => input.current?.click()} loading={busy} className="w-full">
                <FileUp /> Upload
              </Button>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">PDF, photo or Word file, up to 10 MB. You can also drop a file here.</p>
          {error && (
            <Note tone="danger" className="mt-3">
              {error}
            </Note>
          )}
        </Card>
      )}

      <Card className="overflow-hidden">
        {s.documents.length === 0 ? (
          <EmptyState
            compact
            icon={FileText}
            title="No papers yet"
            description="Birth certificate, the previous school's TC and ID proofs are kept here, private to the office."
          />
        ) : (
          <ul className="divide-y">
            {s.documents.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-5 py-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                  {d.contentType.startsWith("image/") ? <ImageIcon className="size-5" /> : <FileText className="size-5" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{DOCUMENT_KINDS[d.kind as DocumentKind] ?? d.kind}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {[d.label, d.fileName, fileSize(d.size), formatDate(d.createdAt)].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <Button variant="outline" size="sm" onClick={() => void openDocument(s.id, d.id)}>
                  <ExternalLink /> Open
                </Button>
                {canManage && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setRemoving(d)}
                    aria-label={`Remove ${DOCUMENT_KINDS[d.kind as DocumentKind] ?? d.kind}`}
                  >
                    <Trash2 />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(v) => !v && setRemoving(null)}
        title="Remove this document?"
        description="The file is deleted from the school's records. Upload it again if it was a mistake."
        confirmLabel="Remove"
        onConfirm={async () => {
          if (!removing) return;
          onChanged(await api.delete<StudentDetail>(`/students/${s.id}/documents/${removing.id}`));
          toast.success("Document removed");
        }}
      />
    </div>
  );
}
