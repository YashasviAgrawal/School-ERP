import type { Tx } from "@/server/db/client";
import { reportCardData } from "./results";
import { renderReportCard } from "./pdf";

/** Build a report card PDF; the caller checks who may see it (`sectionId` is returned for that). */
export async function reportCardPdf(tx: Tx, schoolId: string, studentId: string, examId: string) {
  const card = await reportCardData(tx, schoolId, studentId, examId);
  const bytes = await renderReportCard(card);
  const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return { bytes, sectionId: card.sectionId, filename: `${slug(card.student.name)}-${slug(card.asOf)}-report-card.pdf` };
}

export function pdfResponse(bytes: Uint8Array, filename: string) {
  return new Response(Buffer.from(bytes), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${filename}"`,
      "cache-control": "private, no-store",
    },
  });
}
