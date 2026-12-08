import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Phone, Search } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { sectionRoster } from "@/server/core/academics/enrollment";
import { contactVisibility, guardiansOf, photoSrc } from "@/server/core/people/students";
import { getSettings } from "@/server/core/settings";
import { Avatar } from "@/components/ui/misc";
import { MobileEmpty } from "@/components/mobile/bits";
import { RosterSearch } from "@/components/people/roster-search";

export const metadata = { title: "Class" };

export default async function ClassRoster({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  const ctx = await getTeacherContext();
  const section = ctx.teaching.find((t) => t.sectionId === sectionId);
  if (!section || !ctx.perms.can("students.view", { sectionId })) notFound();
  const data = await withTeacher(async (tx) => {
    const roster = await sectionRoster(tx, ctx.school.id, sectionId);
    const [guardians, settings] = await Promise.all([guardiansOf(tx, ctx.school.id, roster.map((r) => r.studentId)), getSettings(tx, ctx.school.id)]);
    return { roster, guardians, settings };
  });
  const canCall = contactVisibility(ctx.perms, data.settings["privacy.hideGuardianContactsFromTeachers"])(sectionId);
  const boys = data.roster.filter((r) => r.gender === "male").length;
  const girls = data.roster.filter((r) => r.gender === "female").length;

  return (
    <div>
      <Link href="/teacher/classes" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> My classes
      </Link>
      <div className="mb-4 rounded-3xl border bg-card p-5 shadow-soft">
        <p className="text-sm text-muted-foreground">{section.className}</p>
        <h1 className="text-2xl font-semibold tracking-tight">Class {section.label}</h1>
        <div className="mt-3 flex gap-2 text-sm">
          <span className="rounded-full bg-primary/10 px-3 py-1 font-medium text-primary">{data.roster.length} students</span>
          {boys > 0 && <span className="rounded-full bg-muted px-3 py-1">{boys} boys</span>}
          {girls > 0 && <span className="rounded-full bg-muted px-3 py-1">{girls} girls</span>}
        </div>
      </div>
      {data.roster.length ? (
        <RosterSearch>
          <ul className="overflow-hidden rounded-2xl border bg-card shadow-soft">
            {data.roster.map((r) => {
              const name = [r.firstName, r.lastName].filter(Boolean).join(" ");
              const g = data.guardians.get(r.studentId)?.[0];
              return (
                <li key={r.studentId} data-search={`${name} ${r.admissionNo} ${r.rollNumber ?? ""}`.toLowerCase()} className="flex items-center gap-3 border-b px-3 py-2.5 last:border-0">
                  <span className="w-6 text-right text-sm tabular-nums text-muted-foreground">{r.rollNumber ?? "–"}</span>
                  <Link href={`/teacher/students/${r.studentId}`} className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={name} src={photoSrc(r.photoUrl)} size={40} />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{name}</p>
                      <p className="truncate text-xs text-muted-foreground">{g ? `${g.name} · ${{ father: "Father", mother: "Mother", guardian: "Guardian" }[g.relation as "father"]}` : "No parent added"}</p>
                    </div>
                  </Link>
                  {canCall && g?.mobile && (
                    <a href={`tel:${g.mobile}`} aria-label={`Call ${g.name}`} className="flex size-10 shrink-0 items-center justify-center rounded-full bg-success-soft text-success transition active:scale-95">
                      <Phone className="size-4" />
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </RosterSearch>
      ) : (
        <MobileEmpty>No students in this section yet.</MobileEmpty>
      )}
      <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
        <Search className="size-3" /> Search by name, roll or admission no.
      </p>
    </div>
  );
}
