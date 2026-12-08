import Link from "next/link";
import { notFound } from "next/navigation";
import { Cake, Droplet, GraduationCap, Hash, Home, MessageSquareWarning, UserRound } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { classTeacherOf, getStudentProfile } from "@/server/core/people/students";
import { maskMobile } from "@/server/core/identity/crypto";
import { Avatar } from "@/components/ui/misc";
import { ListRow, SectionTitle } from "@/components/mobile/bits";
import { fmtDate } from "@/lib/dates";
import { prettyMobile } from "@/lib/utils";

export const metadata = { title: "Profile" };

export default async function ChildProfile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getFamilyContext();
  const child = ctx.children.find((c) => c.id === id);
  if (!child) notFound();
  const data = await withChild(id, async (tx) => {
    const p = await getStudentProfile(tx, child.schoolId, id);
    const teacher = child.sectionId ? await classTeacherOf(tx, child.schoolId, child.sectionId) : null;
    return p ? { p, teacher } : null;
  });
  if (!data) notFound();
  const { student, guardians } = data.p;
  const siblings = ctx.children.filter((c) => c.id !== id && c.schoolId === child.schoolId);
  const rel = { father: "Father", mother: "Mother", guardian: "Guardian" } as const;

  return (
    <div>
      <div className="relative overflow-hidden rounded-3xl border bg-card p-6 text-center shadow-soft">
        <div className="brand-gradient absolute inset-x-0 top-0 h-20 opacity-90" />
        <div className="relative flex flex-col items-center">
          <Avatar name={student.name} src={student.photo} size={88} className="ring-4" />
          <h1 className="mt-3 text-xl font-semibold tracking-tight">{student.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {child.classLabel ? `Class ${child.classLabel}` : "Not in a class"} · {child.school.name}
          </p>
        </div>
      </div>
      {child.readOnly && (
        <p className="mt-3 rounded-2xl bg-muted px-4 py-3 text-sm text-muted-foreground">
          {student.firstName} has left the school. You can still see past records for a while.
        </p>
      )}

      {data.teacher && (
        <>
          <SectionTitle>Class teacher</SectionTitle>
          <div className="flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-soft">
            <Avatar name={data.teacher.name} src={data.teacher.photo} size={44} />
            <div>
              <p className="font-medium">{data.teacher.name}</p>
              <p className="text-sm text-muted-foreground">Class {child.classLabel}</p>
            </div>
          </div>
        </>
      )}

      <SectionTitle>Details</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <ListRow icon={GraduationCap} title={child.classLabel ? `${child.className} · Section ${child.classLabel.split("-").pop()}` : "Not in a class"} subtitle={data.p.current?.rollNumber != null ? `Roll no. ${data.p.current.rollNumber}` : "Class"} />
        <ListRow icon={Cake} title={student.dateOfBirth ? fmtDate(student.dateOfBirth, "long") : "Not added"} subtitle="Date of birth" />
        <ListRow icon={Droplet} title={student.bloodGroup ?? "Not added"} subtitle="Blood group" />
        <ListRow icon={Hash} title={student.admissionNo} subtitle="Admission no." />
        <ListRow icon={Home} title={[student.addressLine, student.city, student.pincode].filter(Boolean).join(", ") || "Not added"} subtitle="Address" />
      </div>

      <SectionTitle>Parents on the app</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        {guardians.map((g) => (
          <ListRow
            key={g.linkId}
            icon={UserRound}
            title={`${g.name}${g.userId === ctx.user.id ? " (you)" : ""}`}
            subtitle={`${rel[g.relation]}${g.mobile ? ` · ${g.userId === ctx.user.id ? prettyMobile(g.mobile) : maskMobile(g.mobile)}` : ""}`}
          />
        ))}
      </div>

      {siblings.length > 0 && (
        <>
          <SectionTitle>Brothers & sisters</SectionTitle>
          <div className="rounded-2xl border bg-card px-3 shadow-soft">
            {siblings.map((s) => (
              <ListRow key={s.id} href={`/family/child/${s.id}`} icon={UserRound} title={s.name} subtitle={s.classLabel ? `Class ${s.classLabel}` : "Not in a class"} />
            ))}
          </div>
        </>
      )}

      <Link href="/family/requests" className="mt-5 flex items-center gap-3 rounded-2xl border border-dashed bg-card/60 p-4 text-sm">
        <MessageSquareWarning className="size-5 shrink-0 text-primary" />
        <span>
          <span className="block font-medium">Something wrong?</span>
          <span className="text-muted-foreground">Ask the school office to correct {student.firstName}&apos;s details.</span>
        </span>
      </Link>
    </div>
  );
}
