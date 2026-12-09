import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Cake, Droplet, FileText, Hash, Home, Phone } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { contactVisibility, getStudentProfile } from "@/server/core/people/students";
import { getSettings } from "@/server/core/settings";
import { reportCardsFor } from "@/server/modules/assessments/results";
import { Avatar } from "@/components/ui/misc";
import { ListRow, MobileEmpty, SectionTitle } from "@/components/mobile/bits";
import { fmtDate, todayISO } from "@/lib/dates";
import { prettyMobile } from "@/lib/utils";

export const metadata = { title: "Student" };

export default async function TeacherStudent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await getTeacherContext();
  const data = await withTeacher(async (tx) => {
    const p = await getStudentProfile(tx, ctx.school.id, id);
    if (!p) return null;
    const sid = p.current?.sectionId;
    const cards = sid && ctx.session && ctx.perms.moduleEnabled("marks") && ctx.perms.can("reportcards.view", { sectionId: sid }) ? await reportCardsFor(tx, ctx.school.id, id, ctx.session.id) : [];
    return { p, settings: await getSettings(tx, ctx.school.id), cards };
  });
  // Teachers see only students of the sections they teach.
  const sectionId = data?.p.current?.sectionId ?? null;
  if (!data || !sectionId || !ctx.perms.can("students.view", { sectionId })) notFound();
  const { student, current, guardians } = data.p;
  const canCall = contactVisibility(ctx.perms, data.settings["privacy.hideGuardianContactsFromTeachers"])(sectionId);
  const today = todayISO(ctx.school.timeZone);
  const age = student.dateOfBirth ? Number(today.slice(0, 4)) - Number(student.dateOfBirth.slice(0, 4)) - (today.slice(5) < student.dateOfBirth.slice(5) ? 1 : 0) : null;

  return (
    <div>
      <Link href={`/teacher/classes/${sectionId}`} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> Class {current?.label}
      </Link>
      <div className="flex flex-col items-center rounded-3xl border bg-card p-6 text-center shadow-soft">
        <Avatar name={student.name} src={student.photo} size={88} className="ring-4" />
        <h1 className="mt-3 text-xl font-semibold tracking-tight">{student.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Class {current?.label}
          {current?.rollNumber != null && ` · Roll ${current.rollNumber}`}
        </p>
      </div>

      <SectionTitle>About</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <ListRow icon={Cake} title={student.dateOfBirth ? `${fmtDate(student.dateOfBirth, "long")}${age != null ? ` · ${age} years` : ""}` : "Not added"} subtitle="Date of birth" />
        <ListRow icon={Droplet} title={student.bloodGroup ?? "Not added"} subtitle="Blood group" />
        <ListRow icon={Hash} title={student.admissionNo} subtitle="Admission no." />
        {canCall && <ListRow icon={Home} title={[student.addressLine, student.city].filter(Boolean).join(", ") || "Not added"} subtitle="Address" />}
      </div>

      <SectionTitle>Parents</SectionTitle>
      {guardians.length ? (
        <div className="rounded-2xl border bg-card px-3 shadow-soft">
          {guardians.map((g) => (
            <ListRow
              key={g.linkId}
              icon={Phone}
              tone={canCall && g.mobile ? "bg-success-soft text-success" : undefined}
              href={canCall && g.mobile ? `tel:${g.mobile}` : undefined}
              title={g.name}
              subtitle={`${{ father: "Father", mother: "Mother", guardian: "Guardian" }[g.relation]}${g.isPrimary ? " · main contact" : ""}${canCall && g.mobile ? ` · ${prettyMobile(g.mobile)}` : ""}`}
            />
          ))}
        </div>
      ) : (
        <MobileEmpty>No parent added yet. The school office can add one.</MobileEmpty>
      )}
      {!canCall && guardians.length > 0 && <p className="mt-2 px-1 text-xs text-muted-foreground">Phone numbers are visible to the school office only.</p>}

      {data.cards.length > 0 && (
        <>
          <SectionTitle>Report cards</SectionTitle>
          <div className="rounded-2xl border bg-card px-3 shadow-soft">
            {data.cards.map((c) => (
              <a key={c.id} href={`/teacher/marks/reportcard?student=${student.id}&exam=${c.id}`} target="_blank" rel="noopener" className="flex items-center gap-3 rounded-xl px-1 py-2.5 transition active:bg-muted">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <FileText className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">As of {c.name}</span>
                  <span className="block text-[13px] text-muted-foreground">PDF</span>
                </span>
              </a>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
