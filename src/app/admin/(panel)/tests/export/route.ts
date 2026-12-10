import type { NextRequest } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { allTests } from "@/server/modules/assessments/results";
import { SHEET_BADGE } from "@/lib/grades";
import { isUuid } from "@/lib/utils";
import { exportName, forbidden, listWorkbook, xlsxResponse } from "@/server/core/excel";

/** This session's class tests as Excel, for one section or the whole school. */
export async function GET(req: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("tests")) return forbidden("Class tests are not enabled for this school.");
  if (!ctx.perms.has("tests.create") && !ctx.perms.has("marks.publish")) return forbidden("You don't have permission to see class tests.");
  const session = ctx.session;
  if (!session) return forbidden("Create an academic session first.");
  const section = req.nextUrl.searchParams.get("section");
  const sectionId = isUuid(section) ? section : undefined;
  const buf = await withAdmin(async (tx) => {
    const tests = await allTests(tx, ctx.school.id, session.id, { sectionId });
    await audit(tx, {
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      surface: "admin",
      action: "tests.exported",
      entity: "assessment",
      summary: `Exported ${tests.length} class test${tests.length === 1 ? "" : "s"} to Excel`,
    });
    return listWorkbook({
      sheet: "Class tests",
      columns: [
        { header: "Date", width: 12, type: "date" },
        { header: "Class", width: 8 },
        { header: "Subject", width: 18 },
        { header: "Test", width: 28 },
        { header: "Max marks", width: 11, type: "number" },
        { header: "Pass marks", width: 11, type: "number" },
        { header: "Marks entered", width: 14, type: "number" },
        { header: "Students", width: 10, type: "number" },
        { header: "Status", width: 14 },
        { header: "Set by", width: 20 },
        { header: "Syllabus", width: 40 },
      ],
      rows: tests.map((t) => [
        t.date,
        t.sectionLabel,
        t.subject,
        t.title,
        Number(t.maxMarks),
        t.passingMarks == null ? null : Number(t.passingMarks),
        t.entered,
        t.strength,
        SHEET_BADGE[t.status].label,
        t.createdBy,
        t.syllabus,
      ]),
    });
  });
  return xlsxResponse(buf, exportName(ctx.school, "class-tests"));
}
